"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const site=path.join(__dirname,"../site"),read=name=>fs.readFileSync(path.join(site,name),"utf8");
test("manifest gives a standalone app with local icon files and project-relative scope",()=>{
  const m=JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.name,"RIP");assert.equal(m.short_name,"RIP");assert.equal(m.display,"standalone");assert.equal(m.start_url,"./");assert.equal(m.scope,"./");assert.equal(m.id,"./");
  for(const n of [192,512]){
    const icon=m.icons.find(i=>i.sizes===n+"x"+n);
    assert.ok(icon);const png=fs.readFileSync(path.join(site,icon.src));
    assert.equal(png.readUInt32BE(16),n);assert.equal(png.readUInt32BE(20),n);
  }
  assert.ok(m.icons.some(i=>i.purpose.includes("maskable")));
  assert.match(read("index.html"),/rel="apple-touch-icon"/);
  const apple=fs.readFileSync(path.join(site,"icons/untracked-touch.png"));
  assert.equal(apple.readUInt32BE(16),180);assert.equal(apple.readUInt32BE(20),180);
});
test("text reader keeps controls pinned but scrolls the complete title, byline and article together",()=>{
  const html=read("index.html"),css=read("style.css");
  const modal=html.slice(html.indexOf('<dialog id="previewDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="previewDialog"')));
  const scroll=modal.indexOf('id="previewScroll"'),title=modal.indexOf('id="previewTitle"');
  assert.ok(scroll>0&&title>scroll);
  for(const id of ["previewSource","previewAuthor","previewBody","previewStatus"])assert.ok(modal.indexOf('id="'+id+'"')>scroll,id);
  for(const id of ["closePreview","previewFull","previewCopy"])assert.ok(modal.indexOf('id="'+id+'"')<scroll,id);
  assert.ok(!modal.includes("preview-foot"));
  assert.match(css,/\.preview-scroll\{[^}]*min-height:0;flex:1 1 auto/);
  assert.match(css,/\.preview-tools \.(?:icon-btn)\{[^}]*width:44px;height:44px/);
});
function worker(){
  const handlers={},stored=new Map();
  const cache={match:async key=>stored.get(key),put:async(key,value)=>{stored.set(key,value);},addAll:async()=>{}};
  let network=async()=>new Response("feed");
  const scope="https://example.test/RIP/";
  const ctx={URL,Request,Response,Headers,fetch:(request)=>network(request),caches:{open:async()=>cache,match:async key=>stored.get(key)},
    self:{registration:{scope},addEventListener:(name,fn)=>{handlers[name]=fn;}}};
  vm.runInNewContext(read("sw.js"),ctx);
  function request(url,mode="cors",method="GET"){let result;handlers.fetch({request:{url,mode,method},respondWith:p=>{result=p;}});return result;}
  return{request,stored,setNetwork:n=>network=n};
}
test("service worker does not intercept unrelated projects, publishers, or nonpublic query URLs",()=>{
  const w=worker();
  assert.equal(w.request("https://publisher.test/article","navigate"),undefined);
  assert.equal(w.request("https://example.test/OtherApp/","navigate"),undefined);
  assert.equal(w.request("https://example.test/UntrackedNews/","navigate"),undefined);
  assert.equal(w.request("https://example.test/RIP/feed.json?private=1"),undefined);
  assert.equal(w.request("https://example.test/RIP/feed.json","cors","POST"),undefined);
});
test("shared snapshots use network first and a cached copy offline",async()=>{
  const w=worker(),url="https://example.test/RIP/feed.json";
  const first=await w.request(url);assert.equal(first.headers.get("X-Untracked-Cache-Stored"),"1");assert.equal(await first.text(),"feed");
  w.setNetwork(async()=>{throw new Error("offline");});
  const cached=await w.request(url);assert.equal(cached.headers.get("X-Untracked-Cached"),"1");
  assert.equal(await cached.text(),"feed");
});
test("versioned app shell falls back locally for install link navigation",async()=>{
  const w=worker(),home="https://example.test/RIP/";
  w.stored.set(home,new Response("shell"));
  w.setNetwork(async()=>{throw new Error("offline");});
  assert.equal(await (await w.request(home+"?install=1","navigate")).text(),"shell");
  for(const asset of ["app.js?v=53","style.css?v=53","install.js?v=53"]){
    assert.ok(read("index.html").includes(asset));assert.ok(read("sw.js").includes(asset));
  }
});
function installUI(search,browser={}){
  const listeners={},nodes={};
  const element=()=>({hidden:false,open:false,textContent:"",handlers:{},addEventListener(event,fn){this.handlers[event]=fn;},showModal(){this.open=true;},close(){this.open=false;}});
  const context={document:{getElementById:id=>nodes[id]??=element()},window:{matchMedia:()=>({matches:false}),navigator:browser,addEventListener:(name,fn)=>listeners[name]=fn},navigator:browser,location:{search},URLSearchParams};
  vm.runInNewContext(read("install.js"),context);
  return{listeners,nodes};
}
test("install link displays manual instructions and only requests native install on a tap",async()=>{
  const {listeners,nodes}=installUI("?install=1");
  assert.equal(nodes.installDialog.open,true);
  assert.equal(nodes.installPrompt.hidden,true);
  assert.equal(nodes.installInstructions.hidden,false);
  let prompted=false,prevented=false;
  listeners.beforeinstallprompt({preventDefault(){prevented=true;},prompt(){prompted=true;},userChoice:Promise.resolve({outcome:"accepted"})});
  assert.equal(prevented,true);assert.equal(prompted,false);assert.equal(nodes.installPrompt.hidden,false);
  await nodes.installPrompt.handlers.click();
  assert.equal(prompted,true);assert.equal(nodes.installPrompt.hidden,true);
  assert.match(nodes.installStatus.textContent,/Installation requested/);
  listeners.appinstalled();
  assert.match(nodes.installStatus.textContent,/already installed/);
});

test("Settings shortcut immediately invokes the native prompt when available",async()=>{
  const {listeners,nodes}=installUI("");
  let prompted=false;
  listeners.beforeinstallprompt({preventDefault(){},prompt(){prompted=true;},userChoice:Promise.resolve({outcome:"accepted"})});
  await nodes.installApp.handlers.click();
  assert.equal(prompted,true);assert.equal(nodes.installDialog.open,false);
});
test("Settings shortcut opens manual instructions when a native prompt is unavailable",async()=>{
  const {nodes}=installUI("");
  await nodes.installApp.handlers.click();
  assert.equal(nodes.installDialog.open,true);
  assert.equal(nodes.installInstructions.hidden,false);
});

test("Firefox on Android displays Firefox instructions only, never a Chrome requirement",async()=>{
  const {nodes}=installUI("",{userAgent:"Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0"});
  await nodes.installApp.handlers.click();
  assert.equal(nodes.installDialog.open,true);
  assert.equal(nodes.installFirefox.hidden,false);
  assert.equal(nodes.installAndroid.hidden,true);
  assert.equal(nodes.installApple.hidden,true);
  assert.equal(nodes.installGeneric.hidden,true);
  assert.match(nodes.installStatus.textContent,/Firefox requires/);
  assert.equal(nodes.installPrompt.hidden,true);
});
test("other Android browsers get generic menu instructions",async()=>{
  const {nodes}=installUI("?install=1",{userAgent:"Mozilla/5.0 (Linux; Android 16) SamsungBrowser/30.0"});
  assert.equal(nodes.installAndroid.hidden,false);
  assert.equal(nodes.installFirefox.hidden,true);
});
test("iOS browsers get Share menu instructions",()=>{
  const {nodes}=installUI("?install=1",{userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)"});
  assert.equal(nodes.installApple.hidden,false);
  assert.equal(nodes.installAndroid.hidden,true);
});
test("future browser install API is invoked directly when supported",async()=>{
  let called=0;
  const {nodes}=installUI("",{userAgent:"Example Mobile Browser",install:async()=>{called++;}});
  await nodes.installApp.handlers.click();
  assert.equal(called,1);
  assert.match(nodes.installStatus.textContent,/Installation requested/);
});




test("About and privacy share a single popup, with the old About URL forwarding to it",()=>{
  const html=read("index.html"),about=read("about.html"),app=read("app.js"),sw=read("sw.js");
  const modal=html.slice(html.indexOf('<dialog id="privacyDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="privacyDialog"')));
  assert.match(modal,/<h3>Why does RIP exist\?<\/h3>\s*<p>Wanting to stay informed/);
  assert.match(modal,/consider supporting it directly/);
  assert.match(modal,/Every story links back to its original publisher/);
  assert.match(modal,/RIP does not bypass paywalls/);
  assert.match(modal,/Your data/);
  assert.match(modal,/id="statusList"/);
  assert.match(html,/id="aboutSettings"/);
  assert.ok(!html.includes('href="about.html"'));
  assert.ok(app.includes('$("aboutSettings").addEventListener("click",openPrivacy)'));
  assert.ok(app.includes('new URLSearchParams(location.search).get("about")==="1"'));
  assert.ok(about.includes('content="0; url=./?about=1"'));
  assert.match(sw,/about\.html/);
});
test("offline old About navigation returns its forwarding page",async()=>{
  const w=worker(),home="https://example.test/RIP/";
  w.stored.set(home,new Response("news"));
  w.stored.set(home+"about.html",new Response("philosophy"));
  w.setNetwork(async()=>{throw new Error("offline");});
  assert.equal(await (await w.request(home+"about.html","navigate")).text(),"philosophy");
});

test("RIP branding is consistent while the installed app identity stays stable",()=>{
  assert.match(read("index.html"),/<title>RIP<\/title>/);
  assert.match(read("index.html"),/aria-label="RIP home"/);
  assert.match(read("index.html"),/RIP \(Read in Peace\)/);
  assert.match(read("install.js"),/RIP is already installed/);
  assert.match(read("app.js"),/UntrackedNews-settings/);
  assert.match(read("app.js"),/rip-settings\.json/);
});

test("new repository and project site links use RIP",()=>{
  for(const p of ["index.html"]){
    const html=read(p);
    assert.ok(html.includes("https://github.com/LexKravitz/RIP"));
    assert.ok(!html.includes("github.com/LexKravitz/UntrackedNews"));
  }
  assert.match(read("sw.js"),/const PREFIX="rip-pwa-"/);
});

test("the welcome screen presents custom tags and a precise local-only privacy promise",()=>{
  const html=read("index.html");
  const welcome=html.slice(html.indexOf('<section id="welcome"'),html.indexOf("</section>",html.indexOf('<section id="welcome"')));
  assert.match(welcome,/id="welcomeTagInput"/);
  assert.match(welcome,/id="welcomeTagAdd"/);
  assert.match(welcome,/id="welcomeTags"/);
  assert.match(welcome,/saved only in your browser, never in the cloud/);
  assert.match(welcome,/No account\. No tracking\. No ghosts\./);
});

test("research topic question starts hidden and is linked to the research checkbox",()=>{
  const html=read("index.html");assert.match(html,/id="welcomeResearch" aria-controls="welcomeResearchTopics"/);
  assert.match(html,/id="welcomeResearchTopics"[^>]*hidden/);assert.match(html,/What research topics are you interested in\?/);
  assert.match(html,/id="welcomeResearchInput"/);
  assert.match(html,/id="welcomeResearchAdd"/);assert.match(html,/id="welcomeResearchTags"/);
  assert.match(html,/id="settingsResearchInput"/);assert.match(html,/id="settingsResearchTags"/);
});

test("Settings puts the local data summary and clear everything first",()=>{
  const html=read("index.html"),settings=html.slice(html.indexOf('<dialog id="settingsDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="settingsDialog"')));
  assert.match(settings,/id="localDataSummary"/);assert.match(settings,/id="reset"[^>]*>Clear everything/);
  assert.ok(settings.indexOf('id="installApp"')<settings.indexOf('id="reset"'));
  assert.match(settings,/id="installApp"[^>]*><span class="install-shortcut-icon"/);
  assert.equal((settings.match(/id="installApp"/g)||[]).length,1);
  assert.equal((settings.match(/id="reset"/g)||[]).length,1);
});

test("settings consolidates the local-data heading into the subtitle and retains the counts",()=>{
  const html=read("index.html"),settings=html.slice(html.indexOf('<dialog id="settingsDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="settingsDialog"')));
  assert.match(settings,/<p id="localDataTitle">Everything you save stays on this device. <strong>No cloud sync. No account. No ghosts.<\/strong><\/p>/);
  assert.match(settings,/class="local-data-summary" aria-labelledby="localDataTitle"/);
  assert.ok(!settings.includes('<h3 id="localDataTitle">'));
  assert.match(settings,/<ul id="localDataSummary"><\/ul>/);
  const css=read("style.css");
  assert.match(css,/#settingsDialog \.dialog-head\{[^}]*padding-top:9px;padding-bottom:9px/);
  assert.match(css,/\.local-data-summary ul\{[^}]*line-height:1.35/);
});

test("Research tab has a distinct theme-aware accent whether selected or not",()=>{
  const css=read("style.css");
  assert.match(css,/\.nav-item\[data-page="Research"\]\{color:var\(--research-ink\)\}/);
  assert.match(css,/\.nav-item\[data-page="Research"\]\.active\{[^}]*background:var\(--research-bg\)/);
  assert.equal((css.match(/--research-ink:#/g)||[]).length,3);
});

test("About RIP and the theme toggle are grouped in the Settings header, not the main header or lower settings",()=>{
  const html=read("index.html"),header=html.slice(html.indexOf('<header class="topbar">'),html.indexOf('</header>'));
  const settings=html.slice(html.indexOf('<dialog id="settingsDialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="settingsDialog"')));
  const top=settings.slice(0,settings.indexOf('<div class="dialog-scroll">'));
  assert.match(top,/<h2 id="settingsTitle">Settings<\/h2>/);
  assert.match(top,/id="aboutSettings"[^>]*>About RIP<\/button>/);
  assert.match(top,/id="toggleTheme"[^>]*aria-label="Switch to light mode"/);
  assert.ok(!header.includes('id="about"')&&!header.includes('No tracking'));
  assert.ok(!settings.includes('id="theme"')&&!settings.includes('<h3>Appearance</h3>'));
  assert.equal((html.match(/id="aboutSettings"/g)||[]).length,1);
  assert.match(read("app.js"),/\$\("toggleTheme"\)\.addEventListener\("click",toggleTheme\)/);
});

test("research gallery is hidden by default and permits local Blob images without external image requests",()=>{
  const html=read("index.html"),app=read("app.js");
  assert.match(html,/id="showFigures"[^>]*aria-controls="previewFigures"[^>]*hidden/);
  assert.match(html,/id="previewFigures"[^>]*hidden/);
  assert.match(html,/img-src 'self' data: blob:;/);
  assert.ok(app.includes('$("showFigures").addEventListener("click",toggleResearchFigures)'));
  assert.match(app,/URL\.createObjectURL\(new Blob/);
  assert.match(app,/URL\.revokeObjectURL/);
});

test("desktop header, tabs and reader use the same centered outer width and horizontal gutter",()=>{
  const css=read("style.css");
  assert.match(css,/--layout-width:840px;--layout-gutter:24px/);
  for(const selector of [".top-inner",".tabbar",".reader"]){
    const rule=css.slice(css.indexOf(selector+"{")).split("}")[0];
    assert.ok(rule.includes("max-width:var(--layout-width)"),selector);
    assert.ok(rule.includes("var(--layout-gutter)"),selector);
  }
  assert.match(css,/\.topbar:not\(\.philosophy-topbar\)::after\{[^}]*max-width:calc\(var\(--layout-width\) - 2 \* var\(--layout-gutter\)\)/);
  assert.match(css,/@media\(max-width:680px\)\{\s*\.top-inner\{height:56px;padding:0 15px\}/);
});
