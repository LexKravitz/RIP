"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const origin="https://lexkravitz.github.io";
const base="https://untracked-preview.test.workers.dev";
const request=(url,from=origin)=>new Request(base+"/preview",{method:"POST",headers:{Origin:from,"Content-Type":"application/json",Cookie:"private=yes",Referer:"https://example.com/private"},body:JSON.stringify({url})});
const mod=import("../worker/preview.mjs");
test("Worker permits only approved exact HTTPS hosts and strips query/fragment",async()=>{
  const {articleURL}=await mod;
  assert.equal(articleURL("https://www.npr.org/2026/news?utm_source=foo#x").href,"https://www.npr.org/2026/news");
  for(const u of ["http://npr.org/news","https://npr.org.evil.test/news","https://evil.npr.org/news","https://npr.org:77/news","https://name@npr.org/news","https://127.0.0.1/news","https://www.npr.org/account/settings","https://pmc.ncbi.nlm.nih.gov/about/"])assert.equal(articleURL(u),null,u);
});
test("all curated feed domains are approved, but only exact article-bearing hosts",async()=>{
  const {articleURL}=await mod;
  const sources=JSON.parse(fs.readFileSync(path.join(__dirname,"../sources.json"),"utf8"));
  assert.equal(sources.length,100);
  for(const source of sources){
    assert.notEqual(source.excerptOnly,true,source.id);
    for(const h of source.hosts){
      for(const host of [h,"www."+h])assert.ok(articleURL("https://"+host+"/news/story"),host);
      assert.equal(articleURL("https://unapproved."+h+"/news/story"),null);
    }
  }
  for(const h of ["blog.adafruit.com","blog.arduino.cc","blog.lostartpress.com","en.chessbase.com","science.nasa.gov","blogs.nasa.gov"])assert.ok(articleURL("https://"+h+"/news/story"));
  for(const p of ["/wp-admin/edit","/wp-login.php","/feed/","/rss.xml","/api/news","/auth/login","/checkout"])assert.equal(articleURL("https://blog.adafruit.com"+p),null,p);
});
test("the expanded allowlist still honors robots for a new publisher",async()=>{
  const {handle}=await mod,calls=[];
  const r=await handle(request("https://blog.adafruit.com/story"),async url=>{
    calls.push(url);
    return new Response("User-agent: *\nDisallow: /");
  },()=>{throw Error("must not extract");});
  assert.equal((await r.json()).ok,false);
  assert.deepEqual(calls,["https://blog.adafruit.com/robots.txt"]);
});
test("robots product rules, longest matching path and explicit allow",async()=>{
  const {robotsAllows}=await mod;
  const r="User-agent: *\nDisallow: /private\nAllow: /private/public\nDisallow: /*.pdf$\n";
  assert.equal(robotsAllows(r,new URL("https://npr.org/private/x")),false);
  assert.equal(robotsAllows(r,new URL("https://npr.org/private/public")),true);
  assert.equal(robotsAllows(r,new URL("https://npr.org/article.pdf")),false);
  assert.equal(robotsAllows(r,new URL("https://npr.org/article")),true);
  assert.equal(robotsAllows(r+"User-agent: UntrackedNewsPreview\nDisallow: /\n",new URL("https://npr.org/article")),false);
});
test("non-app origin and invalid URL never fetch the publisher",async()=>{
  const {handle}=await mod;
  const mustNotFetch=()=>{throw Error("should not fetch");};
  assert.equal((await handle(request("https://npr.org/news","https://evil.example"),mustNotFetch)).status,403);
  assert.equal((await handle(request("https://evil.example/article"),mustNotFetch)).status,400);
});
test("CORS preflight grants access only to the official app",async()=>{
  const {handle}=await mod;
  const res=await handle(new Request(base+"/preview",{method:"OPTIONS",headers:{Origin:origin}}));
  assert.equal(res.status,204);assert.equal(res.headers.get("Access-Control-Allow-Origin"),origin);
  assert.equal(res.headers.get("Access-Control-Allow-Methods"),"POST, OPTIONS");
});
test("Worker checks robots then fetches with fresh headers and no tracking query",async()=>{
  const {handle}=await mod;const calls=[];
  const fetcher=async(url,opts)=>{
    calls.push(url);
    assert.equal(opts.redirect,"manual");
    assert.equal(opts.cache,"no-store");
    assert.equal(opts.headers.Cookie,undefined);assert.equal(opts.headers.Referer,undefined);
    assert.ok(opts.headers["User-Agent"].includes("UntrackedNewsPreview"));
    return url.endsWith("robots.txt")?new Response("User-agent: *\nAllow: /"):new Response("<article>News</article>",{headers:{"Content-Type":"text/html"}});
  };
  const res=await handle(request("https://www.npr.org/news?id=track"),fetcher,async html=>({paragraphs:[html.replace(/<[^>]+>/g,"")],author:"Reporter"}));
  assert.equal(res.headers.get("Cache-Control"),"no-store");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"),origin);
  assert.deepEqual(calls,["https://www.npr.org/robots.txt","https://www.npr.org/news"]);
  assert.deepEqual(await res.json(),{ok:true,paragraphs:["News"],author:"Reporter"});
});
test("Worker can reuse publisher robots policy without caching article contents or bypassing path restrictions",async()=>{
  const {handle}=await mod,calls=[],policies=new Map();
  const fetcher=async url=>{calls.push(url);return url.endsWith("robots.txt")?new Response("User-agent: *\nDisallow: /private"):new Response("<article>News</article>",{headers:{"Content-Type":"text/html"}});};
  const extract=async()=>({paragraphs:["News"],author:""});
  for(const pathname of ["/first","/second","/private"])await handle(request("https://www.npr.org"+pathname),fetcher,extract,policies);
  assert.deepEqual(calls,["https://www.npr.org/robots.txt","https://www.npr.org/first","https://www.npr.org/second"]);
  assert.deepEqual([...policies.keys()],["https://www.npr.org"]);
  assert.equal(policies.get("https://www.npr.org").text,"User-agent: *\nDisallow: /private");
});
test("Worker never reuses no-store, expired, or failed robots policies",async()=>{
  const {handle}=await mod,policies=new Map();let checks=0;
  const fetcher=async url=>{if(url.endsWith("robots.txt")){checks++;return new Response("User-agent: *\nAllow: /",{headers:{"Cache-Control":"no-store"}});}
    return new Response("<article>News</article>",{headers:{"Content-Type":"text/html"}});};
  const extract=async()=>({paragraphs:["News"],author:""});
  await handle(request("https://www.npr.org/first"),fetcher,extract,policies);
  await handle(request("https://www.npr.org/second"),fetcher,extract,policies);
  assert.equal(checks,2);assert.equal(policies.size,0);
  policies.set("https://www.npr.org",{text:"User-agent: *\nAllow: /",expires:Date.now()-1});
  const r=await handle(request("https://www.npr.org/third"),async()=>new Response("Unavailable",{status:503}),()=>{throw Error("must fail closed");},policies);
  assert.equal((await r.json()).ok,false);assert.equal(policies.size,0);
});
test("publisher disallow and unavailable robots block extraction",async()=>{
  const {handle}=await mod;
  for(const res of [new Response("User-agent: *\nDisallow: /"),new Response("denied",{status:403})]){
    let calls=0;const r=await handle(request("https://www.npr.org/news"),async()=>{calls++;return res;},async()=>{throw Error("must not extract")});
    assert.equal(calls,1);assert.equal((await r.json()).ok,false);
  }
});
test("cross-publisher redirect and paywalled status fail safely",async()=>{
  const {handle}=await mod;
  for(const response of [new Response(null,{status:302,headers:{Location:"https://www.theguardian.com/world/article"}}),new Response("subscription",{status:402}),new Response("login",{status:403})]){
    const calls=[];const r=await handle(request("https://www.npr.org/news"),async u=>{calls.push(u);return u.endsWith("robots.txt")?new Response("User-agent: *\nAllow: /"):response;});
    assert.equal(calls.length,2);assert.equal((await r.json()).ok,false);
  }
});
test("honors nosnippet and paywall signals before parsing native HTML",async()=>{
  const {handle,extractExcerpt}=await mod;
  assert.equal(await extractExcerpt('<script type="application/ld+json">{"isAccessibleForFree":false}</script>'),null);
  assert.equal(await extractExcerpt('<article class="paywall"><p>Hidden story</p></article>'),null);
  assert.equal(await extractExcerpt("<article><p>Text</p></article>","nosnippet"),null);
  let extracted=false;
  const r=await handle(request("https://npr.org/news"),async u=>u.endsWith("robots.txt")?new Response("",{status:404}):new Response("<article>text</article>",{headers:{"Content-Type":"text/html","X-Robots-Tag":"max-snippet:0"}}),async()=>{extracted=true;});
  assert.equal(extracted,false);assert.equal((await r.json()).ok,false);
});
test("bounded excerpt prioritizes article paragraphs and removes duplicates",async()=>{
  const {finishExcerpt}=await mod;
  const p="An interesting article paragraph about public science. ".repeat(5);
  const result=finishExcerpt([[p,p,p+"Second paragraph"],["irrelevant text"]]," A   Reporter ",280);
  assert.ok(result.paragraphs.join(" ").length<=280);assert.equal(result.author,"A Reporter");
  assert.equal(result.truncated,true);assert.equal(finishExcerpt([["short"]],"",4500),null);
});
test("oversize requests/responses are rejected",async()=>{
  const {readBounded}=await mod;
  await assert.rejects(readBounded(new Response("x".repeat(20)),10));
});
const app=fs.readFileSync(path.join(__dirname,"../site/app.js"),"utf8");
const code=app.slice(0,app.indexOf('$("refresh").addEventListener'));
function appContext(fetchImpl,saved=null,clipboard=null,storage=new Map()){
  const nodes=new Map();
  function node(tag=""){
    return {tag,open:false,children:[],textContent:"",replaceChildren(...args){this.children=args;},append(...args){this.children.push(...args);},setAttribute(){},addEventListener(){},showModal(){this.open=true;},select(){},setSelectionRange(){},remove(){},focus(){}};
  }
  const context=vm.createContext({URL,Date,Intl,console,AbortController,setTimeout,clearTimeout,fetch:fetchImpl,Blob,TextEncoder,TextDecoder,
    navigator:{clipboard},window:{innerWidth:400,innerHeight:800},
    document:{hidden:false,querySelector:()=>({getBoundingClientRect:()=>({bottom:100})}),createElement:node,getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}},
    localStorage:{getItem:key=>storage.get(key)??(key==="newsreader.preferences.v1"&&saved!==null?JSON.stringify(saved):null),setItem:(key,value)=>storage.set(key,value)}});
  vm.runInContext(code,context);
  return {nodes,run:expr=>vm.runInContext(expr,context)};
}
const article={title:"Test article",summary:"An RSS summary",source:"Publisher",url:"https://www.npr.org/news",publishedAt:"2026-12-31"};
function setVisibleHeadlines(c,entries){
  c.run(`pref.previewPreload=true;
    $("feed").querySelectorAll=()=>headlineCandidates;
    var headlineCandidates=${JSON.stringify(entries)}.map(({article,rect})=>{
      const anchor={getBoundingClientRect:()=>rect};previewArticles.set(anchor,article);return anchor;
    });`);
}
const visibleRect={top:250,bottom:300,left:20,right:350,width:330,height:50};
const previewResponse=()=>({ok:true,json:async()=>({ok:true,paragraphs:["Preloaded article text"],author:"Author"})});
test("preloading is a local opt-in; old settings keep click-only privacy",()=>{
  assert.equal(appContext(()=>{}).run("pref.previewPreload"),false);
  assert.equal(appContext(()=>{},{previewPreload:true}).run("pref.previewPreload"),true);
});
test("only visible headlines below sticky navigation are preloaded, then open from memory",async()=>{
  const urls=[];
  const c=appContext(async(url,opts)=>{urls.push(JSON.parse(opts.body).url);assert.equal(opts.credentials,"omit");return previewResponse();});
  setVisibleHeadlines(c,[
    {article:{...article,url:"https://www.npr.org/covered"},rect:{...visibleRect,top:40,bottom:90}},
    {article,rect:visibleRect},
    {article:{...article,url:"https://www.npr.org/offscreen"},rect:{...visibleRect,top:900,bottom:950}}
  ]);
  await c.run("preloadVisiblePreview()");
  assert.deepEqual(urls,[article.url]);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(urls.length,1);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"Preloaded article text");
  assert.equal(c.nodes.get("previewAuthor").textContent,"Author");
});
test("preview visibility scan stops at the first headline below the viewport",()=>{
  const c=appContext(()=>{});setVisibleHeadlines(c,[{article,rect:{...visibleRect,top:900,bottom:950}}]);
  assert.equal(c.run(`const sentinel={getBoundingClientRect(){throw Error("offscreen card should not be measured")}};previewArticles.set(sentinel,{url:"https://www.npr.org/later"});headlineCandidates.push(sentinel);visiblePreviewCandidate()`),null);
});
test("a tap during preload reuses its in-flight request instead of fetching twice",async()=>{
  let complete,calls=0;
  const c=appContext(async()=>{calls++;return new Promise(resolve=>{complete=resolve;});});
  setVisibleHeadlines(c,[{article,rect:visibleRect}]);
  const warm=c.run("preloadVisiblePreview()");
  const click=c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(calls,1);
  complete(previewResponse());
  await Promise.all([warm,click]);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"Preloaded article text");
});
test("preload is paused on hidden pages, offline, data saver, modal, and opt-out",async()=>{
  let calls=0;const c=appContext(async()=>{calls++;return previewResponse();});
  setVisibleHeadlines(c,[{article,rect:visibleRect}]);
  await c.run(`(async()=>{
    document.hidden=true;await preloadVisiblePreview();document.hidden=false;
    navigator.onLine=false;await preloadVisiblePreview();navigator.onLine=true;
    navigator.connection={saveData:true};await preloadVisiblePreview();
    navigator.connection={effectiveType:"2g"};await preloadVisiblePreview();navigator.connection=undefined;
    $("settingsDialog").open=true;await preloadVisiblePreview();$("settingsDialog").open=false;
    pref.previewPreload=false;await preloadVisiblePreview();pref.previewPreload=true;
    pref.previewEnabled=false;await preloadVisiblePreview();
  })()`);
  assert.equal(calls,0);
});
test("preloads are bounded per minute and per tab session",async()=>{
  let calls=0;const c=appContext(async()=>{calls++;return previewResponse();});
  setVisibleHeadlines(c,[{article,rect:visibleRect}]);
  await c.run("preloadCount=PRELOAD_SESSION_MAX;preloadVisiblePreview()");
  await c.run("preloadCount=0;preloadTimes=Array(PRELOAD_MINUTE_MAX).fill(Date.now());preloadVisiblePreview()");
  assert.equal(calls,0);
});
test("preload failures remain silent and tapping retries normally",async()=>{
  let calls=0;const c=appContext(async()=>{if(++calls===1)throw Error("network");return previewResponse();});
  setVisibleHeadlines(c,[{article,rect:visibleRect}]);
  await c.run("preloadVisiblePreview()");
  assert.equal(c.nodes.get("previewDialog").open,false);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(calls,2);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"Preloaded article text");
});
test("daily speculative budget survives reopening, rolls over at UTC midnight, and stores only a count",()=>{
  const storage=new Map(),c=appContext(()=>{},null,null,storage),now=Date.parse("2026-12-31T19:00:00Z");
  assert.equal(c.run(`Array.from({length:30},()=>takePreloadBudget(${now})).every(Boolean)`),true);
  const later=appContext(()=>{},null,null,storage);
  assert.equal(later.run(`takePreloadBudget(${now})`),false);
  assert.deepEqual(JSON.parse(storage.get("newsreader.preload-budget.v1")),{day:"2026-12-31",count:30});
  assert.equal(later.run(`takePreloadBudget(${now+24*3600000})`),true);
});
test("quota errors pause speculative requests but explicit taps can still retry",async()=>{
  let calls=0;const c=appContext(async()=>++calls===1?{ok:false,status:429}:previewResponse());
  setVisibleHeadlines(c,[{article,rect:visibleRect}]);
  await c.run("preloadVisiblePreview()");
  assert.equal(c.run("previewBackoffUntil>Date.now()"),true);
  await c.run("preloadVisiblePreview()");
  assert.equal(calls,1);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(calls,2);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"Preloaded article text");
});
test("preview cache is bounded, expires, and is cleared when previews are disabled",()=>{
  const c=appContext(()=>{});
  assert.equal(c.run(`for(let i=0;i<50;i++)rememberPreview("key"+i,{paragraphs:["text"]});
    previewCache.size===PREVIEW_CACHE_MAX&&!previewCache.has("key0")`),true);
  assert.equal(c.run('previewCache.get("key49").expires=Date.now()-1;cachedPreview("key49")'),null);
  assert.equal(c.run('pref.previewEnabled=false;updatePreviewPreloadSettings();previewCache.size'),0);
});
test("opening headline uses local excerpt without Worker",async()=>{
  const c=appContext(()=>{throw Error("must not fetch");});
  await c.run("pref.previewEnabled=false;openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewDialog").open,true);
  assert.equal(c.nodes.get("previewTitle").textContent,article.title);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,article.summary);
  assert.equal(c.nodes.get("previewFull").href,article.url);
});
test("new article resets reading position after showing the dialog",async()=>{
  const c=appContext(()=>{throw Error("must not fetch");});
  c.run('pref.previewEnabled=false;$("previewDialog").showModal=function(){this.open=true;$("previewScroll").scrollTop=250}');
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewScroll").scrollTop,0);
});
test("configured preview uses credential-free POST and renders plain text only",async()=>{
  let requested=false;
  const c=appContext(async(url,opts)=>{
    requested=true;assert.equal(url,base+"/preview");assert.equal(opts.method,"POST");
    assert.equal(opts.credentials,"omit");assert.equal(opts.referrerPolicy,"no-referrer");
    assert.deepEqual(JSON.parse(opts.body),{url:article.url});
    return {ok:true,json:async()=>({ok:true,paragraphs:["<script>never run</script>","Second paragraph"],author:"A Writer"})};
  });
  await c.run("pref.previewWorker=normalizePreviewWorker("+JSON.stringify(base)+");openPreview("+JSON.stringify(article)+")");
  assert.ok(requested);assert.equal(c.nodes.get("previewBody").children[0].textContent,"<script>never run</script>");
  assert.equal(c.nodes.get("previewAuthor").textContent,"A Writer");
});
test("failure preserves the excerpt and full page link",async()=>{
  const c=appContext(async()=>{throw Error("network");});
  await c.run("pref.previewWorker=normalizePreviewWorker("+JSON.stringify(base)+");openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewBody").children[0].textContent,article.summary);
  assert.match(c.nodes.get("previewStatus").textContent,/Article text unavailable.+publisher’s excerpt/);
  assert.match(c.nodes.get("previewStatus").className,/preview-unavailable/);
  assert.equal(c.nodes.get("previewFull").href,article.url);
});
test("preview configuration refuses arbitrary hosts and paths",()=>{
  const c=appContext(()=>{});
  for(const value of ["https://evil.example","https://untracked-preview.test.workers.dev.evil.example","https://untracked-preview.test.workers.dev/path","http://untracked-preview.test.workers.dev","https://foo.test.workers.dev","https://untracked-preview.test.workers.dev/?key=abc"])assert.equal(c.run("normalizePreviewWorker("+JSON.stringify(value)+")"),"");
  assert.equal(c.run("normalizePreviewWorker("+JSON.stringify(base)+")"),base+"/preview");
});

test("default Worker is active for new users and old unconfigured preferences",()=>{
  for(const saved of [null,{}, {previewWorker:""}]){
    const c=appContext(()=>{},saved);
    assert.equal(c.run("pref.previewWorker"),"https://untracked-preview.lex-kravitz.workers.dev/preview");
    assert.equal(c.run("pref.previewEnabled"),true);
  }
});
test("explicit RSS-only opt-out and custom Worker survive reload",()=>{
  const c=appContext(()=>{},{previewEnabled:false,previewWorker:base});
  assert.equal(c.run("pref.previewEnabled"),false);
  assert.equal(c.run("pref.previewWorker"),base+"/preview");
});
test("new default sends no requests until a headline is opened",async()=>{
  let calls=0;
  const c=appContext(async (url,opts)=>{calls++;assert.equal(url,"https://untracked-preview.lex-kravitz.workers.dev/preview");return {ok:true,json:async()=>({ok:true,paragraphs:["A real excerpt"]})};});
  assert.equal(calls,0);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(calls,1);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"A real excerpt");
});

test("tapping outside the preview dismisses it but scrolling or clicking inside does not",()=>{
  const c=appContext(()=>{});
  assert.equal(c.run(`const handlers={},d={open:true,closed:0,getBoundingClientRect:()=>({left:20,right:280,top:50,bottom:500}),addEventListener:(k,v)=>handlers[k]=v,close(){this.closed++;this.open=false;}};
    wirePreviewDismiss(d);
    const outside={target:d,clientX:10,clientY:20};
    const inside={target:d,clientX:100,clientY:100};
    handlers.pointerdown(inside);handlers.click(outside);const safeDrag=d.open;
    handlers.pointerdown(outside);handlers.click(inside);const safeMove=d.open;
    handlers.pointerdown(outside);handlers.pointercancel();handlers.click(outside);const safeCancel=d.open;
    handlers.pointerdown(outside);handlers.click(outside);safeDrag&&safeMove&&safeCancel&&!d.open&&d.closed===1`),true);
});

test("unavailable preview without an RSS excerpt explains how to read the article",async()=>{
  const c=appContext(async()=>({ok:true,json:async()=>({ok:false})}));
  await c.run("openPreview("+JSON.stringify({...article,summary:""})+")");
  assert.match(c.nodes.get("previewStatus").textContent,/Article text unavailable.+Open the full page/);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"No publisher-provided excerpt is available.");
  assert.equal(c.nodes.get("previewFull").href,article.url);
});
test("a later successful preview clears the previous unavailable appearance",async()=>{
  let calls=0;const c=appContext(async()=>({ok:true,json:async()=>++calls===1?{ok:false}:{ok:true,paragraphs:["Retrieved text"]}}));
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.match(c.nodes.get("previewStatus").className,/preview-unavailable/);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewStatus").className,"preview-status preview-loaded");
  assert.match(c.nodes.get("previewStatus").textContent,/Article text loaded/);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,"Retrieved text");
});

test("successful preview reports extracted text and clearly marks truncated excerpts",async()=>{
  for(const truncated of [false,true]){
    const c=appContext(async()=>({ok:true,json:async()=>({ok:true,paragraphs:["Extracted article text"],truncated})}));
    await c.run("openPreview("+JSON.stringify(article)+")");
    assert.equal(c.nodes.get("previewStatus").className,"preview-status preview-loaded");
    assert.equal(c.nodes.get("previewStatus").textContent,truncated?"✓ Article text loaded · Excerpt":"✓ Article text loaded · Full available text");
  }
});

test("copy article link writes the original URL and confirms success",async()=>{
  let copied=null;
  const c=appContext(()=>{}, {previewEnabled:false},{writeText:async text=>{copied=text;}});
  await c.run("openPreview("+JSON.stringify(article)+")");
  await c.run("copyPreviewLink()");
  assert.equal(copied,article.url);
  assert.equal(c.nodes.get("previewCopyStatus").textContent,"Link copied");
  assert.match(c.nodes.get("previewCopy").className,/is-copied/);
  await c.run("openPreview("+JSON.stringify({...article,url:"https://www.npr.org/second"})+")");
  assert.equal(c.nodes.get("previewCopyStatus").textContent,"");
  assert.doesNotMatch(c.nodes.get("previewCopy").className,/is-copied/);
});

test("copy failure leaves the original URL accessible and never claims success",async()=>{
  const c=appContext(()=>{}, {previewEnabled:false},{writeText:async()=>{throw Error("not allowed");}});
  await c.run("openPreview("+JSON.stringify(article)+")");
  await c.run("copyPreviewLink()");
  assert.match(c.nodes.get("previewCopyStatus").textContent,/Couldn’t copy/);
  assert.doesNotMatch(c.nodes.get("previewCopy").className,/is-copied/);
  assert.equal(c.nodes.get("previewFull").href,article.url);
});

test("full article extraction retains long bodies, short paragraphs, and section headings",async()=>{
  const {finishExcerpt}=await mod;
  const paras=Array.from({length:50},(_,i)=>"Paragraph "+i+": "+("Original reporting includes details and context. ".repeat(8)));
  const text=["Introduction",...paras.slice(0,25),"Further findings","Yes.",...paras.slice(25)];
  const result=finishExcerpt([text],"A Reporter");
  assert.deepEqual(result.paragraphs,text.map(p=>p.trim()));
  assert.ok(result.paragraphs.join(" ").length>4500);
  assert.equal(result.truncated,false);
});
test("captions and newsletter calls to action are removed without dropping reporting about newsletters",async()=>{
  const {finishExcerpt,isBoilerplate,bodySelectors}=await mod;
  const captions=["A photograph of the scene. Staff / AP hide caption","Sign up for the morning newsletter for the stories you need to start your day","Photo credit: Example","Get the latest headlines delivered to you in your inbox.", "Related stories"];
  for(const p of captions)assert.ok(isBoilerplate(p),p);
  const articleText=["The newspaper's newsletter grew substantially last year, as readers sought reporting on local issues. The editor spoke about new approaches to delivering the news.", "These findings matter. The article continues with additional evidence."];
  assert.deepEqual(finishExcerpt([[captions[0],articleText[0],...captions.slice(1),articleText[1]]],"").paragraphs,articleText);
  assert.equal(bodySelectors("https://www.npr.org/news")[0],"#storytext");
  assert.equal(bodySelectors("https://pmc.ncbi.nlm.nih.gov/articles/PMC1234")[0],".pmc-article");
});
test("long article bounds and publisher snippet limits accurately mark excerpts",async()=>{
  const {finishExcerpt}=await mod;
  const paras=Array.from({length:800},(_,i)=>"Paragraph "+i+": "+("A useful sentence for readers. ".repeat(16)));
  const full=finishExcerpt([paras],"");
  assert.ok(full.paragraphs.join("\n\n").length<=120000);
  assert.equal(full.truncated,true);
  const bounded=finishExcerpt([paras],"",220);
  assert.ok(bounded.paragraphs.join("\n\n").length<=220);
  assert.equal(bounded.truncated,true);
  assert.equal(finishExcerpt([paras],"",0),null);
  const partial=paras.slice(0,4);partial.truncated=true;
  assert.equal(finishExcerpt([partial],"").truncated,true);
});
test("frontend renders lengthy articles and cleans captions from old Worker responses",async()=>{
  const paragraphs=Array.from({length:44},(_,i)=>"Paragraph "+i+": "+("A useful sentence for readers. ".repeat(16)));
  const raw=["Photo of a person. AP hide caption",paragraphs[0],"Sign up for the morning newsletter for the stories you need to start your day",...paragraphs.slice(1)];
  for(const truncated of [false,true]){
    const c=appContext(async()=>({ok:true,json:async()=>({ok:true,paragraphs:raw,truncated})}));
    await c.run("openPreview("+JSON.stringify(article)+")");
    assert.deepEqual(Array.from(c.nodes.get("previewBody").children,p=>p.textContent),paragraphs.map(p=>p.trim()));
    assert.equal(c.nodes.get("previewStatus").textContent,truncated?"✓ Article text loaded · Excerpt":"✓ Article text loaded · Full available text");
  }
});
test("frontend safety cap is marked as an excerpt",async()=>{
  const paragraphs=Array.from({length:800},(_,i)=>"Paragraph "+i+": "+("A useful sentence for readers. ".repeat(16)));
  const c=appContext(async()=>({ok:true,json:async()=>({ok:true,paragraphs,truncated:false})}));
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewStatus").textContent,"✓ Article text loaded · Excerpt");
  assert.ok(Array.from(c.nodes.get("previewBody").children,p=>p.textContent).join("\n\n").length<=120000);
});
test("worker reports version 5",async()=>{
  const {handle}=await mod;
  const result=await handle(new Request(base));
  assert.equal((await result.json()).version,5);
});


const actualArticle=[
  "Local officials described a series of changes to public policy this week, explaining how they expected the new measures to affect residents over the coming months. Some parts of the proposal are still under review.",
  "What happens next",
  "The agency will consult local residents before making a decision. The last paragraph contains information that should remain in the preview.",
  "That's all."
];
const topicTags=["Cuba","Trump administration","US foreign policy","Donald Trump","US politics","Caribbean","Americas","news"];
const relatedCards=[
  "Analysts discuss the consequences of recent policy changes11h ago",
  "Analysts discuss the consequences of recent policy changes",
  "Local businesses respond to the new government policy 21 Jul 2026",
  "Local businesses respond to the new government policy",
  "Experts explain the background to the latest developments24h ago",
  "Experts explain the background to the latest developments"
];
const guardianArticle={...article,url:"https://www.theguardian.com/world/example",source:"The Guardian"};
test("Guardian-style footer removes tag clusters and related headline cards including concatenated dates",async()=>{
  const c=appContext(async()=>({ok:true,json:async()=>({ok:true,paragraphs:[...actualArticle,...topicTags,"More on this story",...relatedCards],truncated:false})}));
  await c.run("openPreview("+JSON.stringify(guardianArticle)+")");
  assert.deepEqual(Array.from(c.nodes.get("previewBody").children,p=>p.textContent),actualArticle);
  assert.equal(c.nodes.get("previewStatus").textContent,"✓ Article text loaded · Full available text");
  assert.equal(c.nodes.get("previewFull").href,guardianArticle.url);
});
test("tag cluster at the end of a Guardian article is omitted even with no related-story heading",()=>{
  const c=appContext(()=>{});
  const result=c.run("cleanPreviewText("+JSON.stringify([...actualArticle,...topicTags])+",false,"+JSON.stringify(guardianArticle.url)+")");
  assert.deepEqual(Array.from(result.paragraphs),actualArticle);
  assert.equal(result.truncated,false);
});
test("repeated dated related headline cards are filtered even when their footer title is missing",()=>{
  const c=appContext(()=>{});
  const result=c.run("cleanPreviewText("+JSON.stringify([...actualArticle,...topicTags,...relatedCards])+",true,"+JSON.stringify(guardianArticle.url)+")");
  assert.deepEqual(Array.from(result.paragraphs),actualArticle);
  assert.equal(result.truncated,true);
});
test("explicit topic list at the end of another publisher's article is omitted",()=>{
  const c=appContext(()=>{});
  const result=c.run("cleanPreviewText("+JSON.stringify([...actualArticle,"Explore more on these topics","Neuroscience","Public health","Research"])+",false)");
  assert.deepEqual(Array.from(result.paragraphs),actualArticle);
});
test("ordinary scientific headings, short paragraphs, and meaningful lists are retained",()=>{
  const c=appContext(()=>{});
  const prose=[...actualArticle,"Methods","Dopamine","Basal ganglia","Obesity","Feeding","Mouse models","Results and conclusions","Further research is needed."];
  const result=c.run("cleanPreviewText("+JSON.stringify(prose)+",false,"+JSON.stringify("https://pmc.ncbi.nlm.nih.gov/articles/PMC1234")+")");
  assert.deepEqual(Array.from(result.paragraphs),prose);
});
test("inline related-story labels never discard subsequent article prose",()=>{
  const c=appContext(()=>{});
  const continuation="Another reporter spoke to local residents, who described how they had been affected.";
  const prose=[...actualArticle.slice(0,2),"More on this story",...relatedCards.slice(0,2),continuation,...actualArticle.slice(2)];
  const result=c.run("cleanPreviewText("+JSON.stringify(prose)+",false,"+JSON.stringify(guardianArticle.url)+")");
  assert.ok(result.paragraphs.includes(continuation));
  assert.ok(result.paragraphs.includes("That's all."));
});


function historyContext(fetchImpl=()=>{throw Error("unexpected fetch");},saved={previewEnabled:false}){
  const c=appContext(fetchImpl,saved);
  c.run(`var historyEntries=[{base:true}],position=0,pushCalls=0,backCalls=0,windowEvents={},dialogEvents={};
    globalThis.history={get state(){return historyEntries[position];},pushState(state){historyEntries.splice(position+1);historyEntries.push(state);position++;pushCalls++;},back(){backCalls++;}};
    window.addEventListener=(name,fn)=>windowEvents[name]=fn;
    const reader=$("previewDialog");
    reader.addEventListener=(name,fn)=>dialogEvents[name]=fn;
    reader.close=function(){if(!this.open)return;this.open=false;dialogEvents.close?.();};
    function simulateBack(){if(position>0){position--;windowEvents.popstate?.({state:history.state});}}
    wireAppDialog(reader);`);
  return c;
}
const nextTick=()=>new Promise(resolve=>setTimeout(resolve,10));
const openArticle=(c,a=article)=>c.run("openPreview("+JSON.stringify(a)+")");

test("browser Back consumes the anonymous preview entry and never navigates back again",async()=>{
  const c=historyContext();
  await openArticle(c);
  assert.equal(c.run("reader.open"),true);
  assert.equal(c.run("JSON.stringify(history.state)"),'{"untrackedNewsModalDepth":1}');
  assert.equal(c.run("pushCalls"),1);
  c.run("simulateBack()");
  assert.equal(c.run("reader.open"),false);
  assert.equal(c.run("history.state.base"),true);
  await nextTick();
  assert.equal(c.run("backCalls"),0);
  await openArticle(c,{...article,title:"Another headline"});
  assert.equal(c.run("position"),1);
  c.run("simulateBack()");
  assert.equal(c.run("reader.open"),false);
  assert.equal(c.run("backCalls"),0);
});
test("explicit dismissal cleans up one history entry; a late close event is harmless",async()=>{
  const c=historyContext();
  await openArticle(c);
  c.run("closeAppDialog(reader);dialogEvents.close()");
  assert.equal(c.run("reader.open"),false);
  await nextTick();
  assert.equal(c.run("backCalls"),1);
  c.run("simulateBack()");
  assert.equal(c.run("history.state.base"),true);
  assert.equal(c.run("!!modalHistoryLeaving"),false);
});
test("platform dialog cancel dismisses the reader and consumes one history entry",async()=>{
  const c=historyContext();
  await openArticle(c);
  assert.equal(c.run("var prevented=false;dialogEvents.cancel({cancelable:true,preventDefault(){prevented=true;}});prevented"),true);
  assert.equal(c.run("reader.open"),false);
  await nextTick();
  assert.equal(c.run("backCalls"),1);
  c.run("simulateBack()");
  assert.equal(c.run("!!modalHistoryLeaving"),false);
});
test("native cancel followed by popstate does not navigate back twice",async()=>{
  const c=historyContext();
  await openArticle(c);
  c.run("dialogEvents.cancel({cancelable:true,preventDefault(){}});simulateBack()");
  await nextTick();
  assert.equal(c.run("backCalls"),0);
  assert.equal(c.run("reader.open"),false);
});
test("opening a new preview during history cleanup keeps the new preview open",async()=>{
  const c=historyContext();
  await openArticle(c);
  c.run("closeAppDialog(reader)");
  await openArticle(c,{...article,title:"Next headline"});
  await nextTick();
  assert.equal(c.run("backCalls"),1);
  c.run("simulateBack()");
  assert.equal(c.run("reader.open"),true);
  assert.equal(c.nodes.get("previewTitle").textContent,"Next headline");
  assert.equal(c.run("position"),1);
  c.run("simulateBack()");
  assert.equal(c.run("reader.open"),false);
});
test("browser Back aborts an in-flight preview and prevents stale rendering",async()=>{
  let signal;
  const c=historyContext(async(url,options)=>{
    signal=options.signal;
    return new Promise((resolve,reject)=>signal.addEventListener("abort",()=>reject(new Error("aborted")),{once:true}));
  },{previewEnabled:true});
  const opening=openArticle(c);
  assert.equal(c.run("reader.open"),true);
  c.run("simulateBack()");
  await opening;
  assert.equal(signal.aborted,true);
  assert.equal(c.run("reader.open"),false);
  assert.equal(c.run("previewRequest"),null);
});

function otherDialog(c,id,variable){
  c.run(`var ${variable}=$(${JSON.stringify(id)});
    ${variable}.events={};${variable}.addEventListener=(name,fn)=>${variable}.events[name]=fn;
    ${variable}.close=function(){if(!this.open)return;this.open=false;this.events.close?.();};
    wireAppDialog(${variable});`);
}
test("privacy help and Settings each close on browser Back without leaving the feed",async()=>{
  const c=historyContext();
  otherDialog(c,"privacyDialog","privacy");otherDialog(c,"settingsDialog","settings");
  c.run("showAppDialog(privacy)");
  assert.equal(c.run("privacy.open&&position===1"),true);
  c.run("simulateBack()");
  assert.equal(c.run("!privacy.open&&position===0&&backCalls===0"),true);
  c.run("showAppDialog(settings);simulateBack()");
  assert.equal(c.run("!settings.open&&position===0&&modalStack.length===0&&backCalls===0"),true);
});
test("nested install help closes before Settings on consecutive Back presses",()=>{
  const c=historyContext();
  otherDialog(c,"settingsDialog","settings");otherDialog(c,"installDialog","install");
  c.run("showAppDialog(settings);showAppDialog(install)");
  assert.equal(c.run("settings.open&&install.open&&position===2"),true);
  c.run("simulateBack()");
  assert.equal(c.run("settings.open&&!install.open&&position===1&&backCalls===0"),true);
  c.run("simulateBack()");
  assert.equal(c.run("!settings.open&&!install.open&&position===0&&backCalls===0"),true);
});
test("native cancellation in nested installation help consumes just its history entry",async()=>{
  const c=historyContext();
  otherDialog(c,"settingsDialog","settings");otherDialog(c,"installDialog","install");
  c.run("showAppDialog(settings);showAppDialog(install);install.events.cancel({cancelable:true,preventDefault(){}})");
  assert.equal(c.run("settings.open&&!install.open"),true);
  await nextTick();
  assert.equal(c.run("backCalls"),1);
  c.run("simulateBack()");
  assert.equal(c.run("settings.open&&position===1&&!modalHistoryLeaving"),true);
  c.run("simulateBack()");
  assert.equal(c.run("!settings.open&&position===0"),true);
});
test("Settings close button consumes the temporary entry and permits opening the privacy dialog immediately afterward",async()=>{
  const c=historyContext();
  otherDialog(c,"privacyDialog","privacy");otherDialog(c,"settingsDialog","settings");
  c.run("showAppDialog(settings);closeAppDialog(settings);showAppDialog(privacy)");
  await nextTick();
  assert.equal(c.run("!settings.open&&!privacy.open&&backCalls===1"),true);
  c.run("simulateBack()");
  assert.equal(c.run("privacy.open&&position===1"),true);
  c.run("simulateBack()");
  assert.equal(c.run("!privacy.open&&position===0"),true);
});

test("custom RSS articles never contact the preview Worker, even when text preview is enabled",async()=>{
  let calls=0;
  const c=appContext(async()=>{calls++;return previewResponse();});
  await c.run("openPreview("+JSON.stringify({...article,source:"Custom RSS",feedId:"localfeed-example",localFeed:true})+")");
  assert.equal(calls,0);
  assert.equal(c.nodes.get("previewBody").children[0].textContent,article.summary);
});
test("viewport preloading skips personal RSS feed headlines",async()=>{
  let calls=0;const c=appContext(async()=>{calls++;return previewResponse();});
  setVisibleHeadlines(c,[{article:{...article,feedId:"localfeed-example",localFeed:true},rect:visibleRect}]);
  await c.run("preloadVisiblePreview()");
  assert.equal(calls,0);
});

test("a newly enabled curated source uses previews even when saved with an old excerpt-only flag",async()=>{
  let calls=0;
  const c=appContext(async()=>{calls++;return previewResponse();});
  c.run('data.sources=[{id:"motorcycles",name:"Rider"}]');
  await c.run("openPreview("+JSON.stringify({...article,url:"https://ridermagazine.com/article",feedId:"motorcycles",excerptOnly:true})+")");
  assert.equal(calls,1);
});

test("About RIP opened from Settings returns to Settings on Back",()=>{
  const c=historyContext();
  otherDialog(c,"privacyDialog","privacy");otherDialog(c,"settingsDialog","settings");
  c.run("showAppDialog(settings);showAppDialog(privacy)");
  assert.equal(c.run("settings.open&&privacy.open&&position===2"),true);
  c.run("simulateBack()");
  assert.equal(c.run("settings.open&&!privacy.open&&position===1"),true);
  c.run("simulateBack()");
  assert.equal(c.run("!settings.open&&position===0"),true);
});

const researchArticle={id:"paper-pmc1234",pmcid:"PMC1234",title:"Science",source:"Journal",url:"https://pmc.ncbi.nlm.nih.gov/articles/PMC1234/",summary:"Abstract",publishedAt:"2026-12-31"};
function testFigurePacket(overrides={}){
  const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAioAAAAASUVORK5CYII=","base64");
  const m=Buffer.from(JSON.stringify({pmcid:"PMC1234",version:1,found:1,license:"CC BY",title:"Science",authors:"A Test",citation:"Journal",figures:[{label:"Figure 1",caption:"A figure caption",mime:"image/png",length:bytes.length}],...overrides}));
  const h=Buffer.alloc(4);h.writeUInt32BE(m.length);
  return new Response(Buffer.concat([h,m,bytes]),{headers:{"Content-Type":"application/vnd.rip.figures"}});
}
test("figures stay off for news, disabled previews and personal RSS; opening research only requests text",async()=>{
  const calls=[],c=appContext(async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});return previewResponse();});
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("showFigures").hidden,true);
  await c.run("openPreview("+JSON.stringify(researchArticle)+")");
  assert.equal(c.nodes.get("showFigures").hidden,false);assert.equal(c.nodes.get("previewFigures").hidden,true);
  assert.equal(calls.length,2);assert.ok(calls.every(x=>x.url.endsWith("/preview")));
  c.run("pref.previewEnabled=false");
  await c.run("openPreview("+JSON.stringify(researchArticle)+")");
  assert.equal(c.nodes.get("showFigures").hidden,true);assert.equal(calls.length,2);
  c.run("pref.previewEnabled=true");
  await c.run("openPreview("+JSON.stringify({...researchArticle,localFeed:true,feedId:"localfeed-test"})+")");
  assert.equal(c.nodes.get("showFigures").hidden,true);assert.equal(calls.length,2);
});
test("figure gallery downloads only after click, uses local Blob URLs and captions, toggles without refetch, and releases on close",async()=>{
  const calls=[],c=appContext(async(url,opts)=>{
    calls.push(url);
    if(url.endsWith("/figures")){
      assert.equal(opts.credentials,"omit");assert.equal(opts.referrerPolicy,"no-referrer");assert.equal(opts.redirect,"error");
      assert.deepEqual(JSON.parse(opts.body),{pmcid:"PMC1234"});
      return testFigurePacket();
    }
    return previewResponse();
  });
  await c.run("openPreview("+JSON.stringify(researchArticle)+")");
  await c.run("toggleResearchFigures()");
  assert.equal(c.nodes.get("showFigures").textContent,"Hide figures");
  const item=c.nodes.get("previewFigureList").children[0];
  assert.equal(item.children[1].children[1].textContent,"A figure caption");
  const imageURL=item.children[0].children[0].children[0].src;
  assert.ok(imageURL.startsWith("blob:"));
  await c.run("toggleResearchFigures()");assert.equal(c.nodes.get("previewFigures").hidden,true);
  await c.run("toggleResearchFigures()");assert.equal(calls.length,2);
  c.run("stopPreview()");assert.equal(c.run("figureURLs.length"),0);assert.equal(c.nodes.get("previewFigureList").children.length,0);
  await assert.rejects(fetch(imageURL));
});
test("figure packet with mismatched paper id, bad mime or lengths is rejected without a rendered image",async()=>{
  for(const overrides of [{pmcid:"PMC9876"},{figures:[{mime:"image/svg+xml",length:10,label:"Figure 1"}]},{figures:[{mime:"image/png",length:9999,label:"Figure 1"}]}]){
    const c=appContext(async url=>url.endsWith("/figures")?testFigurePacket(overrides):previewResponse());
    await c.run("openPreview("+JSON.stringify(researchArticle)+")");await c.run("toggleResearchFigures()");
    assert.equal(c.nodes.get("previewFigureList").children.length,0);assert.equal(c.run("figureURLs.length"),0);
    assert.match(c.nodes.get("previewFigureStatus").textContent,/couldn't be retrieved/);
  }
});
test("closing or switching papers during figure download aborts the old request and discards late results",async()=>{
  let signal,release;
  const c=appContext(async(url,opts)=>url.endsWith("/figures")?(signal=opts.signal,new Promise(resolve=>{release=resolve;})):previewResponse());
  await c.run("openPreview("+JSON.stringify(researchArticle)+")");
  const pending=c.run("toggleResearchFigures()");
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(signal.aborted,true);release(testFigurePacket());await pending;
  assert.equal(c.nodes.get("showFigures").hidden,true);assert.equal(c.nodes.get("previewFigureList").children.length,0);
});

test("non-open-access research uses only the local public abstract, never the Worker or figures",async()=>{
  const calls=[],c=appContext(async(url)=>{calls.push(url);return previewResponse();});
  const restricted={id:"paper-pmid555",pmid:"555",openAccess:false,title:"A restricted paper",source:"Journal",url:"https://doi.org/10.1234/paper",summary:"Short excerpt",abstract:"Complete public bibliographic abstract.",publishedAt:"2026-12-31"};
  await c.run("openPreview("+JSON.stringify(restricted)+")");
  assert.equal(c.nodes.get("previewStatus").textContent,"Not open access · Abstract only");
  assert.equal(c.nodes.get("previewBody").children[0].textContent,restricted.abstract);
  assert.equal(c.nodes.get("previewFull").textContent,"Open original paper ↗");
  assert.equal(c.nodes.get("showFigures").hidden,true);
  await c.run("toggleResearchFigures()");
  assert.equal(calls.length,0);
  const restrictedPMC={...researchArticle,pmid:"555",openAccess:false,abstract:restricted.abstract};
  assert.equal(c.run("sharedPreviewAllowed("+JSON.stringify(restrictedPMC)+")"),false);
  await c.run("openPreview("+JSON.stringify(restrictedPMC)+")");
  assert.equal(calls.length,0);
  assert.equal(c.nodes.get("showFigures").hidden,true);
  await c.run("openPreview("+JSON.stringify(article)+")");
  assert.equal(c.nodes.get("previewFull").textContent,"Open full page ↗");
  assert.equal(calls.length,1);
});
