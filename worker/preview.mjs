// Untracked News: optional, on-demand public article excerpts. No dependencies.
// Deploy as a Cloudflare Worker (Free); disable Workers Logs and traces.
const ORIGIN = "https://lexkravitz.github.io";
const AGENT = "UntrackedNewsPreview";
const UA = AGENT + "/1.0 (+https://github.com/LexKravitz/UntrackedNews)";
const DOMAINS = ["npr.org","theguardian.com","quantamagazine.org","sciencedaily.com",
  "hackaday.com","theregister.com","theregister.co.uk","eff.org","missouriindependent.com",
  "nextstl.com","ksdk.com","pmc.ncbi.nlm.nih.gov"];
const MAX_HTML = 1500000, MAX_TEXT = 4500, MAX_ROBOTS = 128000;
const gates = /(?:\bisAccessibleForFree["']?\s*[:=]\s*["']?(?:false|0)\b|class=["'][^"']*\b(?:paywall|subscription-wall|subscriber-only|premium-content)\b|id=["'](?:paywall|subscription-wall)["'])/i;
const blockedText = /\b(?:subscribe to (?:continue|read|unlock)|sign in to (?:continue|read)|for subscribers only|available (?:only )?to subscribers|members.only content)\b/i;
export function articleURL(raw) {
  try {
    if(typeof raw!=="string"||raw.length>1800)return null;
    const url=new URL(raw);
    // Exact publisher hosts only: not arbitrary subdomains, ports, or redirects.
    if(url.protocol!=="https:"||url.username||url.password||url.port||
      !DOMAINS.some(d=>url.hostname===d||url.hostname==="www."+d))return null;
    if(url.pathname==="/"||/(?:^|\/)(?:login|logout|signin|sign-in|subscribe|account|search|api|feed|rss|wp-admin|wp-json|checkout|register|redirect|auth)(?:\/|$)/i.test(url.pathname))return null;
    if(url.hostname==="pmc.ncbi.nlm.nih.gov"&&!/^\/articles\/PMC\d+\/?$/.test(url.pathname))return null;
    // Never pass tracking IDs or arbitrary query parameters to the publisher.
    url.search="";url.hash="";
    return url;
  }catch{return null;}
}
function domainFor(u){return DOMAINS.find(d=>u.hostname===d||u.hostname==="www."+d);}
function outgoingHeaders(accept) {
  // Fresh headers, never cloned from the incoming browser request.
  // Suppress visitor IP propagation where the Workers runtime permits it.
  return {"Accept":accept,"User-Agent":UA,"CF-Connecting-IP":"2a06:98c0:3600::103"};
}
async function fetchPublic(url,accept,signal,fetcher){
  return fetcher(url.href,{method:"GET",headers:outgoingHeaders(accept),
    redirect:"manual",cache:"no-store",signal});
}
export async function readBounded(res,limit){
  if(Number(res.headers.get("content-length"))>limit||!res.body)throw Error("size");
  const reader=res.body.getReader(), chunks=[];let n=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      n+=value.byteLength;if(n>limit){await reader.cancel();throw Error("size");}chunks.push(value);}
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(n);let pos=0;
  for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  return new TextDecoder().decode(bytes);
}
export function robotsAllows(text,url){
  // RFC 9309-style groups: use the longest matching product token, otherwise *;
  // among its rules use longest matching path, Allow wins equal lengths.
  const groups=[];let group=null;
  for(const line of text.split(/\r?\n/)){
    const m=line.replace(/#.*$/,"").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);if(!m)continue;
    const key=m[1].toLowerCase(),value=m[2];
    if(key==="user-agent"){
      if(!group||group.rules.length){group={agents:[],rules:[]};groups.push(group);}
      if(value)group.agents.push(value.toLowerCase());
    }else if(group&&(key==="allow"||key==="disallow"))group.rules.push({allow:key==="allow",path:value});
  }
  const product=AGENT.toLowerCase();
  const match=g=>Math.max(-1,...g.agents.map(a=>a==="*"?0:product.startsWith(a)?a.length:-1));
  const best=Math.max(-1,...groups.map(match));
  if(best<0)return true;
  let length=-1,allowed=true;
  for(const g of groups.filter(g=>match(g)===best))for(const rule of g.rules){
    const path=rule.path;if(!path)continue;
    const terminal=path.endsWith("$"),raw=terminal?path.slice(0,-1):path;
    const pattern=raw.split("*").map(s=>s.replace(/[.*+?^$\{\}()|[\]\\]/g,"\\$&")).join(".*");
    if(new RegExp("^"+pattern+(terminal?"$":"")).test(url.pathname+url.search)){
      const n=raw.replace(/\*/g,"").length;if(n>length||(n===length&&rule.allow)){length=n;allowed=rule.allow;}
    }
  }
  return allowed;
}
async function checkRobots(url,signal,fetcher){
  const r=await fetchPublic(new URL("/robots.txt",url.origin),"text/plain, */*;q=0.1",signal,fetcher);
  if(r.status===404||r.status===410){await r.body?.cancel();return true;}
  // Fail closed if the publisher refuses or cannot be checked. Do not follow
  // a robots redirect to a third party or retry a denied request.
  if(!r.ok){await r.body?.cancel();return false;}
  return robotsAllows(await readBounded(r,MAX_ROBOTS),url);
}
function snippetLimit(directive){
  if(/\b(?:nosnippet|none)\b/i.test(directive))return 0;
  const matches=[...directive.matchAll(/max-snippet\s*:\s*(\d+)/gi)].map(x=>Number(x[1]));
  return Math.min(MAX_TEXT,...matches);
}
const normalized=s=>s.replace(/\s+/g," ").trim();
export function finishExcerpt(candidates,author,limit=MAX_TEXT){
  if(limit<=0)return null;
  const useful=candidates.map(ps=>ps.map(normalized).filter(p=>p.length>=40&&!blockedText.test(p)));
  const raw=useful.find(ps=>ps.join(" ").length>=180);
  if(!raw)return null;
  const out=[];let chars=0,truncated=false;
  for(const p of [...new Set(raw)]){
    if(out.length>=8||chars>=limit){truncated=true;break;}
    const left=limit-chars;
    if(p.length>left){const cut=p.slice(0,left).replace(/\s+\S*$/,"").trim();if(cut)out.push(cut);truncated=true;break;}
    out.push(p);chars+=p.length+2;
  }
  return out.length?{paragraphs:out,author:normalized(author||"").slice(0,240),truncated}:null;
}
export async function extractExcerpt(html,robotsHeader=""){
  // Read only normal visible markup; never use scripts, embedded article-body
  // JSON, subscriber-only markup, alternate cache copies or JS execution.
  if(gates.test(html)||snippetLimit(robotsHeader)===0)return null;
  const groups=[[],[],[]];let author="",limit=snippetLimit(robotsHeader),restricted=false;
  const rewriter=new HTMLRewriter();
  rewriter.on("meta",{element(e){
    const name=(e.getAttribute("name")||e.getAttribute("property")||"").toLowerCase();
    const value=e.getAttribute("content")||"";
    if(name==="author"||name==="article:author"){if(!author&&!/^https?:/i.test(value))author=value;}
    if(name==="robots"||name==="googlebot"||name===AGENT.toLowerCase())limit=Math.min(limit,snippetLimit(value));
  }});
  for(const selector of ["script","style","noscript","template","aside","nav","footer","header","form","figure","[hidden]",'[aria-hidden="true"]',"[data-nosnippet]"]){
    rewriter.on(selector,{element(e){e.remove();}});
  }
  const selectors=['[itemprop="articleBody"] p',"article p","main p"];
  selectors.forEach((selector,index)=>{
    let current=null;
    rewriter.on(selector,{
      element(e){current="";e.onEndTag(()=>{if(current!==null){if(blockedText.test(current))restricted=true;
        if(groups[index].length<30)groups[index].push(current);current=null;}});},
      text(t){if(current!==null&&!t.removed&&current.length<7000)current+=t.text;}
    });
  });
  // Consume the transformation to run the native streaming parse. Discard HTML.
  await rewriter.transform(new Response(html)).arrayBuffer();
  return restricted?null:finishExcerpt(groups,author,limit);
}
function respond(data,status=200,origin=null){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(origin===ORIGIN)headers["Access-Control-Allow-Origin"]=ORIGIN;
  return new Response(JSON.stringify(data),{status,headers});
}
const fail=(origin,status=200)=>respond({ok:false,message:"Text preview unavailable. Open the original article."},status,origin);
export async function handle(request,fetcher=fetch,extract=extractExcerpt){
  const url=new URL(request.url),origin=request.headers.get("Origin");
  if(request.method==="GET"&&url.pathname==="/")return respond({service:"Untracked News preview",version:1},200,origin);
  if(url.pathname!=="/preview"||origin!==ORIGIN)return fail(origin,403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{
    "Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"86400",
    "Cache-Control":"no-store","Vary":"Origin"}});
  if(request.method!=="POST"||!request.headers.get("Content-Type")?.startsWith("application/json"))return fail(origin,405);
  let target;
  try{const body=JSON.parse(await readBounded(request,2200));target=articleURL(body.url);}catch{return fail(origin,400);}
  if(!target)return fail(origin,400);
  const signal=AbortSignal.timeout(9500);
  try{
    const domain=domainFor(target);
    let article;
    for(let hop=0;hop<3;hop++){
      if(!await checkRobots(target,signal,fetcher))return fail(origin);
      article=await fetchPublic(target,"text/html, application/xhtml+xml;q=0.9",signal,fetcher);
      if(![301,302,303,307,308].includes(article.status))break;
      const loc=article.headers.get("location");await article.body?.cancel();
      const next=loc&&articleURL(new URL(loc,target).href);
      if(!next||domainFor(next)!==domain||next.href===target.href||hop===2)return fail(origin);
      target=next;article=null;
    }
    if(!article||!article.ok||!/^text\/html\b|^application\/xhtml\+xml\b/i.test(article.headers.get("content-type")||"")){
      await article?.body?.cancel();return fail(origin);
    }
    const directive=article.headers.get("x-robots-tag")||"";
    if(snippetLimit(directive)===0){await article.body?.cancel();return fail(origin);}
    const html=await readBounded(article,MAX_HTML);
    const excerpt=await extract(html,directive);
    if(!excerpt)return fail(origin);
    return respond({ok:true,...excerpt},200,origin);
  }catch{return fail(origin);}
}
export default {fetch(request){return handle(request);}};
