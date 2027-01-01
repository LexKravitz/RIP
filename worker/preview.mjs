// RIP — Read in Peace: optional, on-demand public article text and licensed research figures. No dependencies.
// Deploy as a Cloudflare Worker (Free); disable Workers Logs and traces.
const ORIGIN = "https://lexkravitz.github.io";
const AGENT = "UntrackedNewsPreview";
const UA = AGENT + "/5.0 (+https://github.com/LexKravitz/RIP)";
// Exact, deliberately curated news domains from sources.json. Never allow
// arbitrary subdomains, user-provided RSS sites, or arbitrary URL proxies.
const DOMAINS = [
  "adafruit.com","aljazeera.com","arduino.cc","bikeexif.com","bikepacking.com",
  "budgetbytes.com","cbc.ca","chessbase.com","craftgossip.com","dezeen.com",
  "dw.com","eff.org","engadget.com","france24.com","gamingonlinux.com",
  "gardentherapy.ca","hackaday.com","insideevs.com","ksdk.com","lichess.org",
  "lostartpress.com","meeplemountain.com","missouriindependent.com","motor1.com","nasa.gov",
  "nextstl.com","npr.org","pbs.org","petapixel.com","phys.org",
  "propublica.org","quantamagazine.org","raspberrypi.com","rideapart.com","ridermagazine.com",
  "sciencedaily.com","smithsonianmag.com","stateline.org","theconversation.com","theguardian.com",
  "theregister.co.uk","theregister.com","universetoday.com","usgs.gov"
];
const PMC = "pmc.ncbi.nlm.nih.gov";
const APPROVED_HOSTS=new Map(DOMAINS.flatMap(d=>[[d,d],["www."+d,d]]));
APPROVED_HOSTS.set(PMC,PMC);
// Known article-bearing subdomains only, not entire publisher DNS zones.
for(const [host,domain] of [
  ["blog.adafruit.com","adafruit.com"],
  ["learn.adafruit.com","adafruit.com"],
  ["blog.arduino.cc","arduino.cc"],
  ["blog.lostartpress.com","lostartpress.com"],
  ["en.chessbase.com","chessbase.com"],
  ["science.nasa.gov","nasa.gov"],
  ["blogs.nasa.gov","nasa.gov"],
])APPROVED_HOSTS.set(host,domain);
const MAX_HTML = 2500000, MAX_TEXT = 120000, MAX_BLOCKS = 750, MAX_ROBOTS = 128000;
const gates = /(?:\bisAccessibleForFree["']?\s*[:=]\s*["']?(?:false|0)\b|class=["'][^"']*\b(?:paywall|subscription-wall|subscriber-only|premium-content)\b|id=["'](?:paywall|subscription-wall)["'])/i;
const blockedText = /\b(?:subscribe to (?:continue|read|unlock)|sign in to (?:continue|read)|for subscribers only|available (?:only )?to subscribers|members.only content)\b/i;
export function articleURL(raw) {
  try {
    if(typeof raw!=="string"||raw.length>1800)return null;
    const url=new URL(raw);
    // Exact publisher hosts only: not arbitrary subdomains, ports, or redirects.
    if(url.protocol!=="https:"||url.username||url.password||url.port||
      !APPROVED_HOSTS.has(url.hostname))return null;
    if(url.pathname==="/"||/\/(?:rss(?:\.xml)?|feed(?:\.xml)?|article_rss\.php|index\.atom)$/i.test(url.pathname)||/(?:^|\/)(?:login|logout|signin|sign-in|subscribe|account|search|api|feed|rss|wp-admin|wp-json|checkout|register|redirect|auth|oauth|admin|dashboard|wp-login\.php|private)(?:\/|$)/i.test(url.pathname))return null;
    if(domainFor(url)===PMC&&!/^\/articles\/PMC\d+\/?$/.test(url.pathname))return null;
    // Never pass tracking IDs or arbitrary query parameters to the publisher.
    url.search="";url.hash="";
    return url;
  }catch{return null;}
}
function domainFor(u){return APPROVED_HOSTS.get(u.hostname);}
function outgoingHeaders(accept) {
  // Fresh headers, never cloned from the incoming browser request.
  // Suppress visitor IP propagation where the Workers runtime permits it.
  return {"Accept":accept,"User-Agent":UA,"CF-Connecting-IP":"2a06:98c0:3600::103"};
}
async function fetchPublic(url,accept,signal,fetcher){
  return fetcher(url.href,{method:"GET",headers:outgoingHeaders(accept),
    redirect:"manual",cache:"no-store",signal});
}
export async function readBoundedBytes(res,limit){
  if(Number(res.headers.get("content-length"))>limit||!res.body){await res.body?.cancel();throw Error("size");}
  const reader=res.body.getReader(), chunks=[];let n=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      n+=value.byteLength;if(n>limit){await reader.cancel();throw Error("size");}chunks.push(value);}
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(n);let pos=0;
  for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  return bytes;
}
export async function readBounded(res,limit){return new TextDecoder().decode(await readBoundedBytes(res,limit));}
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
// Only public publisher policy files are cached, never article text, request
// URLs, or visitor metadata. Isolate memory is ephemeral and not shared globally.
const ROBOTS_POLICY_TTL=5*60*1000;
const robotsPolicies=new Map();
function robotsPolicyTTL(response){
  const control=response.headers.get("Cache-Control")||"";
  if(/(?:^|,)\s*(?:no-store|no-cache|private)(?:\s*[=,]|\s*$)/i.test(control))return 0;
  if(response.headers.get("Vary")?.trim()==="*")return 0;
  const maxAge=control.match(/(?:^|,)\s*(?:s-maxage|max-age)\s*=\s*"?(\d+)/gi)||[];
  const max=Math.min(ROBOTS_POLICY_TTL,...maxAge.map(s=>Number(s.match(/\d+/)[0])*1000));
  const age=Math.max(0,Number(response.headers.get("Age"))||0)*1000;
  const expires=Date.parse(response.headers.get("Expires")||"");
  return Math.max(0,Math.min(max-age,Number.isFinite(expires)?expires-Date.now():Infinity));
}
async function checkRobots(url,signal,fetcher,policyCache){
  const origin=url.origin,policy=policyCache?.get(origin);
  if(policy&&policy.expires>Date.now())return robotsAllows(policy.text,url);
  policyCache?.delete(origin);
  const r=await fetchPublic(new URL("/robots.txt",url.origin),"text/plain, */*;q=0.1",signal,fetcher);
  if(r.status===404||r.status===410){await r.body?.cancel();return true;}
  // Fail closed if the publisher refuses or cannot be checked. Do not follow
  // a robots redirect to a third party or retry a denied request.
  if(!r.ok){await r.body?.cancel();return false;}
  const text=await readBounded(r,MAX_ROBOTS),ttl=robotsPolicyTTL(r);
  // A missing or unreachable robots file is never cached as permission.
  if(policyCache&&ttl>0)policyCache.set(origin,{text,expires:Date.now()+ttl});
  return robotsAllows(text,url);
}
function snippetLimit(directive){
  if(/\b(?:nosnippet|none)\b/i.test(directive))return 0;
  const matches=[...directive.matchAll(/max-snippet\s*:\s*(\d+)/gi)].map(x=>Number(x[1]));
  return Math.min(MAX_TEXT,...matches);
}
const normalized=s=>s.replace(/\s+/g," ").trim();
// Anchor calls to action so an article discussing newsletters is not removed.
export function isBoilerplate(p){
  return /(?:\b(?:hide|show|toggle) caption\s*|\benlarge this image\s*)$/i.test(p)
    || /^(?:photo(?:graph)?|image|illustration|video) (?:credit|caption)s?\s*:/i.test(p)
    || /^(?:sign up|subscribe|register|get updates|join (?:our|the))\b.{0,400}\b(?:newsletter|inbox|email updates|daily briefing)\b/i.test(p)
    || /^(?:get|receive|have)\b.{0,100}\b(?:newsletter|headlines|stories|news)\b.{0,200}\b(?:in your inbox|by email|delivered to you)\b/i.test(p)
    || /^(?:related (?:stories|articles|coverage|posts)|read more|more on this story|you may also like|recommended reading|more from .+|advertisement|sponsored content|share (?:this )?(?:article|story)|enlarge this image|hide caption|show caption|toggle caption)$/i.test(p);
}
export function finishExcerpt(candidates,author,limit=MAX_TEXT){
  limit=Math.min(MAX_TEXT,limit);
  if(limit<=0)return null;
  const useful=candidates.map(ps=>{
    const clean=ps.map(normalized).filter(p=>p&&!blockedText.test(p)&&!isBoilerplate(p));
    clean.truncated=!!ps.truncated;
    return clean;
  });
  // Prefer a recognized article body to the broader page. Keep short paragraphs
  // and headings, rather than dropping authentic text based on paragraph length.
  const raw=useful.find(ps=>ps.join(" ").length>=180);
  if(!raw)return null;
  const out=[];let chars=0,truncated=raw.truncated;
  for(const p of [...new Set(raw)]){
    const left=limit-chars-(out.length?2:0);
    if(out.length>=MAX_BLOCKS||left<=0){truncated=true;break;}
    if(p.length>left){
      const cut=p.slice(0,left);
      const wordEnd=cut.lastIndexOf(" ");
      const text=(wordEnd>0?cut.slice(0,wordEnd):cut).trim();
      if(text)out.push(text);
      truncated=true;break;
    }
    chars+=p.length+(out.length?2:0);out.push(p);
  }
  return out.length?{paragraphs:out,author:normalized(author||"").slice(0,240),truncated:!!truncated}:null;
}
// Keep selectors narrow and targeted; article/main are fallbacks. Do not
// try embedded JSON, alternate page copies, or content outside the visible page.
export function bodySelectors(target=""){
  let host="";
  try{host=domainFor(new URL(target))||"";}catch{}
  const specific={
    "npr.org":["#storytext",".storytext"],
    "theguardian.com":['[data-gu-name="body"]',".article-body-commercial-selector"],
    "sciencedaily.com":["#text"],
    "hackaday.com":[".entry-content"],
    "missouriindependent.com":[".entry-content"],
    "nextstl.com":[".entry-content"],
    "quantamagazine.org":[".article-content"],
    "theregister.com":["#body"],
    "theregister.co.uk":["#body"],
    "eff.org":[".field-name-body"],
    "ksdk.com":[".article__body"],
    "pmc.ncbi.nlm.nih.gov":[".pmc-article","#mc"],
    "pbs.org":[".body-text",".article-body"],
    "propublica.org":[".article-body",".story-body"],
    "stateline.org":[".entry-content"],
    "aljazeera.com":[".wysiwyg",".article-p-wrapper"],
    "france24.com":[".t-content__body"],
    "dw.com":[".rich-text"],
    "cbc.ca":[".story-content"],
    "theconversation.com":[".article-body",".content-body"],
    "smithsonianmag.com":[".article-body"],
    "nasa.gov":[".entry-content",".hds-content-item"],
    "phys.org":[".article-main",".article-body"],
    "usgs.gov":[".field--name-body"],
    "engadget.com":[".caas-body",".article-body"],
    "motor1.com":[".article-content",".article-body"],
    "insideevs.com":[".article-content",".article-body"],
    "rideapart.com":[".article-content",".article-body"],
    "gamingonlinux.com":[".article_body",".article-body"],
    "lichess.org":[".ublog-post__content",".ublog-post__body"],
    "chessbase.com":[".article-content",".article-body"]
  };
  const wordpress=new Set(["ridermagazine.com","bikeexif.com","adafruit.com","arduino.cc","raspberrypi.com","bikepacking.com","petapixel.com","dezeen.com","lostartpress.com","gardentherapy.ca","craftgossip.com","budgetbytes.com","meeplemountain.com","universetoday.com"]);
  const targeted=wordpress.has(host)?[".entry-content",".post-content",".td-post-content"]:specific[host]||[];
  return [...new Set([...targeted,'[itemprop="articleBody"]',".article-body",".article-content",".entry-content","article","main"])];
}
export async function extractExcerpt(html,robotsHeader="",target=""){
  if(gates.test(html)||snippetLimit(robotsHeader)===0)return null;
  const selectors=bodySelectors(target);
  const groups=selectors.map(()=>({blocks:[],truncated:false,chars:0}));
  let author="",limit=snippetLimit(robotsHeader),restricted=false,excluded=false,order=0;
  const rewriter=new HTMLRewriter();
  rewriter.on("meta",{element(e){
    const name=(e.getAttribute("name")||e.getAttribute("property")||"").toLowerCase();
    const value=e.getAttribute("content")||"";
    if(name==="author"||name==="article:author"){if(!author&&!/^https?:/i.test(value))author=value;}
    if(name==="robots"||name==="googlebot"||name===AGENT.toLowerCase())limit=Math.min(limit,snippetLimit(value));
  }});
  // Remove common photo/caption, newsletter, promotional and sharing containers
  // before reading the body. Keep figure captions out, not article prose.
  const discard=["script","style","noscript","template","aside","nav","footer","header","form","figure","figcaption","button","svg",
    "[hidden]",'[aria-hidden="true"]','[style*="display:none"]','[style*="display: none"]',
    '[class*="caption"]','[class*="photo-credit"]','[class*="image-credit"]','[class*="imagewrap"]','[class*="image-wrap"]',
    '[class*="newsletter"]','[id*="newsletter"]','[class*="signup"]','[class*="sign-up"]',
    '[class*="subscribe-promo"]','[class*="related-content"]','[class*="related-stories"]','[class*="share-tools"]',
     '[class*="social-share"]','[class*="advertisement"]','[class*="advertising"]','[class*="author-bio"]',
    '[class*="related-post"]','[class*="related-article"]','[class*="recommendation"]','[class*="share-buttons"]',
    '[class*="post-tags"]','[class*="article-tags"]','[class*="tag-list"]','[class*="breadcrumbs"]',
    '[class*="ad-container"]','[class*="ad-wrapper"]','[class*="cookie-banner"]'];
  for(const selector of discard)rewriter.on(selector,{element(e){e.remove();}});
  rewriter.on("[data-nosnippet]",{element(e){excluded=true;e.remove();}});
  selectors.forEach((selector,index)=>{
    const group=groups[index];
    // Separate handlers keep paragraph and heading captures independent.
    for(const tag of ["p","h2","h3","h4","li"]){
      let current=null;
      rewriter.on(selector+" "+tag,{
        element(e){
          if(e.removed)return;
          const block={text:"",order:order++,clipped:false,previous:current};
          current=block;
          e.onEndTag(()=>{
            if(blockedText.test(block.text))restricted=true;
            const value=normalized(block.text);
            if(value&&!isBoilerplate(value)){
              if(group.blocks.length<MAX_BLOCKS&&group.chars<MAX_TEXT*2){
                group.blocks.push({text:value,order:block.order});group.chars+=value.length;
              }else group.truncated=true;
              if(block.clipped)group.truncated=true;
            }
            current=block.previous;
          });
        },
        text(t){
          if(current===null||t.removed)return;
          const left=MAX_TEXT-current.text.length;
          if(t.text.length>left)current.clipped=true;
          if(left>0)current.text+=t.text.slice(0,left);
        }
      });
    }
  });
  // Consume the transformation to run the native streaming parse. Discard HTML.
  await rewriter.transform(new Response(html)).arrayBuffer();
  if(restricted)return null;
  const candidates=groups.map((group,index)=>{
    const values=group.blocks.sort((a,b)=>a.order-b.order).map(b=>b.text);
    // An article/main fallback may omit genuine paragraphs or include other
    // page blocks. Label it as an excerpt rather than claiming completeness.
    values.truncated=group.truncated||excluded||["article","main"].includes(selectors[index]);
    return values;
  });
  return finishExcerpt(candidates,author,limit);
}
function respond(data,status=200,origin=null){
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Vary":"Origin"};
  if(origin===ORIGIN)headers["Access-Control-Allow-Origin"]=ORIGIN;
  return new Response(JSON.stringify(data),{status,headers});
}
const fail=(origin,status=200)=>respond({ok:false,message:"Text preview unavailable. Open the original article."},status,origin);
// Official PMC Article Datasets: only the public licensed archive, never a
// client-supplied image URL, a publisher webpage, or an arbitrary proxy.
// https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/
const PMC_ARCHIVE="https://pmc-oa-opendata.s3.amazonaws.com";
const PMC_BUCKET="pmc-oa-opendata";
const FIGURE_MAX=10, FIGURE_IMAGE_MAX=3*1024*1024, FIGURE_BYTES_MAX=8*1024*1024;
const FIGURE_META_MAX=160000, FIGURE_XML_MAX=1800000, FIGURE_VERSIONS_MAX=5;
// RIP is free and noncommercial. A commercial fork must set this to false.
const ALLOW_NONCOMMERCIAL_FIGURES=true;
const FIGURE_TYPE="application/vnd.rip.figures";
const FIGURE_MIMES={"jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png","webp":"image/webp"};
const pmcID=id=>typeof id==="string"&&/^PMC[1-9]\d{0,10}$/.test(id);
function safeLicense(code){
  if(typeof code!=="string")return "";
  const c=code.trim().toUpperCase().replace(/\s+/g," ");
  if(c==="CC0"||/^CC BY(?:-SA|-ND)?$/.test(c))return c;
  if(ALLOW_NONCOMMERCIAL_FIGURES&&/^CC BY-NC(?:-SA|-ND)?$/.test(c))return c;
  return "";
}
function xmlUnescape(s){
  const named={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",alpha:"α",beta:"β",gamma:"γ",mu:"μ",ndash:"–",mdash:"—",times:"×",plusmn:"±",copy:"©"};
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi,(whole,entity)=>{
    if(entity[0]!=="#")return Object.prototype.hasOwnProperty.call(named,entity)?named[entity]:whole;
    const num=entity[1].toLowerCase()==="x"?parseInt(entity.slice(2),16):parseInt(entity.slice(1),10);
    return Number.isInteger(num)&&num>0&&num<=0x10ffff&&!(num>=0xd800&&num<=0xdfff)?String.fromCodePoint(num):"";
  });
}
function xmlText(s){
  // Never expand a DTD, execute XML or emit source markup into the browser.
  return normalized(xmlUnescape(s.replace(/<!--[^]*?-->/g,"").replace(/<\/?(?:p|title|list-item|break)(?:\s[^>]*)?\s*\/?>/gi," ").replace(/<[^>]*>/g,"")));
}
function xmlBlock(s,tag){
  return (s.match(new RegExp("<"+tag+"(?=[\\s>])[^>]*>([\\s\\S]*?)<\\/"+tag+"\\s*>","i"))||[])[1]||"";
}
function xmlAttribute(s,key){
  return xmlUnescape((s.match(new RegExp("(?:^|\\s)"+key+"\\s*=\\s*([\"'])(.*?)\\1","i"))||[])[2]||"");
}
function versionPrefixes(xml,id){
  if(!pmcID(id)||/<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml))return [];
  const versions=[];
  for(const match of xml.matchAll(/<CommonPrefixes>\s*<Prefix>(PMC\d+\.\d+)\/<\/Prefix>\s*<\/CommonPrefixes>/g)){
    if(match[1].startsWith(id+".")&&!versions.includes(match[1]))versions.push(match[1]);
  }
  // Do not guess the preferred version when the results are incomplete.
  return versions.length<=FIGURE_VERSIONS_MAX?versions:[];
}
function archiveMedia(raw,prefix){
  try{
    if(typeof raw!=="string"||raw.length>650)return null;
    const u=new URL(raw);
    if(!((u.protocol==="s3:"&&u.hostname===PMC_BUCKET)||(u.protocol==="https:"&&u.origin===PMC_ARCHIVE))||u.username||u.password||u.port||u.hash)return null;
    const path=decodeURIComponent(u.pathname),base="/"+prefix+"/";
    if(!path.startsWith(base))return null;
    const file=path.slice(base.length);
    if(!/^[\w][\w.()+ -]{0,190}\.(?:jpe?g|png|webp)$/i.test(file)||file.includes(".."))return null;
    const mime=FIGURE_MIMES[file.split(".").pop().toLowerCase()];
    return {file,mime,url:new URL(base+encodeURIComponent(file),PMC_ARCHIVE)};
  }catch{return null;}
}
function licenseURL(articleMeta,code){
  // Preserve the exact reported license version only if it is a real CC URL.
  const wanted=code==="CC0"?"zero":code.slice(3).toLowerCase();
  const markup=[...articleMeta.matchAll(/<license(?=[\s>])[^>]*>[\s\S]*?<\/license\s*>/gi)].map(m=>m[0]).join(" ");
  for(const m of markup.matchAll(/<(?:license|ext-link)(?=[\s>])[^>]*>/gi)){
    const raw=xmlAttribute(m[0],"xlink:href")||xmlAttribute(m[0],"href");
    try{
      const u=new URL(raw);
      if(!["http:","https:"].includes(u.protocol)||u.hostname!=="creativecommons.org"||u.username||u.password||u.port||u.search||u.hash)continue;
      const pattern=wanted==="zero"?/^\/publicdomain\/zero\/\d\.\d\/?$/:new RegExp("^/licenses/"+wanted+"/\\d\\.\\d/?$");
      if(pattern.test(u.pathname))return "https://creativecommons.org"+u.pathname;
    }catch{}
  }
  return "";
}
function figureAttribution(xml,meta,license){
  const front=xmlBlock(xml,"article-meta");
  const authors=[];
  for(const m of front.matchAll(/<contrib(?=[\s>])[^>]*>[\s\S]*?<\/contrib\s*>/gi)){
    const opening=m[0].slice(0,m[0].indexOf(">")+1);
    if(xmlAttribute(opening,"contrib-type")!=="author")continue;
    const family=xmlText(xmlBlock(m[0],"surname")),given=xmlText(xmlBlock(m[0],"given-names"));
    const name=[given,family].filter(Boolean).join(" ")||xmlText(xmlBlock(m[0],"collab"));
    if(name&&!authors.includes(name)&&authors.join(", ").length+name.length<3500)authors.push(name);
  }
  return {title:String(meta.title||"").slice(0,650),citation:String(meta.citation||"").slice(0,650),
    authors:authors.join(", "),copyright:xmlText(xmlBlock(front,"copyright-statement")).slice(0,500),
    license,licenseURL:licenseURL(front,license)};
}
export function archiveFigureRecords(xml,media,prefix){
  // Match figure elements, not graphical abstracts, inline math, tables,
  // supplementary attachments, advertising, or unrelated links.
  const files=(Array.isArray(media)?media:[]).slice(0,300).map(u=>archiveMedia(u,prefix)).filter(Boolean);
  const matchFile=href=>{
    if(!href||href.includes("/")||href.includes("\\")||href.includes(".."))return null;
    return files.find(x=>x.file===href)||files.find(x=>x.file.replace(/\.(?:jpe?g|png|webp)$/i,"")===href)||null;
  };
  let found=0;
  const records=[],seen=new Set();
  for(const m of xml.matchAll(/<fig(?=[\s>])[^>]*>[\s\S]*?<\/fig\s*>/gi)){
    const block=m[0],label=xmlText(xmlBlock(block,"label"));
    if(!/^(?:(?:extended\s+data\s+|extended\s+)?fig(?:ure)?\.?\s*)?\d+[a-z]?(?:\s|[.:]|$)/i.test(label)||label.length>90)continue;
    found++;
    const cap=xmlText(xmlBlock(block,"caption"));
    // A general article license need not include third-party images.
    // Err on the side of skipping figures with separate rights or credit notices.
    if(/<(?:permissions|license|copyright-statement|attrib)(?=[\s/>])/i.test(block)||
       /(?:©|\bcopyright\b|\b(?:adapted|reproduced|reprinted|modified|redrawn|borrowed)\s+from\b|\b(?:courtesy of|with permission|by permission|third.party|image credit|photo credit|biorender|all rights reserved)\b)/i.test(cap))continue;
    const graphics=[...block.matchAll(/<graphic(?=[\s>])[^>]*>/gi)];
    const asset=graphics.map(g=>matchFile(xmlAttribute(g[0],"xlink:href")||xmlAttribute(g[0],"href"))).find(Boolean);
    if(!asset||seen.has(asset.file))continue;
    seen.add(asset.file);
    records.push({...asset,label,caption:cap.length>5000?cap.slice(0,4999)+"…":cap});
  }
  // Keep ordinary figures first if JATS places extended data ahead of them.
  records.sort((a,b)=>Number(/^extended/i.test(a.label))-Number(/^extended/i.test(b.label)));
  return {found,records:records.slice(0,FIGURE_MAX)};
}
function rasterDimensions(bytes,mime){
  const b=bytes,view=new DataView(b.buffer,b.byteOffset,b.byteLength),ascii=(i,n)=>String.fromCharCode(...b.subarray(i,i+n));
  if(mime==="image/png"&&b.length>=33&&b[0]===137&&ascii(1,3)==="PNG"&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10&&ascii(12,4)==="IHDR")
    return [view.getUint32(16),view.getUint32(20)];
  if(mime==="image/jpeg"&&b.length>4&&b[0]===255&&b[1]===216){
    for(let i=2;i+8<b.length&&i<262144;){
      if(b[i++]!==255)return null;
      while(b[i]===255)i++;
      const marker=b[i++];if(marker===218||marker===217)return null;
      if(marker===1||(marker>=208&&marker<=215))continue;
      if(i+2>b.length)return null;
      const n=view.getUint16(i);if(n<2||i+n>b.length)return null;
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&n>=7)return [view.getUint16(i+5),view.getUint16(i+3)];
      i+=n;
    }
  }
  if(mime==="image/webp"&&b.length>=30&&ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP"){
    const chunk=ascii(12,4);
    if(chunk==="VP8X"&&!(b[20]&2))return [1+b[24]+256*b[25]+65536*b[26],1+b[27]+256*b[28]+65536*b[29]];
    if(chunk==="VP8L"&&b[20]===47)return [1+b[21]+((b[22]&63)<<8),1+(b[22]>>6)+(b[23]<<2)+((b[24]&15)<<10)];
    if(chunk==="VP8 "&&b[23]===157&&b[24]===1&&b[25]===42)return [view.getUint16(26,true)&16383,view.getUint16(28,true)&16383];
  }
  return null;
}
async function archiveGet(url,accept,signal,fetcher){
  // This service is explicitly intended for automated retrieval; unlike
  // publisher pages, only official archive objects are requested.
  if(url.origin!==PMC_ARCHIVE)throw Error("Archive host");
  const response=await fetchPublic(url,accept,signal,fetcher);
  if(!response.ok){await response.body?.cancel();throw Error("Archive unavailable");}
  return response;
}
async function archiveMetadata(prefix,signal,fetcher){
  const url=new URL("/"+prefix+"/"+prefix+".json",PMC_ARCHIVE);
  return JSON.parse(await readBounded(await archiveGet(url,"application/json",signal,fetcher),FIGURE_META_MAX));
}
async function downloadFigure(record,signal,fetcher){
  try{
    const response=await archiveGet(record.url,record.mime,signal,fetcher);
    const declared=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
    if(![record.mime,"application/octet-stream","binary/octet-stream"].includes(declared)){await response.body?.cancel();return null;}
    const bytes=await readBoundedBytes(response,FIGURE_IMAGE_MAX);
    const dims=rasterDimensions(bytes,record.mime);
    if(!dims||dims.some(n=>n<=0||n>12000)||dims[0]*dims[1]>40000000)return null;
    return {label:record.label,caption:record.caption,mime:record.mime,bytes};
  }catch{return null;}
}
export async function collectResearchFigures(id,fetcher=fetch,signal=AbortSignal.timeout(18000)){
  if(!pmcID(id))return {reason:"invalid"};
  const list=new URL("/",PMC_ARCHIVE);list.search=new URLSearchParams({"list-type":"2",prefix:id+".",delimiter:"/","max-keys":"10"}).toString();
  const versions=versionPrefixes(await readBounded(await archiveGet(list,"application/xml",signal,fetcher),FIGURE_META_MAX),id);
  if(!versions.length)return {reason:"unavailable"};
  const versionsMeta=await Promise.all(versions.map(async prefix=>({prefix,meta:await archiveMetadata(prefix,signal,fetcher)})));
  const published=versionsMeta.filter(({prefix,meta})=>meta?.pmcid===id&&String(meta.version)===prefix.split(".")[1]&&meta.is_manuscript===false);
  // Prefer an unambiguous published version; never guess among competing copies.
  if(published.length!==1)return {reason:"unavailable"};
  const {prefix,meta}=published[0],license=safeLicense(meta.license_code);
  if(!license||meta.is_pmc_openaccess!==true||meta.is_retracted!==false)return {reason:"license"};
  if(!Array.isArray(meta.media_urls)||!meta.media_urls.length)return {reason:"unavailable"};
  const xml=await readBounded(await archiveGet(new URL("/"+prefix+"/"+prefix+".xml",PMC_ARCHIVE),"application/xml,text/xml",signal,fetcher),FIGURE_XML_MAX);
  const {found,records}=archiveFigureRecords(xml,meta.media_urls,prefix);
  if(!records.length)return {reason:found?"unavailable":"none"};
  const images=[];let totalBytes=0;
  // At most three simultaneous image requests and a bounded number of objects.
  for(let i=0;i<records.length&&totalBytes<FIGURE_BYTES_MAX;i+=3){
    const results=await Promise.all(records.slice(i,i+3).map(f=>downloadFigure(f,signal,fetcher)));
    for(const im of results){
      if(!im||totalBytes+im.bytes.length>FIGURE_BYTES_MAX)continue;
      images.push(im);totalBytes+=im.bytes.length;
    }
  }
  if(!images.length)return {reason:"unavailable"};
  return {pmcid:id,version:Number(meta.version),found,...figureAttribution(xml,meta,license),images};
}
function figurePacket(result,origin){
  const {images,...info}=result;
  const manifest=new TextEncoder().encode(JSON.stringify({...info,figures:images.map(({bytes,...f})=>({...f,length:bytes.length}))}));
  const header=new Uint8Array(4);new DataView(header.buffer).setUint32(0,manifest.length);
  // Binary pack: small JSON manifest followed by original raster bytes.
  // Avoid CPU-expensive base64 and keep memory bounded on Workers Free.
  return new Response(new Blob([header,manifest,...images.map(f=>f.bytes)]),{headers:{
    "Content-Type":FIGURE_TYPE,"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff","Access-Control-Allow-Origin":origin,"Vary":"Origin"}});
}
async function handleFigures(request,fetcher,origin){
  let id;
  try{const body=JSON.parse(await readBounded(request,120));id=body.pmcid;}catch{return respond({ok:false,reason:"invalid"},400,origin);}
  if(!pmcID(id))return respond({ok:false,reason:"invalid"},400,origin);
  try{
    const result=await collectResearchFigures(id,fetcher);
    return result.images?figurePacket(result,origin):respond({ok:false,reason:result.reason},200,origin);
  }catch{return respond({ok:false,reason:"unavailable"},200,origin);}
}

export async function handle(request,fetcher=fetch,extract=extractExcerpt,policyCache=null){
  const url=new URL(request.url),origin=request.headers.get("Origin");
  if(request.method==="GET"&&url.pathname==="/")return respond({service:"RIP preview",version:5},200,origin);
  if(!["/preview","/figures"].includes(url.pathname)||origin!==ORIGIN)return fail(origin,403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{
    "Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"86400",
    "Cache-Control":"no-store","Vary":"Origin"}});
  if(request.method!=="POST"||!request.headers.get("Content-Type")?.startsWith("application/json"))return fail(origin,405);
  if(url.pathname==="/figures")return handleFigures(request,fetcher,origin);
  let target;
  try{const body=JSON.parse(await readBounded(request,2200));target=articleURL(body.url);}catch{return fail(origin,400);}
  if(!target)return fail(origin,400);
  const signal=AbortSignal.timeout(9500);
  try{
    const domain=domainFor(target);
    let article;
    for(let hop=0;hop<3;hop++){
      if(!await checkRobots(target,signal,fetcher,policyCache))return fail(origin);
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
    const excerpt=await extract(html,directive,target.href);
    if(!excerpt)return fail(origin);
    return respond({ok:true,...excerpt},200,origin);
  }catch{return fail(origin);}
}
export default {fetch(request){return handle(request,fetch,extractExcerpt,robotsPolicies);}};

