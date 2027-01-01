"use strict";
const TOPICS = ["Science","Neuroscience","AI","Technology","DIY","Privacy","World","US","St. Louis"];
const UTILITY_TABS=["Research","My keywords","Saved"];
const ALL_TABS=["Latest","Research","My keywords",...TOPICS,"Saved"];
const DISPLAY = {"US":"U.S."};
const KEY = "newsreader.preferences.v1";
// Public preview endpoint. Click-only unless viewport preloading is enabled.
const DEFAULT_PREVIEW_WORKER = "https://untracked-preview.lex-kravitz.workers.dev/preview";
const STARTER_RESEARCH = [
  {name:"Dopamine",keywords:"dopamine, dopaminergic, D1R, D2R, mesolimbic"},
  {name:"Basal ganglia",keywords:"basal ganglia, striatum, striatal, nucleus accumbens, ventral pallidum, globus pallidus, substantia nigra, nigrostriatal"},
  {name:"Feeding & obesity",keywords:"feeding, obesity, obese, food intake, food reward, appetite, high-fat diet, overeating, adiposity, satiety, hunger"},
  {name:"Mouse studies",keywords:"mouse, mice, murine"}
];
const LEGACY_WEIGHTS={Science:4,Neuroscience:4,AI:4,Technology:4,DIY:3,Privacy:2,World:2,US:2,"St. Louis":3};
const DEFAULT = {onboarded:false,customTopics:[],customFeeds:[],previewEnabled:true,previewPreload:false,previewWorker:DEFAULT_PREVIEW_WORKER,researchInterests:[],topicOrder:["World","US","Science","Technology","AI","Neuroscience","DIY","Privacy","St. Louis"],tabOrder:ALL_TABS,hiddenTabs:["Research"],weights:{Science:4,Neuroscience:0,AI:0,Technology:4,DIY:0,Privacy:0,World:2,US:2,"St. Louis":0},keywords:"",ignored:"",disabled:[],hidden:[],saved:{},theme:"dark",themeVersion:2};
const $ = id => document.getElementById(id);
const el = (tag, cls, txt) => {
  const n=document.createElement(tag); if(cls) n.className=cls; if(txt!==undefined) n.textContent=txt; return n;
};
const cloneDefault = () => JSON.parse(JSON.stringify(DEFAULT));
function readPrefs(){
  try{return normalizePreferences(JSON.parse(localStorage.getItem(KEY)));}catch{return cloneDefault();}
}
function normalizePreferences(p){
    if(!p||typeof p!=="object"||Array.isArray(p))return cloneDefault();
    const result=cloneDefault();
    // Existing installations do not see first-run onboarding or lose their
    // old research choices. Only a truly new installation receives defaults.
    result.onboarded=typeof p.onboarded==="boolean"?p.onboarded:true;
    if(!("onboarded" in p))result.weights={...LEGACY_WEIGHTS};
    result.customTopics=normalizeCustomTopics(p.customTopics);
    result.customFeeds=normalizeCustomFeeds(p.customFeeds);
    for(const t of TOPICS) if(Number.isFinite(p.weights?.[t])) result.weights[t]=Math.max(0,Math.min(5,Math.round(p.weights[t])));
    result.topicOrder=normalizeTopicOrder(p.topicOrder);
    result.tabOrder=normalizeTabOrder(p.tabOrder,result.topicOrder,result);
    result.hiddenTabs=normalizeHiddenTabs(p.hiddenTabs);
    if(typeof p.previewEnabled==="boolean")result.previewEnabled=p.previewEnabled;
    if(typeof p.previewPreload==="boolean")result.previewPreload=p.previewPreload;
    if(typeof p.previewWorker==="string")result.previewWorker=normalizePreviewWorker(p.previewWorker)||DEFAULT_PREVIEW_WORKER;
    for(const k of ["keywords","ignored"]) if(typeof p[k]==="string") result[k]=p[k].slice(0,1000);
    if(Array.isArray(p.disabled))result.disabled=p.disabled.filter(x=>typeof x==="string");
    // Keep dismissed IDs for the lifetime of this device's storage, not just
    // the last 1,500. They never leave the browser.
    if(Array.isArray(p.hidden))result.hidden=[...new Set(p.hidden.filter(x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(x)))];
    if(p.saved&&typeof p.saved==="object"&&!Array.isArray(p.saved)) {
      for(const item of Object.values(p.saved).slice(-500)) {const a=normalizeArticle(item); if(a) result.saved[a.id]=a;}
    }
    if(Array.isArray(p.researchInterests))result.researchInterests=normalizeInterests(p.researchInterests);else if(!("onboarded" in p))result.researchInterests=JSON.parse(JSON.stringify(STARTER_RESEARCH));
    if(["light","dark"].includes(p.theme) || (p.theme==="system" && p.themeVersion===2)) result.theme=p.theme;
    return result;
}
function normalizeTopicOrder(order){
  const requested=Array.isArray(order)?order.filter(t=>TOPICS.includes(t)):[];
  return [...new Set([...requested,...TOPICS])];
}
function visibleNewsTopics(settings=pref){
  return normalizeTopicOrder(settings.topicOrder).filter(t=>settings.weights[t]>0);
}
function normalizeHiddenTabs(values){
  return Array.isArray(values)?[...new Set(values.filter(t=>UTILITY_TABS.includes(t)))]:[];
}
function customTabs(settings){return [...(settings.customTopics||[]),...(settings.customFeeds||[])];}
function allTabs(settings){return [...ALL_TABS,...customTabs(settings).map(t=>t.id)];}
function tabLabel(id,settings=pref){return customTabs(settings).find(t=>t.id===id)?.name||DISPLAY[id]||id;}
function normalizeTabOrder(order,topicOrder,settings={}){
  const known=allTabs(settings),requested=Array.isArray(order)?order.filter(t=>known.includes(t)):[];
  const tabs=[...new Set([...requested,...known])],topics=normalizeTopicOrder(topicOrder);
  let i=0;return tabs.map(t=>TOPICS.includes(t)?topics[i++]:t);
}
function navigationPages(settings=pref){
  const topics=new Set(visibleNewsTopics(settings)),hidden=new Set(normalizeHiddenTabs(settings.hiddenTabs)),custom=new Map(customTabs(settings).map(t=>[t.id,t]));
  return normalizeTabOrder(settings.tabOrder,settings.topicOrder,settings).filter(t=>custom.has(t)?custom.get(t).enabled!==false:TOPICS.includes(t)?topics.has(t):!hidden.has(t)&&(t!=="My keywords"||terms(settings.keywords).length));
}
function reorderVisibleTabs(settings,order){
  const visible=navigationPages(settings);
  if(order.length!==visible.length||new Set(order).size!==visible.length||!order.every(t=>visible.includes(t)))return false;
  const set=new Set(visible);let i=0;
  settings.tabOrder=normalizeTabOrder(settings.tabOrder,settings.topicOrder,settings).map(t=>set.has(t)?order[i++]:t);
  settings.topicOrder=settings.tabOrder.filter(t=>TOPICS.includes(t));
  return true;
}
function hideNavigationTab(settings,name){
  const custom=customTabs(settings).find(t=>t.id===name);
  if(custom&&custom.enabled!==false){custom.enabled=false;return ()=>{custom.enabled=true;};}
  if(TOPICS.includes(name)&&settings.weights[name]>0){
    const weight=settings.weights[name];settings.weights[name]=0;
    return ()=>{settings.weights[name]=weight;};
  }
  if(UTILITY_TABS.includes(name)&&!settings.hiddenTabs.includes(name)){
    settings.hiddenTabs.push(name);
    return ()=>{settings.hiddenTabs=settings.hiddenTabs.filter(t=>t!==name);};
  }
  return null;
}
function moveTopic(order,topic,index){
  const next=[...order],from=next.indexOf(topic);
  if(from<0)return next;
  const to=Math.max(0,Math.min(next.length-1,index));
  next.splice(from,1);next.splice(to,0,topic);return next;
}
function normalizeInterests(items){
  const seen=new Set(),out=[];
  for(const item of (Array.isArray(items)?items:[])){
    if(!item||typeof item.name!=="string"||typeof item.keywords!=="string")continue;
    const name=item.name.trim().slice(0,50),keywords=item.keywords.trim().slice(0,400);
    if(!name||!terms(keywords).length||seen.has(name.toLowerCase()))continue;
    seen.add(name.toLowerCase());out.push({name,keywords});
  }
  return out;
}
function newLocalID(prefix){return prefix+Date.now().toString(36)+Math.random().toString(36).slice(2,11);}
function normalizeCustomTopics(items){
  if(!Array.isArray(items))return [];
  const out=[],seen=new Set();
  for(const t of items){
    if(!t||typeof t.id!=="string"||!/^localtopic-[a-z0-9]{1,36}$/.test(t.id)||seen.has(t.id)||typeof t.name!=="string"||typeof t.keywords!=="string")continue;
    const name=t.name.trim().slice(0,50),keywords=t.keywords.trim().slice(0,400);
    if(!name||!terms(keywords).length)continue;
    seen.add(t.id);out.push({id:t.id,name,keywords,enabled:t.enabled!==false});
  }
  return out;
}
function publicFeedURL(raw){
  try{
    const u=new URL(raw.trim());
    if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")||/^\d[\d.]*$/.test(u.hostname)||u.hostname.includes(":")||/\.(?:local|localhost|internal|test|invalid)$/i.test(u.hostname)||u.href.length>2000)return "";
    if([...u.searchParams.keys()].some(k=>/^(?:token|access_token|api_key|apikey|secret|password|auth)$/i.test(k)))return "";
    u.hash="";return u.href;
  }catch{return "";}
}
function normalizeCustomFeeds(items){
  if(!Array.isArray(items))return [];
  const out=[],seen=new Set(),urls=new Set();
  for(const f of items.slice(0,10)){
    if(!f||typeof f.id!=="string"||!/^localfeed-[a-z0-9]{1,36}$/.test(f.id)||seen.has(f.id)||typeof f.url!=="string")continue;
    const url=publicFeedURL(f.url);if(!url||urls.has(url))continue;
    const name=(typeof f.name==="string"?f.name.trim().slice(0,50):"")||new URL(url).hostname;
    seen.add(f.id);urls.add(url);out.push({id:f.id,name,url,enabled:f.enabled!==false});
  }
  return out;
}
function cleanLink(raw){
  try {
    const u=new URL(raw);
    if(u.protocol!=="https:" || u.username || u.password) return null;
    u.hash="";
    for(const k of [...u.searchParams.keys()]) if(/^(utm_|pk_|mtm_)/i.test(k)||["fbclid","gclid","dclid","mc_cid","mc_eid","ref","referrer","cmp","cmpid","ocid","igshid"].includes(k.toLowerCase())) u.searchParams.delete(k);
    return u.href;
  } catch {return null;}
}
function isResearchPaper(a){return !!a&&(a.feedId==="research"||/^paper-(?:pmc|pmid)\d+$/.test(a.id||""));}
function paperIsOpenAccess(a){
  // Older saved papers and cached indexes were exclusively open-access PMC copies.
  return isResearchPaper(a)&&a.openAccess!==false&&/^paper-pmc\d+$/.test(a.id||"");
}
function paperAccessBadge(a){return el("span",paperIsOpenAccess(a)?"topic":"topic abstract-only",paperIsOpenAccess(a)?"Open access":"Not open access");}
function normalizeArticle(a){
  if(!a || typeof a.id!=="string" || !/^[A-Za-z0-9_-]{1,80}$/.test(a.id) || typeof a.title!=="string" || typeof a.source!=="string") return null;
  const url=cleanLink(a.url); if(!url || !Number.isFinite(Date.parse(a.publishedAt))) return null;
  if(isResearchPaper(a)){
    const p=normalizePaper({...a,journal:a.source,pmcid:a.pmcid||(/^paper-pmc\d+$/.test(a.id)?a.id.slice(6).toUpperCase():"")});
    return p?asBookmark(p):null;
  }
  return {id:a.id,title:a.title.slice(0,240),source:a.source.slice(0,100),summary:typeof a.summary==="string"?a.summary.slice(0,300):"",url,publishedAt:a.publishedAt,topics:Array.isArray(a.topics)?a.topics.filter(t=>TOPICS.includes(t)):[],searchTags:Array.isArray(a.searchTags)?a.searchTags.filter(t=>typeof t==="string").slice(0,40).map(t=>t.slice(0,120)):[],excerptOnly:a.excerptOnly===true,feedId:typeof a.feedId==="string"?a.feedId:"",localFeed:typeof a.feedId==="string"&&a.feedId.startsWith("localfeed-")};
}
const RESEARCH_THEMES=["All papers","Intersection","Dopamine","Basal ganglia","Feeding & obesity","Mouse studies"];
let pref=readPrefs(), page="Latest", query="", limit=24, resettingLocalData=false;
let data={articles:[],sources:[],feeds:{},generatedAt:null}, loading=true, error="", toastTimer;
let research={papers:[],generatedAt:null}, researchLoading=false, researchLoaded=false, researchFromCache=false, researchError="", researchTheme=pref.researchInterests.length?"My interests":"All papers",researchSort="relevance";
function writePrefs(){
  if(resettingLocalData)return false;
  try {localStorage.setItem(KEY,JSON.stringify(pref));return true;}
  catch {toast("Storage is unavailable. Changes will last only until this tab closes.");return false;}
}
function toast(text, action=null){
  clearTimeout(toastTimer);const t=$("toast");t.replaceChildren(el("span","",text));
  if(action){const b=el("button","",action.label);b.addEventListener("click",()=>{action.run();t.hidden=true;});t.append(b);}
  t.hidden=false;toastTimer=setTimeout(()=>{t.hidden=true;},5000);
}
function effectiveTheme(){
  if(pref.theme!=="system")return pref.theme;
  return typeof window!=="undefined"&&window.matchMedia?.("(prefers-color-scheme: light)")?.matches?"light":"dark";
}
function syncThemeToggle(){
  const button=$("toggleTheme");if(!button)return;
  const next=effectiveTheme()==="dark"?"light":"dark",label="Switch to "+next+" mode";
  button.querySelector("span").textContent=next==="light"?"☀︎":"☾";
  button.title=label;button.setAttribute("aria-label",label);
}
function applyTheme(){document.documentElement.dataset.theme=pref.theme;syncThemeToggle();}
function toggleTheme(){
  // Apply and save immediately without submitting unrelated Settings edits.
  pref.theme=effectiveTheme()==="dark"?"light":"dark";
  applyTheme();writePrefs();
}
function terms(text){return [...new Set(text.split(",").map(t=>t.trim().toLowerCase()).filter(Boolean))].slice(0,60);}
const articleHayCache=new WeakMap(),dateCache=new WeakMap();
function hay(a){
  let text=articleHayCache.get(a);
  if(text===undefined){text=(a.title+" "+a.summary+" "+a.topics.join(" ")+" "+(a.searchTags||[]).join(" ")+" "+a.source).toLowerCase();articleHayCache.set(a,text);}
  return text;
}
function publicationTime(a){
  const cached=dateCache.get(a);
  if(cached?.date===a.publishedAt)return cached.time;
  const time=Date.parse(a.publishedAt);dateCache.set(a,{date:a.publishedAt,time});return time;
}
const shortDateFormat=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric"});
const paperDateFormat=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const todayFormat=new Intl.DateTimeFormat(undefined,{weekday:"long",month:"long",day:"numeric"});
function relativeDate(s){
  if(!s) return "not yet updated";
  const hours=Math.max(0,(Date.now()-Date.parse(s))/3600000);
  if(!Number.isFinite(hours)) return "unknown";
  if(hours<1) return "just now"; if(hours<24) return Math.floor(hours)+"h ago";
  if(hours<168) return Math.floor(hours/24)+"d ago";
  return shortDateFormat.format(new Date(s));
}
// Word/phrase matching avoids short hobby tags such as "AI" and "car"
// accidentally matching "said" and "care". Keep common plurals and hyphens.
const customHayCache=new WeakMap(),customTermCache=new Map();
function topicWords(text){return text.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu," ").trim();}
function customTermVariants(term){
  if(customTermCache.has(term))return customTermCache.get(term);
  const words=topicWords(term).split(" "),last=words.pop(),variants=new Set([last]);
  if(last.length>=3&&/^[a-z]+$/.test(last)&&!/^(?:news|series|species|physics|politics|economics|ethics|mathematics)$/.test(last)){
    if(/[^aeiou]ies$/.test(last))variants.add(last.slice(0,-3)+"y");
    else if(/(?:ches|shes|sses|xes|zes)$/.test(last))variants.add(last.slice(0,-2));
    else if(last.endsWith("s")&&!/(?:ss|us|is)$/.test(last))variants.add(last.slice(0,-1));
    else if(/[^aeiou]y$/.test(last))variants.add(last.slice(0,-1)+"ies");
    else if(/(?:s|x|z|ch|sh)$/.test(last))variants.add(last+"es");
    else variants.add(last+"s");
  }
  // Punctuation-only input is not a topic. The padded phrase is matched
  // against the single normalized title, summary and public category index.
  const result=last?[...variants].map(v=>" "+[...words,v].join(" ")+" "):[];
  if(customTermCache.size>1000)customTermCache.clear();
  customTermCache.set(term,result);return result;
}
function customTopicHits(a,list){
  let text=customHayCache.get(a);
  if(text===undefined){text=" "+topicWords(hay(a))+" ";customHayCache.set(a,text);}
  return list.some(t=>customTermVariants(t).some(v=>text.includes(v)));
}
function hits(a,list){if(!list.length)return [];const h=hay(a);return list.filter(t=>h.includes(t));}
const STOP = new Set("the a an to of in is for on and or as by with from at new after are be has have it that this says says will about why how what who over into more its".split(" "));
function titleTokens(s){return new Set(s.toLowerCase().replace(/[^a-z0-9]+/g," ").split(" ").filter(t=>t.length>2&&!STOP.has(t)));}
function similar(a,b){
  if(a.source===b.source || Math.abs(publicationTime(a)-publicationTime(b))>172800000) return false;
  const ta=titleTokens(a.title),tb=titleTokens(b.title);
  const common=[...ta].filter(x=>tb.has(x)).length;
  const union=ta.size+tb.size-common;
  return common>=4 && union>0 && common/union>=.64;
}
function clusters(articles){
  // Only primary articles with >=4 shared title words can be a match.
  // Index those words once instead of rescanning and retokenizing every group.
  const groups=[],tokenCounts=[],index=new Map();
  for(const a of articles){
    const tokens=titleTokens(a.title),counts=new Map(),time=publicationTime(a);
    for(const token of tokens)for(const i of index.get(token)||[])counts.set(i,(counts.get(i)||0)+1);
    let best=groups.length;
    for(const [i,common] of counts){
      if(i>=best||common<4)continue;
      const primary=groups[i].primary,union=tokens.size+tokenCounts[i]-common;
      if(primary.source!==a.source&&Math.abs(publicationTime(primary)-time)<=172800000&&union>0&&common/union>=.64)best=i;
    }
    if(best<groups.length)groups[best].other.push(a);
    else{
      const i=groups.length;groups.push({primary:a,other:[]});tokenCounts.push(tokens.size);
      for(const token of tokens){if(!index.has(token))index.set(token,[]);index.get(token).push(i);}
    }
  }
  return groups;
}
// Cache filtered lists for the current snapshot, one per section. Saved is
// deliberately uncached because bookmarks can change independently.
// Personal feeds never go through the preview Worker or shared collector.
const LOCAL_FEEDS_KEY="newsreader.local-feeds.v1",LOCAL_FEED_LIMIT=60,LOCAL_FEED_BYTES=1000000;
const localFeedCache=new Map(),localFeedStatus=new Map(),localFeedInflight=new Set();
let localFeedRevision=0,mergedNewsCache=null;
function localFeedAllowed(a){
  return !/(?:subscriber[- ]only|subscription required|members[- ]only|premium (?:article|content)|\bpaywall\b)/i.test(a.title+" "+a.summary);
}
function readLocalFeedCache(){
  try{
    const raw=JSON.parse(localStorage.getItem(LOCAL_FEEDS_KEY)||"{}");
    for(const f of pref.customFeeds){
      const cached=raw[f.id];
      if(cached?.url!==f.url||!Array.isArray(cached.articles))continue;
      const articles=cached.articles.slice(0,LOCAL_FEED_LIMIT).map(normalizeArticle).filter(a=>a&&a.feedId===f.id&&localFeedAllowed(a));
      localFeedCache.set(f.id,{url:f.url,articles,updatedAt:Number(cached.updatedAt)||0});
    }
    localFeedRevision++;
  }catch{}
}
function saveLocalFeedCache(){
  if(resettingLocalData)return;
  try{localStorage.setItem(LOCAL_FEEDS_KEY,JSON.stringify(Object.fromEntries(localFeedCache)));}catch{}
}
function pruneLocalFeedCache(){
  for(const [id,cached] of localFeedCache){
    if(!pref.customFeeds.some(f=>f.id===id&&f.url===cached.url))localFeedCache.delete(id);
  }
  localFeedRevision++;saveLocalFeedCache();
}
function newsArticles(){
  const key=JSON.stringify(pref.customFeeds||[]);
  if(mergedNewsCache?.base===data.articles&&mergedNewsCache.revision===localFeedRevision&&mergedNewsCache.key===key)return mergedNewsCache.articles;
  const local=(pref.customFeeds||[]).filter(f=>f.enabled&&localFeedCache.get(f.id)?.url===f.url).flatMap(f=>localFeedCache.get(f.id).articles.map(a=>a.source===f.name?a:{...a,source:f.name}));
  const articles=local.length?[...data.articles,...local]:data.articles;
  mergedNewsCache={base:data.articles,revision:localFeedRevision,key,articles};return articles;
}
function plainFeedText(value,max){
  return String(value||"").replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi," ").replace(/<[^>]*>/g," ").replace(/&(?:nbsp|amp|quot|apos|lt|gt);/gi,e=>({"&nbsp;":" ","&amp;":"&","&quot;":'"',"&apos;":"'","&lt;":"<","&gt;":">"}[e.toLowerCase()]||" ")).replace(/\s+/g," ").trim().slice(0,max);
}
function localArticleID(feedID,url){
  let a=2166136261,b=5381;
  for(const c of feedID+"|"+url){const n=c.charCodeAt(0);a=Math.imul(a^n,16777619);b=Math.imul(b,33)^n;}
  return "rss-"+(a>>>0).toString(36)+"-"+(b>>>0).toString(36);
}
function parseCustomFeed(xml,feed){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("Unsupported XML");
  const doc=new DOMParser().parseFromString(xml,"application/xml"),root=doc.documentElement;
  if(!root||doc.getElementsByTagName("parsererror").length||!["rss","feed","rdf"].includes(root.localName.toLowerCase()))throw Error("Not an RSS or Atom feed");
  const atom=root.localName.toLowerCase()==="feed",entries=doc.getElementsByTagNameNS("*",atom?"entry":"item");
  const articles=[],seen=new Set();
  const child=(node,...names)=>Array.from(node.children||[]).find(n=>names.includes(n.localName.toLowerCase()));
  for(const item of Array.from(entries).slice(0,250)){
    if(articles.length>=LOCAL_FEED_LIMIT)break;
    const title=plainFeedText(child(item,"title")?.textContent,240);
    const linkNode=atom?Array.from(item.children||[]).find(n=>n.localName==="link"&&(!n.getAttribute("rel")||n.getAttribute("rel")==="alternate")):child(item,"link");
    const raw=atom?linkNode?.getAttribute("href"):linkNode?.textContent;
    let url;try{url=cleanLink(new URL(raw||"",feed.url).href);}catch{continue;}
    if(!raw||!url||!title||seen.has(url))continue;
    const date=Date.parse(child(item,"pubdate","published","updated","date")?.textContent||"");
    if(!Number.isFinite(date))continue;
    const summary=plainFeedText(child(item,"description","summary","content","encoded")?.textContent,300);
    const article={id:localArticleID(feed.id,url),title,summary,source:feed.name,url,publishedAt:new Date(date).toISOString(),topics:[],feedId:feed.id,localFeed:true};
    if(!localFeedAllowed(article))continue;
    articles.push(article);seen.add(url);
  }
  return articles.sort((a,b)=>publicationTime(b)-publicationTime(a));
}
async function readCustomXML(response){
  if(!response.ok||Number(response.headers.get("Content-Length"))>LOCAL_FEED_BYTES)throw Error("Feed unavailable or too large");
  if(!response.body?.getReader){const text=await response.text();if(text.length>LOCAL_FEED_BYTES)throw Error("Feed too large");return text;}
  const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0,out="";
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>LOCAL_FEED_BYTES)throw Error("Feed too large");out+=decoder.decode(value,{stream:true});}return out+decoder.decode();}
  finally{try{await reader.cancel();}catch{}}
}
async function refreshLocalFeed(feed,force=false){
  if(!feed.enabled||localFeedInflight.has(feed.id))return;
  const stored=localFeedCache.get(feed.id);
  if(!force&&stored?.url===feed.url&&Date.now()-stored.updatedAt<15*60*1000)return;
  localFeedInflight.add(feed.id);localFeedStatus.set(feed.id,"Loading…");
  if(page===feed.id)render();
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    // Direct HTTPS browser fetch, no cookies or referrer. Sites must explicitly
    // allow CORS; no server-side proxy, redirects, or bypasses.
    const r=await fetch(feed.url,{mode:"cors",credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",cache:"no-cache",signal:controller.signal});
    const articles=parseCustomFeed(await readCustomXML(r),feed);
    if(!pref.customFeeds.some(f=>f.id===feed.id&&f.url===feed.url&&f.enabled))return;
    localFeedCache.set(feed.id,{url:feed.url,articles,updatedAt:Date.now()});
    localFeedRevision++;saveLocalFeedCache();localFeedStatus.set(feed.id,articles.length+" stories");
  }catch{localFeedStatus.set(feed.id,"Unavailable — feed may block browser access");}
  finally{clearTimeout(timer);localFeedInflight.delete(feed.id);render();}
}
async function loadCustomFeeds(force=false,only=null){
  const fs=(pref.customFeeds||[]).filter(f=>f.enabled&&(!only||f.id===only));
  // Keep browser-network concurrency small.
  for(let i=0;i<fs.length;i+=2)await Promise.all(fs.slice(i,i+2).map(f=>refreshLocalFeed(f,force)));
}
let filteredSource=null;
const filteredLists=new Map(),groupCache=new WeakMap();
function groupedNews(list){
  let result=groupCache.get(list);
  if(!result){result=clusters(list);groupCache.set(list,result);}
  return result;
}
function filtered(){
  const saved=page==="Saved",all=newsArticles(),src=saved?Object.values(pref.saved):all;
  const excluded=terms(pref.ignored),q=query.trim().toLowerCase();
  if(filteredSource!==all){filteredSource=all;filteredLists.clear();}
  const tabKey=page==="Latest"?navigationPages().slice().sort().join("|"):"";
  const key=JSON.stringify([q,pref.ignored,pref.keywords,pref.disabled,pref.hidden,tabKey,pref.customTopics]);
  const cached=filteredLists.get(page);
  if(!saved&&cached?.key===key)return cached.result;
  const dismissed=new Set(pref.hidden);
  let list=src.filter(a=>!dismissed.has(a.id)&&(page==="Saved"||(!pref.disabled.includes(a.source)&&!hits(a,excluded).length)));
  if(page==="Latest"){
    const tabs=new Set(navigationPages()),keywords=tabs.has("My keywords")?terms(pref.keywords):[];
    const custom=(pref.customTopics||[]).filter(t=>tabs.has(t.id)).map(t=>terms(t.keywords));
    list=list.filter(a=>a.topics.some(t=>TOPICS.includes(t)&&tabs.has(t))||tabs.has(a.feedId)||(keywords.length&&hits(a,keywords).length)||custom.some(words=>customTopicHits(a,words)));
  }else if(page==="My keywords")list=list.filter(a=>hits(a,terms(pref.keywords)).length);
  else if(TOPICS.includes(page)) list=list.filter(a=>a.topics.includes(page));
  else if(page.startsWith("localtopic-")){const topic=pref.customTopics.find(t=>t.id===page);list=topic?list.filter(a=>customTopicHits(a,terms(topic.keywords))):[];}
  else if(page.startsWith("localfeed-"))list=list.filter(a=>a.feedId===page);
  if(q)list=list.filter(a=>hay(a).includes(q));
  const result=[...list].sort((a,b)=>publicationTime(b)-publicationTime(a));
  if(!saved)filteredLists.set(page,{key,result});
  return result;
}
function link(a,label,cls){
  const anchor=el("a",cls,label);anchor.href=a.url;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.referrerPolicy="no-referrer";return anchor;
}
function normalizePreviewWorker(raw){
  try{
    const u=new URL(raw.trim());
    if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||
      !/^untracked-preview\.[a-z0-9-]+\.workers\.dev$/.test(u.hostname)||
      !["/","/preview","/preview/"].includes(u.pathname))return "";
    return u.origin+"/preview";
  }catch{return "";}
}
const previewArticles=new WeakMap();
function previewLink(a,label,cls){
  const anchor=link(a,label,cls);previewArticles.set(anchor,a);
  anchor.addEventListener("click",event=>{
    // Modified clicks remain normal direct publisher links.
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();openPreview(a);
  });
  return anchor;
}
let previewRequest=null;
function stopPreview(){if(previewRequest){previewRequest.controller.abort();previewRequest=null;}stopFigurePreview();}
// All dialogs share anonymous, same-document history entries. A nested
// dialog (installation help over Settings) consumes only its own entry.
const MODAL_HISTORY_KEY="untrackedNewsModalDepth";
const modalStack=[];
let modalHistoryLeaving=0,modalHistoryTimer=null,modalHistoryFallback=null,queuedModal=null,modalHistoryWired=false;
function modalHistoryDepth(){
  try{
    const depth=history.state?.[MODAL_HISTORY_KEY];
    return Number.isInteger(depth)&&depth>0&&depth<=8?depth:history.state?.untrackedNewsTextReader===true?1:0;
  }catch{return 0;}
}
function deferModalOpen(next){
  if(!modalHistoryLeaving)return false;
  queuedModal=next;return true;
}
function showAppDialog(dialog){
  if(dialog.open)return;
  if(deferModalOpen(()=>showAppDialog(dialog)))return;
  dialog.showModal();
  const entry={dialog,depth:0},parent=modalStack.at(-1),current=modalHistoryDepth();
  try{
    // Reuse an anonymous entry restored via Forward/reload. No title, URL
    // or article identifier is stored in history.
    const depth=parent?current+1:current||1;
    if(parent||!current)history.pushState({[MODAL_HISTORY_KEY]:depth},"");
    if(modalHistoryDepth()===depth)entry.depth=depth;
  }catch{/* Still allow native close if the History API is unavailable. */}
  modalStack.push(entry);
}
function finishModalTraversal(){
  clearTimeout(modalHistoryTimer);clearTimeout(modalHistoryFallback);
  modalHistoryTimer=null;modalHistoryFallback=null;modalHistoryLeaving=0;
  const next=queuedModal;queuedModal=null;
  if(next)next();
}
function leaveModalHistory(depth){
  if(!depth||modalHistoryDepth()!==depth)return;
  modalHistoryLeaving=depth;
  // Native Back can deliver either cancel or popstate. If it delivers both,
  // defer traversal until we know whether the browser already moved.
  modalHistoryTimer=setTimeout(()=>{
    modalHistoryTimer=null;
    if(!modalHistoryLeaving)return;
    if(modalHistoryDepth()!==depth){finishModalTraversal();return;}
    modalHistoryFallback=setTimeout(finishModalTraversal,1500);
    try{history.back();}catch{finishModalTraversal();}
  },0);
}
function finishDialogClose(dialog){
  if(dialog.open)return;
  const index=modalStack.findIndex(entry=>entry.dialog===dialog);
  if(index<0)return;
  const [entry]=modalStack.splice(index,1);
  if(dialog===$("previewDialog"))stopPreview();
  if(index===modalStack.length)leaveModalHistory(entry.depth);
  schedulePreviewPreload();
}
function closeAppDialog(dialog){
  if(dialog.open)dialog.close();
  finishDialogClose(dialog);
}
function wireAppDialog(dialog){
  dialog.addEventListener("cancel",event=>{
    if(event.cancelable)event.preventDefault();
    closeAppDialog(dialog);
  });
  dialog.addEventListener("close",()=>finishDialogClose(dialog));
  if(dialog===$("previewDialog"))wirePreviewDismiss(dialog,()=>closeAppDialog(dialog));
  if(modalHistoryWired)return;
  modalHistoryWired=true;
  window.addEventListener("popstate",()=>{
    const depth=modalHistoryDepth();
    // Remove already-traversed entries before closing their dialogs, so
    // the subsequent close events never perform a second history.back().
    while(modalStack.length){
      const entry=modalStack.at(-1);
      if(entry.depth&&entry.depth<=depth)break;
      modalStack.pop();
      if(entry.dialog===$("previewDialog"))stopPreview();
      if(entry.dialog.open)entry.dialog.close();
    }
    if(modalHistoryLeaving)finishModalTraversal();
    schedulePreviewPreload();
  });
}
function previewBackdropHit(dialog,event){
  if(event.target!==dialog)return false;
  const r=dialog.getBoundingClientRect();
  return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;
}
function wirePreviewDismiss(dialog,dismiss=()=>dialog.close()){
  // Native closedby="any" handles light-dismiss/platform back when supported.
  // This fallback also works when a browser implements dialog but not closedby.
  let beganOutside=false;
  dialog.addEventListener("pointerdown",e=>{beganOutside=previewBackdropHit(dialog,e);});
  dialog.addEventListener("pointercancel",()=>{beganOutside=false;});
  dialog.addEventListener("click",e=>{
    if(dialog.open&&beganOutside&&previewBackdropHit(dialog,e))dismiss();
    beganOutside=false;
  });
}
function previewParagraphs(body,paragraphs){
  body.replaceChildren(...paragraphs.map(para=>el("p","",para)));
}
function isPreviewBoilerplate(p){
  return /(?:\b(?:hide|show|toggle) caption\s*|\benlarge this image\s*)$/i.test(p)
    || /^(?:photo(?:graph)?|image|illustration|video) (?:credit|caption)s?\s*:/i.test(p)
    || /^(?:sign up|subscribe|register|get updates|join (?:our|the))\b.{0,400}\b(?:newsletter|inbox|email updates|daily briefing)\b/i.test(p)
    || /^(?:get|receive|have)\b.{0,100}\b(?:newsletter|headlines|stories|news)\b.{0,200}\b(?:in your inbox|by email|delivered to you)\b/i.test(p)
    || /^(?:related (?:stories|articles|coverage)|read more|more from .+|advertisement|sponsored content|share (?:this )?(?:article|story)|enlarge this image|hide caption|show caption|toggle caption)$/i.test(p);
}
// The preview service returns plain text, so use explicit footer signals rather
// than dropping every short paragraph, list item, or reference.
function stripPreviewFooter(raw,url=""){
  const body=raw.filter(x=>typeof x==="string"&&x.trim()).map(x=>x.trim());
  let guardian=false;
  try{guardian=new URL(url).hostname.replace(/^www\./,"")==="theguardian.com";}catch{}
  const related=/^(?:more on this (?:story|topic)|related (?:stories|articles|coverage|news)|recommended (?:for you|stories|articles)|most (?:viewed|read|popular)|you may also like|more from this (?:section|topic)|further reading)\s*:?$/i;
  const topicHeading=/^(?:explore more on these topics|topics|tags|filed under|article tags)\s*:?$/i;
  const category=/^(?:news|opinion|sport|sports|culture|lifestyle|world|business|comment|features|environment|technology|science)$/i;
  // Guardian cards commonly concatenate the article title and time/date.
  const dated=/(?:\s*\d{1,3}\s*(?:min(?:ute)?s?|h(?:our)?s?|d(?:ay)?s?|w(?:eek)?s?)\s*ago|\s*\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4})$/i;
  const tag=p=>p.length<=56&&p.split(/\s+/).length<=6&&/^[\p{L}\p{N}][\p{L}\p{N}\s'’&./–-]*$/u.test(p)&&!/[.!?]$/.test(p);
  const card=p=>p.length<=260&&p.split(/\s+/).length<=35;
  const key=p=>p.replace(/\s+/g," ").trim().toLowerCase();
  function pairedCards(start){
    let pairs=0;
    for(let i=start;i+1<body.length;i++){
      const a=key(body[i]),b=key(body[i+1]);
      const baseA=a.replace(dated,"").trim(),baseB=b.replace(dated,"").trim();
      if(baseA.length>=20&&baseA===baseB&&(baseA!==a||baseB!==b)){pairs++;i++;}
    }
    return pairs;
  }
  function footerShaped(start){
    const tail=body.slice(start);
    const datedTitles=new Set(tail.filter(p=>dated.test(p)).map(p=>key(p).replace(dated,"").trim()));
    return tail.every(p=>card(p)&&(dated.test(p)||datedTitles.has(key(p))||tag(p)||related.test(p)||topicHeading.test(p)||!/[.!?](?:['’”")\]]+)?$/.test(p)));
  }
  const hasArticleBefore=i=>i>0&&body.slice(0,i).join(" ").length>=100&&body.slice(0,i).some(p=>p.length>=70);
  // Only discard trailing sections. A related-story insert mid-article must
  // not cause the remainder of the article to disappear.
  let end=body.length;
  for(let i=1;i<body.length;i++){
    if(!related.test(body[i])&&!topicHeading.test(body[i]))continue;
    if(!hasArticleBefore(i))continue;
    const tail=body.slice(i+1);
    if(!footerShaped(i+1))continue;
    const dates=tail.filter(p=>dated.test(p)).length;
    const repeated=pairedCards(i+1)>0;
    const tagSection=topicHeading.test(body[i])&&tail.length>=2&&tail.every(p=>tag(p)||related.test(p)||topicHeading.test(p));
    const clearHeading=/^(?:more on this (?:story|topic)|explore more on these topics|most (?:viewed|read)|recommended for you|you may also like)\s*:?$/i.test(body[i]);
    // Headline-style fragments (not complete sentences) after a known footer.
    const linkList=tail.length>=2&&tail.every(p=>tag(p)||related.test(p)||topicHeading.test(p)||dated.test(p)||!/[.!?]$/.test(p));
    if(!tail.length||repeated||dates>=2||tagSection||(clearHeading&&linkList)){end=i;break;}
  }
  // Some services have already removed the footer heading. Require two
  // consecutive title/date duplicate patterns and a footer-shaped suffix.
  if(end===body.length){
    for(let i=1;i+3<body.length;i++){
      if(!dated.test(body[i])&&!dated.test(body[i+1]))continue;
      const a=key(body[i]).replace(dated,"").trim(),b=key(body[i+1]).replace(dated,"").trim();
      if(a.length>=20&&a===b&&hasArticleBefore(i)&&footerShaped(i)&&pairedCards(i)>=2){end=i;break;}
    }
  }
  // Strip a cluster of tags directly before a recognized footer. Without a
  // footer, only recognize Guardian-style tag clusters ending in a category.
  let firstTag=end;
  while(firstTag>0&&tag(body[firstTag-1]))firstTag--;
  const tagCount=end-firstTag;
  if(tagCount>=4&&hasArticleBefore(firstTag)&&
     ((end<body.length&&(tagCount>=5||category.test(body[end-1])))||
      (guardian&&tagCount>=5&&category.test(body[end-1])))){
    end=firstTag;
    if(end>0&&topicHeading.test(body[end-1]))end--;
  }
  return body.slice(0,end);
}
function cleanPreviewText(raw,wasTruncated=false,url=""){
  const paragraphs=[];let remaining=120000,truncated=wasTruncated;
  const seen=new Set();
  for(const item of stripPreviewFooter(raw,url)){
    if(typeof item!=="string")continue;
    const p=item.trim();
    if(!p||seen.has(p)||isPreviewBoilerplate(p))continue;
    if(paragraphs.length>=750||remaining<=0){truncated=true;break;}
    const left=remaining-(paragraphs.length?2:0);
    if(left<=0){truncated=true;break;}
    if(p.length>left){
      const cut=p.slice(0,left),i=cut.lastIndexOf(" ");
      const text=(i>0?cut.slice(0,i):cut).trim();
      if(text)paragraphs.push(text);
      truncated=true;break;
    }
    paragraphs.push(p);seen.add(p);remaining-=p.length+(paragraphs.length>1?2:0);
  }
  return {paragraphs,truncated};
}
// Preview results and in-flight requests live only in this tab's memory.
const PREVIEW_CACHE_TTL=10*60*1000,PREVIEW_CACHE_MAX=24;
const PRELOAD_DWELL=650,PRELOAD_MINUTE_MAX=8,PRELOAD_SESSION_MAX=30,PRELOAD_DAY_MAX=30;
const PRELOAD_BUDGET_KEY="newsreader.preload-budget.v1",PRELOAD_BACKOFF=15*60*1000;
let preloadDay={day:"",count:0},previewBackoffUntil=0;
// Only the UTC day and number of speculative starts are persisted; no URLs,
// identities, timestamps of individual requests, or reading history.
function takePreloadBudget(now){
  const day=new Date(now).toISOString().slice(0,10);
  let count=preloadDay.day===day?preloadDay.count:0;
  try{
    const saved=JSON.parse(localStorage.getItem(PRELOAD_BUDGET_KEY));
    if(saved?.day===day&&Number.isSafeInteger(saved.count)&&saved.count>=0)count=Math.max(count,saved.count);
  }catch{}
  if(count>=PRELOAD_DAY_MAX)return false;
  preloadDay={day,count:count+1};
  try{localStorage.setItem(PRELOAD_BUDGET_KEY,JSON.stringify(preloadDay));}catch{}
  return true;
}
const previewCache=new Map(),previewInflight=new Map(),preloadAttempts=new Map();
let preloadTimer=null,backgroundPreview=null,preloadCount=0,preloadTimes=[];
function previewKey(url,worker=pref.previewWorker){return worker+"|"+url;}
function cachedPreview(key){
  const entry=previewCache.get(key);
  if(!entry)return null;
  if(entry.expires<=Date.now()){previewCache.delete(key);return null;}
  // LRU: keep recently viewed articles in the small in-memory cache.
  previewCache.delete(key);previewCache.set(key,entry);return entry.data;
}
function rememberPreview(key,data){
  previewCache.delete(key);previewCache.set(key,{data,expires:Date.now()+PREVIEW_CACHE_TTL});
  while(previewCache.size>PREVIEW_CACHE_MAX)previewCache.delete(previewCache.keys().next().value);
}
function requestPreview(url,worker=pref.previewWorker){
  const key=previewKey(url,worker),existing=previewInflight.get(key);
  if(existing&&!existing.controller.signal.aborted)return existing;
  const controller=new AbortController(),entry={key,controller,promise:null};
  previewInflight.set(key,entry);
  entry.promise=(async()=>{
    let timedOut=false;
    const timeout=setTimeout(()=>{timedOut=true;controller.abort();},12000);
    try{
      let r;
      try{
        r=await fetch(worker,{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({url}),credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:controller.signal});
      }catch(error){
        if(timedOut||!controller.signal.aborted)previewBackoffUntil=Date.now()+PRELOAD_BACKOFF;
        throw error;
      }
      if(!r.ok){
        if(r.status===429||r.status>=500)previewBackoffUntil=Date.now()+PRELOAD_BACKOFF;
        throw Error("Preview unavailable");
      }
      const data=await r.json();
      if(controller.signal.aborted||!data.ok||!Array.isArray(data.paragraphs))throw Error("Preview unavailable");
      const cleaned=cleanPreviewText(data.paragraphs,data.truncated===true,url);
      if(!cleaned.paragraphs.length)throw Error("Preview unavailable");
      const result={...cleaned,author:typeof data.author==="string"?data.author.trim().slice(0,240):""};
      if(pref.previewEnabled&&pref.previewWorker===worker)rememberPreview(key,result);
      return result;
    }finally{
      clearTimeout(timeout);
      if(previewInflight.get(key)===entry)previewInflight.delete(key);
    }
  })();
  return entry;
}
function pausePreviewPreload(keepKey=""){
  if(preloadTimer!==null){clearTimeout(preloadTimer);preloadTimer=null;}
  if(backgroundPreview){
    const entry=backgroundPreview;backgroundPreview=null;
    // A tap on the article takes ownership of the already-running request.
    if(entry.key!==keepKey)entry.controller.abort();
  }
}
function canPreloadPreviews(){
  if(resettingLocalData||!pref.previewEnabled||!pref.previewPreload||!pref.previewWorker||document.hidden||Date.now()<previewBackoffUntil)return false;
  if($("previewDialog").open||$("settingsDialog").open||$("privacyDialog").open||$("installDialog").open||pendingTabView)return false;
  const connection=navigator.connection;
  return navigator.onLine!==false&&!connection?.saveData&&!["slow-2g","2g"].includes(connection?.effectiveType);
}
function sharedPreviewAllowed(article){
  if(!article||!article.url||article.localFeed||article.feedId?.startsWith("localfeed-"))return false;
  if(isResearchPaper(article)&&!paperIsOpenAccess(article))return false;
  // A saved item may contain an old excerpt-only flag. The latest public
  // source configuration is authoritative; no remote lookup of preferences.
  const source=data.sources.find(s=>s.id===article.feedId);
  return source?source.excerptOnly!==true:!article.excerptOnly;
}
function visiblePreviewCandidate(now=Date.now()){
  const top=Math.max(0,document.querySelector(".topbar")?.getBoundingClientRect().bottom||0);
  const bottom=window.innerHeight,right=window.innerWidth;
  for(const anchor of $("feed").querySelectorAll("a.headline")){
    const article=previewArticles.get(anchor);
    if(!sharedPreviewAllowed(article))continue;
    const r=anchor.getBoundingClientRect();
    // Headline cards are in normal vertical flow; once one is fully below
    // the viewport, the remaining cards cannot be visible.
    if(r.top>=bottom)break;
    if(r.height<=0||r.width<=0||r.right<=0||r.left>=right)continue;
    // At least half the headline must actually be visible, below the sticky bar.
    if(Math.min(r.bottom,bottom)-Math.max(r.top,top)<r.height*.5)continue;
    const key=previewKey(article.url);
    if(cachedPreview(key)||previewInflight.has(key)||now-(preloadAttempts.get(key)??-Infinity)<5*60*1000)continue;
    return article;
  }
  return null;
}
function schedulePreviewPreload(){
  if(preloadTimer!==null)clearTimeout(preloadTimer);
  preloadTimer=null;
  if(canPreloadPreviews()&&!backgroundPreview&&preloadCount<PRELOAD_SESSION_MAX)
    preloadTimer=setTimeout(preloadVisiblePreview,PRELOAD_DWELL);
}
async function preloadVisiblePreview(){
  preloadTimer=null;
  if(!canPreloadPreviews()||backgroundPreview||previewRequest||preloadCount>=PRELOAD_SESSION_MAX)return;
  const now=Date.now();preloadTimes=preloadTimes.filter(t=>now-t<60000);
  if(preloadTimes.length>=PRELOAD_MINUTE_MAX)return;
  const article=visiblePreviewCandidate(now);
  if(!article||!takePreloadBudget(now))return;
  const key=previewKey(article.url);preloadAttempts.set(key,now);preloadTimes.push(now);preloadCount++;
  const entry=requestPreview(article.url);backgroundPreview=entry;
  try{await entry.promise;}catch{/* Preload failures are silent; a tap can retry. */}
  finally{
    if(backgroundPreview===entry){backgroundPreview=null;schedulePreviewPreload();}
  }
}
function updatePreviewPreloadSettings(){
  pausePreviewPreload();
  if(!pref.previewEnabled){previewCache.clear();for(const entry of previewInflight.values())entry.controller.abort();}
}
function renderLoadedPreview(data){
  previewParagraphs($("previewBody"),data.paragraphs);
  if(data.author)$("previewAuthor").textContent=data.author;
  const status=$("previewStatus");
  status.className="preview-status preview-loaded";
  status.textContent=data.truncated?"✓ Article text loaded · Excerpt":"✓ Article text loaded · Full available text";
}
function resetPreviewCopy(){
  $("previewCopy").className="icon-btn copy-link-btn";
  $("previewCopy").setAttribute("aria-label","Copy article link");
  $("previewCopyStatus").textContent="";
}
async function copyPreviewLink(){
  const dialog=$("previewDialog"),url=$("previewFull").href;
  if(!url)return;
  let copied=false;
  try{
    if(typeof navigator!=="undefined"&&navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(url);copied=true;
    }
  }catch{}
  if(!copied){
    // Older/mobile browsers may lack the modern clipboard API.
    let field=null;
    try{
      field=el("textarea","clipboard-fallback");field.value=url;field.readOnly=true;
      dialog.append(field);field.select();field.setSelectionRange(0,url.length);
      copied=!!document.execCommand("copy");
    }catch{}finally{if(field)field.remove();}
    if(dialog.open)$("previewCopy").focus();
  }
  // Ignore a completion from a preview that has since been closed/replaced.
  if(!dialog.open||$("previewFull").href!==url)return;
  $("previewCopyStatus").textContent=copied?"Link copied":"Couldn’t copy. Press and hold the full-page link to copy it.";
  $("previewCopy").className="icon-btn copy-link-btn"+(copied?" is-copied":"");
  $("previewCopy").setAttribute("aria-label",copied?"Article link copied":"Copy article link");
}
// Research figures are click-only, are kept in the open dialog's memory,
// and are made into local Blob URLs rather than loaded from third parties.
const FIGURE_PAYLOAD_MAX=8*1024*1024+250004,FIGURE_MANIFEST_MAX=250000,FIGURE_ONE_MAX=3*1024*1024,FIGURE_COUNT_MAX=10;
const FIGURE_MIME=new Set(["image/jpeg","image/png","image/webp"]);
let figurePaper=null,figureRequest=null,figureLoaded=false,figureURLs=[];
function researchFigureID(a){
  if(!paperIsOpenAccess(a))return null;
  try{
    const u=new URL(a.url),match=u.pathname.match(/^\/articles\/(PMC[1-9]\d{0,10})\/?$/);
    if(u.origin!=="https://pmc.ncbi.nlm.nih.gov"||u.username||u.password||!match||a.pmcid&&a.pmcid!==match[1])return null;
    return match[1];
  }catch{return null;}
}
function releaseFigureURLs(){
  for(const url of figureURLs)URL.revokeObjectURL(url);
  figureURLs=[];
}
function stopFigurePreview(){
  if(figureRequest){figureRequest.controller.abort();figureRequest=null;}
  if(!figurePaper&&!figureURLs.length&&!figureLoaded)return;
  figurePaper=null;figureLoaded=false;releaseFigureURLs();
  $("previewFigureList").replaceChildren();$("previewFigureSource").replaceChildren();
  $("previewFigures").hidden=true;$("showFigures").hidden=true;
}
function prepareFigurePreview(a,useWorker){
  const id=useWorker?researchFigureID(a):null;
  figurePaper=id?{id,worker:pref.previewWorker}:null;figureLoaded=false;
  const button=$("showFigures");
  button.hidden=!figurePaper;button.disabled=false;button.textContent="Show figures";button.setAttribute("aria-expanded","false");
  $("previewFigures").hidden=true;$("previewFigureStatus").textContent="";
  $("previewFigureList").replaceChildren();$("previewFigureSource").replaceChildren();
}
async function boundedFigureBuffer(response){
  if(Number(response.headers.get("content-length"))>FIGURE_PAYLOAD_MAX||!response.body){await response.body?.cancel();throw Error("Size");}
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>FIGURE_PAYLOAD_MAX){await reader.cancel();throw Error("Size");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}
function decodeFigurePacket(bytes,id){
  if(bytes.byteLength<5||bytes.byteLength>FIGURE_PAYLOAD_MAX)throw Error("Size");
  const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0);
  if(length<2||length>FIGURE_MANIFEST_MAX||length+4>=bytes.byteLength)throw Error("Manifest");
  const m=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+length)));
  if(m.pmcid!==id||!Number.isSafeInteger(m.version)||m.version<1||!Number.isSafeInteger(m.found)||m.found<1||
     !["CC0","CC BY","CC BY-SA","CC BY-ND","CC BY-NC","CC BY-NC-SA","CC BY-NC-ND"].includes(m.license)||
     !Array.isArray(m.figures)||!m.figures.length||m.figures.length>FIGURE_COUNT_MAX||m.found<m.figures.length)throw Error("Manifest");
  let offset=4+length,total=0;
  const figures=m.figures.map(f=>{
    if(!f||!FIGURE_MIME.has(f.mime)||!Number.isSafeInteger(f.length)||f.length<1||f.length>FIGURE_ONE_MAX||offset+f.length>bytes.byteLength||typeof f.label!=="string")throw Error("Figure");
    const result={label:f.label.slice(0,90),caption:typeof f.caption==="string"?f.caption.slice(0,5000):"",mime:f.mime,bytes:bytes.subarray(offset,offset+f.length)};
    offset+=f.length;total+=f.length;return result;
  });
  if(offset!==bytes.byteLength||total>8*1024*1024)throw Error("Size");
  const clean=(key,max)=>typeof m[key]==="string"?m[key].slice(0,max):"";
  let licenseURL="";
  try{
    const u=new URL(m.licenseURL);
    if(u.origin==="https://creativecommons.org"&&!u.username&&!u.password&&!u.search&&!u.hash&&
      /^\/(?:licenses\/by(?:-nc|-nd|-sa|-nc-nd|-nc-sa)?|publicdomain\/zero)\/\d\.\d\/?$/.test(u.pathname))licenseURL=u.href;
  }catch{}
  return {pmcid:id,version:m.version,found:m.found,license:m.license,licenseURL,title:clean("title",650),citation:clean("citation",650),authors:clean("authors",3500),copyright:clean("copyright",500),figures};
}
function renderFigureGallery(data){
  const list=$("previewFigureList"),source=$("previewFigureSource"),nodes=[];
  releaseFigureURLs();
  for(const figure of data.figures){
    const item=el("figure","research-figure"),scroll=el("div","figure-image-scroll");
    const button=el("button","figure-zoom");button.type="button";button.setAttribute("aria-pressed","false");
    button.title="Tap to enlarge";button.setAttribute("aria-label","Enlarge "+figure.label);
    const img=el("img","figure-image");img.alt=figure.label;img.decoding="async";img.loading="lazy";
    const url=URL.createObjectURL(new Blob([figure.bytes],{type:figure.mime}));figureURLs.push(url);img.src=url;
    button.addEventListener("click",()=>{
      const expanded=button.classList.toggle("zoomed");button.setAttribute("aria-pressed",String(expanded));
      button.title=expanded?"Tap to fit":"Tap to enlarge";button.setAttribute("aria-label",(expanded?"Fit ":"Enlarge ")+figure.label);
      if(!expanded)scroll.scrollLeft=0;
    });
    button.append(img);scroll.append(button);
    const caption=el("figcaption","figure-caption");caption.append(el("strong","",figure.label));
    if(figure.caption)caption.append(el("p","",figure.caption));
    item.append(scroll,caption);nodes.push(item);
  }
  list.replaceChildren(...nodes);
  const attribution=el("p","",[data.authors,data.title,data.citation,data.copyright].filter(Boolean).join(" · "));
  const provenance=el("p","","Source: NLM PubMed Central Article Datasets · Archive version "+data.version+" · ");
  if(data.licenseURL){
    const a=el("a","",data.license);a.href=data.licenseURL;a.target="_blank";a.rel="noopener noreferrer";a.referrerPolicy="no-referrer";provenance.append(a);
  }else provenance.append(el("span","",data.license));
  provenance.append(el("span",""," · Original figures, unmodified. Refer to the original article for the current version and license."));
  source.replaceChildren(attribution,provenance);
  $("previewFigureStatus").textContent=data.figures.length===data.found?
    data.figures.length+" figure"+(data.figures.length===1?"":"s")+" · Tap an image to enlarge":
    "Showing "+data.figures.length+" of "+data.found+" figures · Others may be restricted, unsupported, or too large. Tap an image to enlarge.";
}
async function toggleResearchFigures(){
  const button=$("showFigures"),panel=$("previewFigures"),status=$("previewFigureStatus");
  if(!figurePaper||!$("previewDialog").open||!pref.previewEnabled||pref.previewWorker!==figurePaper.worker||figureRequest)return;
  if(figureLoaded){
    panel.hidden=!panel.hidden;button.textContent=panel.hidden?"Show figures":"Hide figures";
    button.setAttribute("aria-expanded",String(!panel.hidden));return;
  }
  const paper=figurePaper,controller=new AbortController(),request={controller};
  figureRequest=request;button.disabled=true;button.textContent="Loading figures…";panel.hidden=false;
  button.setAttribute("aria-expanded","true");status.textContent="Loading original figures…";
  const timeout=setTimeout(()=>controller.abort(),24000);
  try{
    const endpoint=new URL("/figures",paper.worker).href;
    const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pmcid:paper.id}),
      credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",cache:"no-store",signal:controller.signal});
    if(!response.ok){
      if(response.status===403||response.status===404)throw Error("upgrade");
      throw Error("unavailable");
    }
    if((response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase()!=="application/vnd.rip.figures"){
      const result=await response.json();
      throw Error(["license","none","unavailable"].includes(result.reason)?result.reason:"unavailable");
    }
    const payload=decodeFigurePacket(await boundedFigureBuffer(response),paper.id);
    if(controller.signal.aborted||figureRequest!==request||figurePaper!==paper||!$("previewDialog").open)return;
    renderFigureGallery(payload);figureLoaded=true;button.textContent="Hide figures";
  }catch(error){
    if(figureRequest!==request||figurePaper!==paper||!$("previewDialog").open)return;
    releaseFigureURLs();$("previewFigureList").replaceChildren();$("previewFigureSource").replaceChildren();
    status.textContent=error.message==="license"?"The archive doesn't provide an eligible reusable license for these figures. Open the original paper.":
      error.message==="none"?"No numbered figures are available from the archive. Open the original paper.":
      error.message==="upgrade"?"This preview service needs Worker v5 to show figures. Open the original paper in the meantime.":
      "Figures couldn't be retrieved. They may be restricted, unsupported, too large, or temporarily unavailable. Open the original paper.";
    button.textContent="Try figures again";
  }finally{
    clearTimeout(timeout);
    if(figureRequest===request){figureRequest=null;button.disabled=false;if(!figureLoaded&&button.textContent==="Loading figures…"){button.textContent="Try figures again";status.textContent="Figures took too long. Try again or open the original paper.";}}
  }
}

async function openPreview(a){
  // A fast tap on another headline waits for the previous modal history step
  // to be consumed, avoiding a stale popstate closing the new preview.
  if(deferModalOpen(()=>openPreview(a)))return;
  stopPreview();
  const key=previewKey(a.url);pausePreviewPreload(key);
  const dialog=$("previewDialog"),body=$("previewBody"),status=$("previewStatus");
  $("previewTitle").textContent=a.title;
  $("previewSource").textContent=[a.source||a.journal, a.publishedAt?new Intl.DateTimeFormat(undefined,{year:"numeric",month:"short",day:"numeric"}).format(new Date(a.publishedAt)):""].filter(Boolean).join(" · ");
  $("previewAuthor").textContent=a.authors||"";
  $("previewFull").href=a.url;
  const abstractOnly=isResearchPaper(a)&&!paperIsOpenAccess(a);
  $("previewFull").textContent=abstractOnly?"Open original paper ↗":"Open full page ↗";
  resetPreviewCopy();
  const summary=typeof a.summary==="string"?a.summary.trim():"";
  const abstract=abstractOnly&&typeof a.abstract==="string"?a.abstract.trim():"";
  previewParagraphs(body,[abstractOnly?(abstract||summary||"No public abstract is available."):(summary||"No publisher-provided excerpt is available.")]);
  const useWorker=pref.previewEnabled&&pref.previewWorker&&sharedPreviewAllowed(a);
  prepareFigurePreview(a,useWorker);
  status.className="preview-status";
  status.textContent=abstractOnly?(abstract?(a.abstractTruncated?"Not open access · Abstract (truncated)":"Not open access · Abstract only"):(summary?"Not open access · Abstract excerpt":"Not open access · Abstract unavailable")):useWorker?"Loading text preview…":summary?"Publisher-provided excerpt":"No text preview available";
  if(!dialog.open)showAppDialog(dialog);
  // A closed dialog is not laid out, so reset scroll after opening it.
  $("previewScroll").scrollTop=0;
  if(!useWorker)return;
  const cached=cachedPreview(key);
  if(cached){renderLoadedPreview(cached);return;}
  const entry=requestPreview(a.url);previewRequest=entry;
  try{
    const data=await entry.promise;
    if(previewRequest!==entry||!dialog.open)return;
    renderLoadedPreview(data);
  }catch{
    if(previewRequest===entry&&dialog.open){
      status.className="preview-status preview-unavailable";
      status.textContent=summary
        ?"Article text unavailable. Some publishers restrict previews, or the page may be temporarily unreachable. Showing the publisher’s excerpt instead."
        :"Article text unavailable. The publisher may restrict previews or the page may be temporarily unreachable. Open the full page to read it.";
    }
  }finally{if(previewRequest===entry)previewRequest=null;}
}
function action(label,symbol,run,pressed=false){
  const b=el("button",pressed?"action saved":"action");b.type="button";b.setAttribute("aria-label",label);b.setAttribute("aria-pressed",String(pressed));b.title=label;
  b.append(el("span","",symbol),el("span","action-label",label));
  b.addEventListener("click",run);return b;
}
function bookmark(a){
  if(pref.saved[a.id]){delete pref.saved[a.id];toast("Bookmark removed.");}
  else{pref.saved[a.id]=a;toast("Saved on this device.");}
  writePrefs();render();
}
function dismissArticle(a,settings=pref){
  if(!a?.id||settings.hidden.includes(a.id))return null;
  const wasSaved=settings.saved[a.id];
  settings.hidden=[...settings.hidden,a.id];
  delete settings.saved[a.id];
  return ()=>{
    settings.hidden=settings.hidden.filter(id=>id!==a.id);
    if(wasSaved)settings.saved[a.id]=wasSaved;
  };
}
function hide(a){
  const undo=dismissArticle(a);
  if(!undo)return;
  const persisted=writePrefs();render();
  toast(persisted?"Dismissed on this device.":"Dismissed for this session; storage is unavailable.",{label:"Undo",run:()=>{undo();writePrefs();render();}});
}
function dismissButton(a){
  const b=el("button","dismiss-btn","×");b.type="button";
  b.title="Dismiss permanently on this device";
  b.setAttribute("aria-label","Dismiss "+a.title);
  b.addEventListener("click",()=>hide(a));return b;
}
// Touch/pen only; don't confuse mouse selection with a swipe. Lock to a
// deliberate leftward horizontal gesture and leave vertical scroll/pinch alone.
function swipeIntent(dx,dy){
  if(Math.abs(dx)<12&&Math.abs(dy)<12)return "pending";
  if(dx<0&&-dx>Math.abs(dy)*1.5)return "left";
  if(Math.abs(dy)>Math.abs(dx)*1.2||dx>=12)return "cancel";
  return "pending";
}
function swipeDismissed(dx,dy,width){
  return dx<=-Math.min(105,Math.max(64,width*.24))&&-dx>Math.abs(dy)*1.5;
}
function wireSwipeDismiss(card,onDismiss){
  card.classList.add("swipe-dismiss");
  let gesture=null,suppressUntil=0,committed=false;
  const reset=()=>{
    const prior=gesture;gesture=null;
    if(prior&&card.hasPointerCapture?.(prior.id))card.releasePointerCapture(prior.id);
    card.classList.remove("swipe-dragging");card.style.removeProperty("--swipe-x");
  };
  card.addEventListener("pointerdown",event=>{
    if(committed||gesture||!event.isPrimary||event.button!==0||!["touch","pen"].includes(event.pointerType))return;
    if(event.target.closest("button,input,select,textarea,summary,[contenteditable]")||event.target.closest(".swipe-dismiss")!==card)return;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,mode:"pending"};
  });
  card.addEventListener("pointermove",event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
    if(gesture.mode==="pending"){
      const intent=swipeIntent(dx,dy);
      if(intent==="cancel"){reset();return;}
      if(intent!=="left")return;
      gesture.mode="left";card.classList.add("swipe-dragging");
      try{card.setPointerCapture(event.pointerId);}catch{}
    }
    if(gesture.mode==="left"){
      if(event.cancelable)event.preventDefault();
      card.style.setProperty("--swipe-x",Math.min(0,dx)+"px");
    }
  });
  card.addEventListener("pointerup",event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
    const swiped=gesture.mode==="left",accepted=swiped&&swipeDismissed(dx,dy,card.getBoundingClientRect().width);
    if(swiped){suppressUntil=Date.now()+350;if(event.cancelable)event.preventDefault();}
    reset();
    if(accepted){
      committed=true;card.classList.add("swipe-dismissed");
      // Leave the swiped element in the DOM just long enough to suppress a
      // synthesized click on its headline or on another card beneath it.
      setTimeout(onDismiss,140);
    }
  });
  card.addEventListener("pointercancel",event=>{if(gesture?.id===event.pointerId)reset();});
  card.addEventListener("lostpointercapture",event=>{if(event.target===card&&gesture?.id===event.pointerId)reset();});
  card.addEventListener("click",event=>{
    if(committed||Date.now()<suppressUntil){event.preventDefault();event.stopImmediatePropagation();}
  },true);
}
function story(group,index){
  const a=group.primary;
  const card=el("article", "story");
  const meta=el("div","meta");meta.append(el("span","source",a.source),el("span","dot","·"),el("time","",relativeDate(a.publishedAt)));
  meta.querySelector("time").dateTime=a.publishedAt;
  if(isResearchPaper(a))meta.append(paperAccessBadge(a));
  else for(const t of a.topics.slice(0,3))meta.append(el("span","topic",DISPLAY[t]||t));
  card.append(meta);
  const h=el("h2");h.append(previewLink(a,a.title,"headline"));card.append(h);
  if(a.summary)card.append(el("p","summary",a.summary));
  const footer=el("div","story-bottom");footer.append(link(a,isResearchPaper(a)?"Open original paper ↗":"Read article ↗","read-link"));
  const actions=el("div","story-actions");
  const saved=!!pref.saved[a.id];
  actions.append(action(saved?"Saved":"Save",saved?"★":"☆",()=>bookmark(a),saved));
  actions.append(dismissButton(a));
  footer.append(actions);card.append(footer);
  if(group.other.length){
    const detail=el("details","coverage"), summaries=[...new Set(group.other.map(x=>x.source))];
    detail.append(el("summary","", "Similar coverage · "+summaries.join(", ")));
    const ul=el("ul");for(const b of group.other){const li=el("li","coverage-item");li.append(previewLink(b,b.source+": "+b.title,""),dismissButton(b));wireSwipeDismiss(li,()=>hide(b));ul.append(li);} detail.append(ul);card.append(detail);
  }
  wireSwipeDismiss(card,()=>hide(a));return card;
}
// One current view per section, stored ONLY in this browser. This is a
// replace-in-place bookmark, not a log of articles read or links visited.
const VIEW_KEY="newsreader.views.v1",tabViews=new Map();
let pendingTabView=null,viewSaveTimer=null;
function sanitizeTabView(raw){
  if(!raw||typeof raw!=="object")return null;
  const view={
    top:Number.isFinite(raw.top)?Math.max(0,Math.min(10000000,raw.top)):0,
    limit:Number.isFinite(raw.limit)?Math.max(24,Math.min(5000,Math.floor(raw.limit))):24,
    query:typeof raw.query==="string"?raw.query.slice(0,1000):""
  };
  if(typeof raw.anchor==="string"&&/^(news|paper)\|[A-Za-z0-9_-]{1,80}\|[0-9]+$/.test(raw.anchor)&&Number.isFinite(raw.offset)){
    view.anchor=raw.anchor;view.offset=Math.max(-100000,Math.min(100000,raw.offset));
  }
  return view;
}
function readReadingPosition(){
  try{
    const state=JSON.parse(localStorage.getItem(VIEW_KEY));
    if(!state||typeof state!=="object")return;
    for(const name of allTabs(pref)){
      const view=sanitizeTabView(state.views?.[name]);
      if(view)tabViews.set(name,view);
    }
    if(navigationPages().includes(state.page))page=state.page;
    const view=tabViews.get(page);
    if(view){limit=view.limit;query=view.query;$("search").value=query;pendingTabView=view;}
    if(researchTabs().some(([theme])=>theme===state.researchTheme))researchTheme=state.researchTheme;
    if(["relevance","newest","cited"].includes(state.researchSort))researchSort=state.researchSort;
  }catch{/* Storage may be blocked or malformed. Keep session-only state. */}
}
function persistReadingPosition(){
  if(resettingLocalData)return;
  try{
    if(!pendingTabView)tabViews.set(page,captureTabView());
    localStorage.setItem(VIEW_KEY,JSON.stringify({page,views:Object.fromEntries(tabViews),researchTheme,researchSort}));
  }catch{/* The reader works with memory only when storage is unavailable. */}
}
function scheduleReadingPositionSave(){
  if(resettingLocalData||viewSaveTimer!==null)return;
  viewSaveTimer=setTimeout(()=>{viewSaveTimer=null;persistReadingPosition();},400);
}
function flushReadingPosition(){
  clearTimeout(viewSaveTimer);viewSaveTimer=null;persistReadingPosition();
}
function viewDataReady(){
  const newsReady=data.articles.length>0||!loading;
  if(page.startsWith("localfeed-"))return localFeedCache.has(page)||!localFeedInflight.has(page);
  const papersReady=researchLoaded||!!researchError;
  return page==="Research"?papersReady:page==="Latest"?newsReady&&(!latestIncludesResearch()||papersReady):page==="Saved"||newsReady;
}
function maybeRestoreReadingPosition(){
  if(!pendingTabView||!viewDataReady())return;
  const view=pendingTabView;pendingTabView=null;restoreTabView(view);
}
function clearReadingPosition(){
  clearTimeout(viewSaveTimer);viewSaveTimer=null;pendingTabView=null;tabViews.clear();
  try{localStorage.removeItem(VIEW_KEY);}catch{}
}
function feedViewTop(){return document.querySelector(".topbar")?.getBoundingClientRect().bottom||0;}
function captureTabView(){
  const top=Math.max(0,window.scrollY||0),view={top,limit,query};
  if(top>0){
    const boundary=feedViewTop();
    for(const node of $("feed").children){
      const key=feedRowMeta.get(node)?.key;
      if(!key)continue;
      const rect=node.getBoundingClientRect();
      if(rect.bottom>boundary){view.anchor=key;view.offset=rect.top-boundary;break;}
    }
  }
  return view;
}
function revealActiveTab(){
  const nav=$("navigation"),selected=nav.querySelector(".active");
  if(!selected)return;
  const bounds=nav.getBoundingClientRect(),rect=selected.getBoundingClientRect();
  // Only move the horizontal scroller; scrollIntoView can also move the
  // document vertically and undo its just-restored reading position.
  if(rect.left<bounds.left)nav.scrollLeft+=rect.left-bounds.left;
  else if(rect.right>bounds.right)nav.scrollLeft+=rect.right-bounds.right;
}
function updateTopButton(){
  $("backToTop").hidden=(window.scrollY||0)<400;
}
function jumpToTop(){
  pendingTabView=null;
  window.scrollTo({top:0,behavior:"instant"});
  updateTopButton();persistReadingPosition();
}
function restoreTabView(view){
  let top=view?.top||0;
  if(view?.anchor){
    // If a feed refresh or viewport resize changed the row heights, try to
    // return to the same story, rather than just the old number of pixels.
    for(const node of $("feed").children){
      if(feedRowMeta.get(node)?.key!==view.anchor)continue;
      top=(window.scrollY||0)+node.getBoundingClientRect().top-feedViewTop()-view.offset;
      break;
    }
  }
  window.scrollTo({top:Math.max(0,top),behavior:"instant"});
  updateTopButton();
}
function showPage(t){
  if(page===t){revealActiveTab();return;}
  // Do not overwrite a saved position with the empty loading placeholder.
  if(!pendingTabView)tabViews.set(page,captureTabView());
  const view=tabViews.get(t);
  page=t;limit=view?.limit||24;query=view?.query||"";$("search").value=query;
  pendingTabView=null;
  render();ensurePageResearch();
  revealActiveTab();
  if(view?.top>0&&!viewDataReady()){
    pendingTabView=view;restoreTabView(null);
  }else restoreTabView(view);
  persistReadingPosition();
}
function closeNavigationTab(name){
  const undo=hideNavigationTab(pref,name);if(!undo)return;
  writePrefs();
  if(page===name)showPage("Latest");else{render();ensurePageResearch();}
  toast(tabLabel(name)+" hidden. Restore in Settings.",{label:"Undo",run:()=>{undo();writePrefs();render();ensurePageResearch();if(name.startsWith("localfeed-"))loadCustomFeeds(false,name);}});
}
function navItems(nav){return [...nav.querySelectorAll(".nav-item")];}
function navItemNames(nav){return navItems(nav).map(item=>item.dataset.page);}
function renderNav(){
  const nav=$("navigation"),left=nav.scrollLeft;
  if(nav.classList.contains("is-reordering"))return;
  const names=navigationPages(),existing=navItems(nav);
  // Feed loading, filtering and caching should not tear down the scroller
  // while a user is dragging or coasting through the tabs.
  if(existing.length===names.length&&existing.every((item,i)=>item.dataset.page===names[i])){
    for(const item of existing){
      const selected=item.dataset.page===page,button=item.querySelector(".nav-btn");
      item.classList.toggle("active",selected);
      if(button.textContent!==tabLabel(item.dataset.page))button.textContent=tabLabel(item.dataset.page);
      const close=item.querySelector(".nav-close");
      if(close){close.title="Hide "+tabLabel(item.dataset.page);close.setAttribute("aria-label","Hide "+tabLabel(item.dataset.page)+" tab");}
      if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
    }
    return;
  }
  nav.replaceChildren();
  for(const name of names){
    const item=el("div","nav-item"+(page===name?" active":""));item.dataset.page=name;
    const b=el("button","nav-btn",tabLabel(name));b.type="button";
    b.title="Drag to reorder (hold for half a second, then drag on touch)";
    b.setAttribute("aria-description","Alt plus left or right arrow moves this tab.");
    if(page===name)b.setAttribute("aria-current","page");
    b.addEventListener("click",()=>showPage(name));item.append(b);
    if(name!=="Latest"){
      const close=el("button","nav-close","×");close.type="button";close.title="Hide "+tabLabel(name);
      close.setAttribute("aria-label","Hide "+tabLabel(name)+" tab");
      close.addEventListener("click",()=>closeNavigationTab(name));item.append(close);
    }
    nav.append(item);
  }
  nav.scrollLeft=left;
}
function moveNavItem(nav,item,index){
  const items=navItems(nav),from=items.indexOf(item),to=Math.max(0,Math.min(items.length-1,index));
  if(from<0||from===to)return false;
  nav.insertBefore(item,to>from?items[to].nextSibling:items[to]);return true;
}
function wireNavigationReordering(nav){
  let pending=null,suppressClick=false;
  // Normal touch scrolling belongs to the browser, including momentum and
  // gestures starting on the close button or the gaps between tabs.
  // A long press is the only way to opt into touch reordering.
  const HOLD_MS=500,MOVE_TOLERANCE=8;
  function moveAtX(){
    if(!pending||pending.mode!=="drag"||!pending.moved)return;
    const others=navItems(nav).filter(item=>item!==pending.item);
    const index=others.filter(item=>{const r=item.getBoundingClientRect();return pending.x>r.left+r.width/2;}).length;
    moveNavItem(nav,pending.item,index);
  }
  function autoScroll(){
    if(!pending||pending.mode!=="drag"||!pending.moved)return;
    const bounds=nav.getBoundingClientRect();
    const delta=pending.x<bounds.left+28?-8:pending.x>bounds.right-28?8:0;
    if(delta){nav.scrollLeft+=delta;moveAtX();}
    pending.frame=requestAnimationFrame(autoScroll);
  }
  function begin(button,kind,id,x,y){
    pending={kind,id,item:button.closest(".nav-item"),startX:x,startY:y,x,left:nav.scrollLeft,mode:"pending",moved:false,timer:0,frame:0};
    if(kind==="touch"){
      const current=pending;
      pending.timer=setTimeout(()=>{if(pending===current)activate();},HOLD_MS);
    }
  }
  function activate(){
    if(!pending||pending.mode!=="pending")return;
    clearTimeout(pending.timer);pending.mode="drag";
    // Touch Events stay attached to their original target. Capturing a
    // touch pointer would compete with Firefox/Chrome's native scrolling.
    if(pending.kind==="pointer")try{nav.setPointerCapture(pending.id);}catch{}
    nav.classList.add("is-reordering");pending.item.classList.add("dragging");
  }
  function dragTo(x){
    if(!pending||pending.mode!=="drag")return;
    pending.x=x;
    if(!pending.moved&&Math.abs(x-pending.startX)<4)return;
    if(!pending.moved){pending.moved=true;pending.frame=requestAnimationFrame(autoScroll);}
    moveAtX();
  }
  function finish(commit){
    if(!pending)return;
    const current=pending;pending=null;
    clearTimeout(current.timer);cancelAnimationFrame(current.frame);
    if(current.kind==="pointer"&&nav.hasPointerCapture(current.id))nav.releasePointerCapture(current.id);
    if(current.mode!=="drag")return;
    suppressClick=true;
    current.item.classList.remove("dragging");nav.classList.remove("is-reordering");
    if(commit&&current.moved&&reorderVisibleTabs(pref,navItemNames(nav)))writePrefs();
    renderNav();
    // Don't move the browser's focus or scroll position after a touch drag.
    if(current.kind==="pointer")navItems(nav).find(item=>item.dataset.page===current.item.dataset.page)?.querySelector(".nav-btn")?.focus({preventScroll:true});
  }
  // Mouse/pen retain the direct desktop click-and-drag interaction.
  nav.addEventListener("pointerdown",event=>{
    if(event.pointerType==="touch")return;
    suppressClick=false;
    const button=event.target.closest(".nav-btn");
    if(!button||!event.isPrimary||event.button!==0||pending)return;
    begin(button,"pointer",event.pointerId,event.clientX,event.clientY);
  });
  window.addEventListener("pointermove",event=>{
    if(pending?.kind!=="pointer"||event.pointerId!==pending.id)return;
    if(pending.mode==="pending"&&Math.abs(event.clientX-pending.startX)>7)activate();
    if(pending.mode==="drag"){if(event.cancelable)event.preventDefault();dragTo(event.clientX);}
  },{passive:false});
  for(const type of ["pointerup","pointercancel"])window.addEventListener(type,event=>{
    if(pending?.kind==="pointer"&&event.pointerId===pending.id)finish(type==="pointerup");
  });
  nav.addEventListener("lostpointercapture",event=>{
    if(event.target===nav&&pending?.kind==="pointer"&&event.pointerId===pending.id)finish(false);
  });
  nav.addEventListener("touchstart",event=>{
    suppressClick=false;
    if(event.touches.length!==1){if(pending?.kind==="touch")finish(false);return;}
    const button=event.target.closest(".nav-btn");
    if(!button||pending)return;
    const finger=event.changedTouches[0];
    if(finger)begin(button,"touch",finger.identifier,finger.clientX,finger.clientY);
  },{passive:true});
  nav.addEventListener("touchmove",event=>{
    if(pending?.kind!=="touch")return;
    if(event.touches.length!==1){finish(false);return;}
    const finger=Array.from(event.changedTouches).find(t=>t.identifier===pending.id);
    if(!finger)return;
    if(pending.mode==="pending"){
      // A swipe (in either direction) before the hold timer expires is
      // native scrolling. Never preventDefault or assign scrollLeft here.
      if(Math.hypot(finger.clientX-pending.startX,finger.clientY-pending.startY)>MOVE_TOLERANCE)finish(false);
      return;
    }
    // If the browser already claimed the sequence for scrolling, yield.
    // Otherwise a deliberate stationary hold can now move the tabs.
    if(!event.cancelable){finish(false);return;}
    event.preventDefault();dragTo(finger.clientX);
  },{passive:false});
  nav.addEventListener("touchend",event=>{
    if(pending?.kind!=="touch"||!Array.from(event.changedTouches).some(t=>t.identifier===pending.id))return;
    if(pending.mode==="drag"&&event.cancelable)event.preventDefault();
    finish(true);
  },{passive:false});
  nav.addEventListener("touchcancel",()=>{if(pending?.kind==="touch")finish(false);},{passive:true});
  nav.addEventListener("scroll",()=>{
    // Tapping a coasting bar should stop its momentum, not start a reorder.
    if(pending?.kind==="touch"&&pending.mode==="pending"&&Math.abs(nav.scrollLeft-pending.left)>2)finish(false);
  },{passive:true});
  nav.addEventListener("contextmenu",event=>{if(event.target.closest(".nav-btn")&&pending?.kind==="touch")event.preventDefault();});
  nav.addEventListener("click",event=>{
    if(suppressClick&&event.detail!==0){suppressClick=false;event.preventDefault();event.stopImmediatePropagation();}
  },true);
  nav.addEventListener("keydown",event=>{
    const button=event.target.closest(".nav-btn");
    if(!button||!event.altKey||!["ArrowLeft","ArrowRight"].includes(event.key))return;
    event.preventDefault();
    const item=button.closest(".nav-item"),items=navItems(nav),index=items.indexOf(item);
    if(moveNavItem(nav,item,index+(event.key==="ArrowLeft"?-1:1))){
      reorderVisibleTabs(pref,navItemNames(nav));writePrefs();
      button.focus({preventScroll:true});item.scrollIntoView({block:"nearest",inline:"nearest"});
    }
  });
}
function normalizePaper(p){
  if(!p||typeof p.id!=="string"||typeof p.title!=="string"||!Number.isFinite(Date.parse(p.publishedAt)))return null;
  const pmcid=/^PMC[1-9]\d*$/.test(p.pmcid||"")?p.pmcid:"",pmid=/^[1-9]\d*$/.test(p.pmid||"")?String(p.pmid):"";
  if(p.id!==(pmcid?"paper-"+pmcid.toLowerCase():pmid?"paper-pmid"+pmid:""))return null;
  const openAccess=paperIsOpenAccess(p);
  if(!openAccess&&(p.openAccess!==false||!pmid))return null;
  const doi=typeof p.doi==="string"&&p.doi.length<=200&&/^10\.\d{4,9}\/[A-Za-z0-9._;()/:-]+$/.test(p.doi)?p.doi:"";
  const url=openAccess?"https://pmc.ncbi.nlm.nih.gov/articles/"+pmcid+"/":doi?"https://doi.org/"+doi:"https://pubmed.ncbi.nlm.nih.gov/"+pmid+"/";
  const abstract=typeof p.abstract==="string"?p.abstract.slice(0,16000):"";
  return {id:p.id,pmcid,pmid,doi,openAccess,title:p.title.slice(0,450),authors:String(p.authors||"").slice(0,500),journal:String(p.journal||"Europe PMC").slice(0,160),publishedAt:p.publishedAt,url,summary:String(p.summary||"").slice(0,350),abstract:openAccess?"":abstract,abstractTruncated:!openAccess&&(p.abstractTruncated===true||String(p.abstract||"").length>16000),themes:Array.isArray(p.themes)?p.themes.filter(t=>RESEARCH_THEMES.includes(t)&&t!=="All papers"&&t!=="Intersection"):[],terms:Array.isArray(p.terms)?p.terms.filter(t=>typeof t==="string").slice(0,320):[],citedBy:Number.isFinite(p.citedBy)&&p.citedBy>=0?p.citedBy:null};
}
function paperTokens(s){return s.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu)||[];}
const paperWordCache=new WeakMap();
function paperMatchesTokens(p,tokens){
  if(!tokens.length)return true;
  let words=paperWordCache.get(p);
  if(!words){
    const exact=new Set([...paperTokens(p.title+" "+p.authors+" "+p.journal+" "+p.summary+" "+(p.abstract||"")),...p.terms]);
    words={exact,sorted:null};paperWordCache.set(p,words);
  }
  return tokens.every(t=>{
    if(words.exact.has(t))return true;
    if(t.length<4)return false;
    // A sorted index finds matching prefixes without allocating and scanning
    // the entire abstract vocabulary for every alias.
    if(!words.sorted)words.sorted=[...words.exact].sort();
    let lo=0,hi=words.sorted.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(words.sorted[mid]<t)lo=mid+1;else hi=mid;}
    return lo<words.sorted.length&&words.sorted[lo].startsWith(t);
  });
}
function paperMatches(p,q){return paperMatchesTokens(p,paperTokens(q));}
const interestTokens=new WeakMap();
function interestMatches(p,interest){
  // Metadata and abstract terms are already downloaded; no network request.
  let compiled=interestTokens.get(interest);
  if(!compiled||compiled.keywords!==interest.keywords){
    compiled={keywords:interest.keywords,tokens:terms(interest.keywords).map(paperTokens)};
    interestTokens.set(interest,compiled);
  }
  return compiled.tokens.some(tokens=>paperMatchesTokens(p,tokens));
}
const interestCache=new WeakMap();
function matchedInterests(p){
  const cached=interestCache.get(p);
  if(cached?.settings===pref.researchInterests)return cached.matches;
  const matches=pref.researchInterests.filter(interest=>interestMatches(p,interest));
  interestCache.set(p,{settings:pref.researchInterests,matches});return matches;
}
function researchTabs(){
  const interests=pref.researchInterests;
  return [["All papers","All papers"],...(interests.length?[["My interests","My interests"]]:[]),...(interests.length>1?[["Intersection","Intersection"]]:[]),...interests.map((t,i)=>["interest:"+i,t.name])];
}
function researchFilter(p,theme){
  if(theme==="All papers")return true;
  const matches=matchedInterests(p);
  if(theme==="My interests")return matches.length>0;
  if(theme==="Intersection")return pref.researchInterests.length>1&&matches.length===pref.researchInterests.length;
  const selected=pref.researchInterests[Number(theme.split(":")[1])];
  return !!selected&&matches.includes(selected);
}
function paperScore(p,q){
  const d=Math.max(0,(Date.now()-publicationTime(p))/86400000),title=p.title.toLowerCase(),tokens=paperTokens(q);
  let score=matchedInterests(p).length*7+12*Math.exp(-d/365)+Math.log1p(p.citedBy||0)*1.2;
  if(tokens.length){const match=title.includes(q.trim().toLowerCase());score+=match?25:0;score+=tokens.filter(t=>title.includes(t)).length*12;}
  return score;
}
let paperResultCache=null;
function paperResults(){
  const cache=paperResultCache;
  if(cache&&cache.papers===research.papers&&cache.interests===pref.researchInterests&&cache.hidden===pref.hidden&&cache.theme===researchTheme&&cache.sort===researchSort&&cache.query===query)return cache.result;
  const dismissed=new Set(pref.hidden);
  const results=research.papers.filter(p=>!dismissed.has(p.id)&&paperMatches(p,query)&&researchFilter(p,researchTheme));
  if(researchSort==="newest")results.sort((a,b)=>publicationTime(b)-publicationTime(a));
  else if(researchSort==="cited")results.sort((a,b)=>(b.citedBy??-1)-(a.citedBy??-1)||publicationTime(b)-publicationTime(a));
  else{
    // Score once per result, rather than repeatedly inside the comparator.
    const scores=new Map(results.map(p=>[p,paperScore(p,query)]));
    results.sort((a,b)=>scores.get(b)-scores.get(a));
  }
  paperResultCache={papers:research.papers,interests:pref.researchInterests,hidden:pref.hidden,theme:researchTheme,sort:researchSort,query,result:results};
  return results;
}
function latestIncludesResearch(){return navigationPages().includes("Research");}
let latestResultCache=null;
function latestItems(){
  const news=filtered(),includeResearch=latestIncludesResearch();
  const cache=latestResultCache;
  if(cache&&cache.news===news&&cache.papers===research.papers&&cache.interests===pref.researchInterests&&cache.includeResearch===includeResearch&&cache.query===query)return cache.result;
  const dismissed=new Set(pref.hidden),theme=pref.researchInterests.length?"My interests":"All papers";
  const papers=includeResearch?research.papers.filter(p=>!dismissed.has(p.id)&&paperMatches(p,query)&&researchFilter(p,theme)):[];
  const items=[...news.map(article=>({kind:"news",article})),...papers.map(article=>({kind:"paper",article}))];
  items.sort((a,b)=>publicationTime(b.article)-publicationTime(a.article));
  const ids=new Set(),urls=new Set();
  const result=items.filter(({article})=>{
    if(ids.has(article.id)||(article.url&&urls.has(article.url)))return false;
    ids.add(article.id);if(article.url)urls.add(article.url);return true;
  });
  latestResultCache={news,papers:research.papers,interests:pref.researchInterests,includeResearch,query,result};
  return result;
}
function asBookmark(p){
  return {id:p.id,title:p.title.slice(0,240),source:p.journal.slice(0,100),authors:p.authors||"",summary:p.summary,abstract:p.abstract||"",abstractTruncated:p.abstractTruncated===true,pmcid:p.pmcid,pmid:p.pmid,doi:p.doi,openAccess:paperIsOpenAccess(p),url:p.url,publishedAt:p.publishedAt,topics:["Science","Neuroscience"],feedId:"research"};
}
function paperCard(p){
  const card=el("article","story paper"),meta=el("div","meta");
  meta.append(el("span","source",p.journal),el("span","dot","·"),el("time","",paperDateFormat.format(new Date(p.publishedAt))),paperAccessBadge(p));
  meta.querySelector("time").dateTime=p.publishedAt;
  if(p.citedBy!==null)meta.append(el("span","dot","·"),el("span","",p.citedBy+" citations"));
  card.append(meta);
  const h=el("h2");h.append(previewLink(p,p.title,"headline"));card.append(h);
  if(p.authors)card.append(el("p","paper-authors",p.authors.length>220?p.authors.slice(0,220).replace(/[^,]*$/,"")+" et al.":p.authors));
  if(p.summary)card.append(el("p","summary",p.summary));
  const themes=el("div","paper-themes");
  for(const t of matchedInterests(p))themes.append(el("span","theme-tag",t.name));
  if(themes.children.length)card.append(themes);
  const footer=el("div","story-bottom");footer.append(link(p,paperIsOpenAccess(p)?"Read full paper ↗":"Open original paper ↗","read-link"));
  const actions=el("div","story-actions"),saved=!!pref.saved[p.id];
  actions.append(action(saved?"Saved":"Save",saved?"★":"☆",()=>bookmark(asBookmark(p)),saved));
  actions.append(dismissButton(p));footer.append(actions);card.append(footer);wireSwipeDismiss(card,()=>hide(p));return card;
}
// Reconcile visible cards by stable article identity and displayed content.
// Unchanged cards stay connected (including focus, text selection and open
// coverage details); refreshing or appending items doesn't recreate them.
const feedRowMeta=new WeakMap();
function articleSignature(a){
  return [a.id,a.url,a.title,a.source,a.publishedAt,a.summary,a.topics,a.feedId,a.pmcid,a.journal,a.authors,a.citedBy,a.openAccess,a.abstract,a.abstractTruncated];
}
function feedRowSignature(row){
  if(row.kind==="paper")return JSON.stringify([articleSignature(row.article),matchedInterests(row.article).map(t=>t.name)]);
  const group=row.group||{primary:row.article,other:[]};
  return JSON.stringify([articleSignature(group.primary),group.other.map(articleSignature)]);
}
function refreshCardState(node,row,meta){
  const a=row.article||row.group.primary,saved=!!pref.saved[a.id];
  if(meta.saved!==saved){
    const button=node.querySelector(".story-actions .action");
    if(button){
      const label=saved?"Saved":"Save";
      button.classList.toggle("saved",saved);button.setAttribute("aria-pressed",String(saved));
      button.setAttribute("aria-label",label);button.title=label;
      button.children[0].textContent=saved?"★":"☆";button.children[1].textContent=label;
    }
    meta.saved=saved;
  }
  const minute=Math.floor(Date.now()/60000);
  if(row.kind==="news"&&meta.minute!==minute){
    const time=node.querySelector("time"),label=relativeDate(a.publishedAt);
    if(time&&time.textContent!==label)time.textContent=label;
    meta.minute=minute;
  }
}
function reconcileFeed(feed,rows,emptyMessage=null,editPreferences=false){
  if(!rows.length){
    const signature=JSON.stringify([emptyMessage,editPreferences]);
    const old=feed.children[0];
    if(feed.children.length===1&&feedRowMeta.get(old)?.empty===signature)return;
    const empty=el("div","empty");
    empty.append(el("h2","",emptyMessage[0]),el("p","",emptyMessage[1]));
    if(editPreferences){const b=el("button","primary","Edit preferences");b.addEventListener("click",openSettings);empty.append(b);}
    feedRowMeta.set(empty,{empty:signature});feed.replaceChildren(empty);return;
  }
  const old=new Map();
  for(const node of feed.children){const meta=feedRowMeta.get(node);if(meta?.key)old.set(meta.key,node);}
  const occurrences=new Map();
  const wanted=rows.map(row=>{
    const a=row.article||row.group.primary,base=row.kind+"|"+a.id;
    const occurrence=occurrences.get(base)||0;occurrences.set(base,occurrence+1);
    const key=base+"|"+occurrence,existing=old.get(key),meta=feedRowMeta.get(existing);
    const source=row.group||row.article,interests=row.kind==="paper"?pref.researchInterests:null;
    // Cached snapshot objects and groups are immutable. Check object identity
    // first and compare displayed content only if a refreshed object arrived.
    if(existing&&meta.source===source&&meta.interests===interests){
      refreshCardState(existing,row,meta);return existing;
    }
    const signature=feedRowSignature(row);
    if(existing&&meta.signature===signature){
      meta.source=source;meta.interests=interests;refreshCardState(existing,row,meta);return existing;
    }
    const node=row.kind==="paper"?paperCard(a):story(row.group||{primary:a,other:[]});
    feedRowMeta.set(node,{key,signature,source,interests,saved:!!pref.saved[a.id],minute:Math.floor(Date.now()/60000)});return node;
  });
  const keep=new Set(wanted);
  // The first paint or a completely different section can be inserted in one batch.
  if(![...feed.children].some(node=>keep.has(node))){feed.replaceChildren(...wanted);return;}
  for(const node of [...feed.children])if(!keep.has(node))feed.removeChild(node);
  for(let i=0;i<wanted.length;i++){
    if(feed.children[i]!==wanted[i])feed.insertBefore(wanted[i],feed.children[i]||null);
  }
}
function renderResearchThemes(){
  const themes=$("researchThemes"),tabs=researchTabs(),existing=[...themes.children];
  if(existing.length!==tabs.length||existing.some((b,i)=>b.dataset.theme!==tabs[i][0]||b.textContent!==tabs[i][1])){
    const left=themes.scrollLeft;
    const buttons=tabs.map(([t,label])=>{
      const b=el("button","theme-btn",label);b.type="button";b.dataset.theme=t;
      b.addEventListener("click",()=>{researchTheme=t;limit=24;pendingTabView=null;render();persistReadingPosition();});return b;
    });
    themes.replaceChildren(...buttons);themes.scrollLeft=left;
  }
  for(const b of themes.children){
    const active=b.dataset.theme===researchTheme;
    b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));
  }
}
function renderResearch(){
  renderResearchThemes();
  $("researchSort").value=researchSort;
  const results=paperResults(),feed=$("feed");
  const counts=results.length+" papers · "+research.papers.length+" indexed · Updated "+relativeDate(research.generatedAt);
  $("feedStatus").textContent=researchLoaded?counts+(researchLoading?" · Refreshing…":researchError?" · Refresh unavailable; showing saved index":researchFromCache?" · Cached":""):researchLoading?"Loading research papers…":researchError||"Research index not loaded";
  $("researchRefresh").disabled=researchLoading;
  $("researchRefresh").classList.toggle("is-refreshing",researchLoading);
  $("researchRefresh").setAttribute("aria-busy",String(researchLoading));
  const msg=researchLoading?["Loading research papers…","The scholarly index is downloaded from this site."]:!research.papers.length?["Research index not available yet","The next collection will populate papers and abstracts."]:["No matching papers","Try broader keywords, edit your research interests in Settings, or select All papers."];
  reconcileFeed(feed,results.slice(0,limit).map(article=>({kind:"paper",article})),msg);
  $("more").hidden=results.length<=limit;$("more").textContent="Load more papers";
}
const RESEARCH_CACHE="newsreader-pwa-feeds-v1";
function normalizeResearchIndex(d){
  if(d?.schemaVersion!==1||!Array.isArray(d.papers))throw Error("Invalid research index");
  const papers=d.papers.map(normalizePaper).filter(Boolean);
  return {...d,papers};
}
function researchCacheURL(){return new URL("./research.json",location.href).href;}
async function readResearchCache(){
  try{
    const cache=await caches.open(RESEARCH_CACHE);
    const r=await cache.match(researchCacheURL());
    if(!r?.ok)return null;
    return normalizeResearchIndex(await r.json());
  }catch{return null;}
}
async function writeResearchCache(response){
  if(resettingLocalData)return;
  try{const cache=await caches.open(RESEARCH_CACHE);await cache.put(researchCacheURL(),response);}catch{}
}
async function loadResearch(force=false){
  if(researchLoading||(!force&&researchLoaded))return;
  researchLoading=true;researchError="";render();let cacheWrite;
  try{
    // Cache-first on the initial visit, including across browser sessions.
    // Use the cached index until explicit refresh, except for a schema upgrade.
    if(!force){
      const local=await readResearchCache();
      if(local?.papers.length){research=local;researchLoaded=true;researchFromCache=true;if(local.indexVersion>=3)return;render();}
    }
    const r=await fetch("./research.json",{cache:"no-cache",credentials:"omit",referrerPolicy:"no-referrer"});
    if(!r.ok)throw new Error("Research index unavailable");
    const fromCache=r.headers?.get("X-Untracked-Cached")==="1",copy=fromCache||r.headers?.get("X-Untracked-Cache-Stored")==="1"?null:r.clone();
    const next=normalizeResearchIndex(await r.json());
    research=next;researchLoaded=true;researchFromCache=fromCache;
    if(fromCache)researchError="Could not refresh the index.";
    if(copy)cacheWrite=writeResearchCache(copy);
  }catch(e){researchError="Could not load the research index. Try refreshing.";}
  finally{researchLoading=false;render();}
  if(cacheWrite)await cacheWrite;
}
function pageNeedsResearch(){return page==="Research"||(page==="Latest"&&latestIncludesResearch());}
function ensurePageResearch(){
  if(pageNeedsResearch()&&!researchLoaded&&!researchLoading)return loadResearch();
}
function refreshCurrentPage(){
  if(page==="Research")return loadResearch(true);
  if(page.startsWith("localfeed-"))return loadCustomFeeds(true,page);
  const tasks=[load(),loadCustomFeeds(true)];
  if(page==="Latest"&&latestIncludesResearch())tasks.push(loadResearch(true));
  return Promise.all(tasks);
}
function renderLatest(){
  const items=latestItems(),feed=$("feed"),includesResearch=latestIncludesResearch();
  const papers=items.filter(item=>item.kind==="paper").length;
  const counts=(items.length-papers)+" stories"+(includesResearch?" · "+papers+" papers":"");
  const pending=loading||(includesResearch&&(!researchLoaded&&!researchError||researchLoading));
  const warnings=[error,includesResearch?researchError:""].filter(Boolean);
  $("feedStatus").textContent=[counts,pending?"Updating…":"",...warnings].filter(Boolean).join(" · ");
  $("more").textContent="Load more";
  $("more").hidden=items.length<=limit;
  const message=pending?[includesResearch?"Checking for stories and papers…":"Checking the news…","One moment."]:["No matching items","Choose topics, edit your interests, or try another search."];
  reconcileFeed(feed,items.slice(0,limit),message,!pending);
}
function render(){renderContent();maybeRestoreReadingPosition();}
function renderContent(){
  // The delayed callback runs after the newly rendered feed is in the DOM.
  schedulePreviewPreload();
  $("today").textContent=todayFormat.format(new Date());
  $("pageTitle").textContent=tabLabel(page);
  const inResearch=page==="Research";$("researchControls").hidden=!inResearch;$("heading").classList.toggle("research",inResearch);
  $("refresh").hidden=inResearch;$("refresh").disabled=loading||(page==="Latest"&&latestIncludesResearch()&&researchLoading);
  $("researchRefresh").hidden=!inResearch;
  $("search").placeholder=inResearch?"Search papers, authors, keywords":page==="Latest"?"Filter stories and papers":"Filter stories";
  $("search").setAttribute("aria-label",inResearch?"Search research papers":page==="Latest"?"Filter stories and papers":"Filter stories");
  renderNav();
  if(inResearch){$("today").textContent="Research papers";renderResearch();return;}
  if(page==="Latest"){renderLatest();return;}
  $("more").textContent="Load more stories";
  const list=filtered(), groups=page==="Saved"?list.map(a=>({primary:a,other:[]})):groupedNews(list);
  $("feedStatus").textContent=loading?"Loading headlines…":error?error:
    (page==="Saved"?list.length+" saved":groups.length+" stories · Updated "+relativeDate(data.generatedAt));
  const personal=page.startsWith("localfeed-"),personalStatus=localFeedStatus.get(page),personalCached=localFeedCache.get(page);
  if(personal)$("feedStatus").textContent=groups.length+" stories"+(personalStatus?" · "+personalStatus:personalCached?" · Cached":" · Refresh to load");
  const feed=$("feed"),message=personal?[personalStatus?.startsWith("Unavailable")?"Custom feed unavailable":"No items yet",personalStatus?.startsWith("Unavailable")?"This site may not allow direct browser requests (CORS), or its RSS URL may have changed. Try another public feed.":"Refresh to load this feed. Only dated, readable items with HTTPS links are shown."]:loading?["Checking the news…","One moment."]:page==="Saved"?["Nothing saved yet","Use Save on any story to keep it here."]:!data.articles.length?["The first news update is pending","The scheduled collector will fill this reader as soon as the first feed snapshot is published."]:["No matching stories",page.startsWith("localtopic-")?"No matches in the current shared news index. Try related keywords, refresh, or add a relevant RSS feed in Settings.":"Try another section or adjust your filters."];
  reconcileFeed(feed,groups.slice(0,limit).map(group=>({kind:"news",group})),message,!loading&&page!=="Saved"&&data.articles.length>0);
  $("more").hidden=groups.length<=limit;
}
function normalizeNewsSnapshot(d){
  if(d?.schemaVersion!==1||!Array.isArray(d.articles))throw Error("Unsupported feed");
  return {...d,articles:d.articles.map(normalizeArticle).filter(Boolean),sources:Array.isArray(d.sources)?d.sources.filter(s=>s&&typeof s.name==="string"):[],feeds:d.feeds||{}};
}
function newsCacheURL(){return new URL("./feed.json",location.href).href;}
async function readNewsCache(){
  try{
    const cache=await caches.open(RESEARCH_CACHE),r=await cache.match(newsCacheURL());
    return r?.ok?normalizeNewsSnapshot(await r.json()):null;
  }catch{return null;}
}
async function writeNewsCache(response){
  if(resettingLocalData)return;
  try{const cache=await caches.open(RESEARCH_CACHE);await cache.put(newsCacheURL(),response);}catch{}
}
async function load(){
  loading=true;error="";render();let cacheWrite;
  try {
    // Paint the last public snapshot immediately on repeat visits, then refresh.
    if(!data.articles.length){
      const cached=await readNewsCache();
      if(cached?.articles.length){data=cached;render();}
    }
    const r=await fetch("./feed.json",{cache:"no-cache",credentials:"omit",referrerPolicy:"no-referrer"});
    if(!r.ok)throw new Error("Unable to load feed");
    const fromCache=r.headers?.get("X-Untracked-Cached")==="1";
    const copy=fromCache||r.headers?.get("X-Untracked-Cache-Stored")==="1"?null:r.clone();
    data=normalizeNewsSnapshot(await r.json());
    if(fromCache)error="Could not refresh headlines. Showing saved snapshot.";
    // If no service worker intercepted the response, persist it ourselves,
    // without waiting for the cache write before painting the new headlines.
    if(copy)cacheWrite=writeNewsCache(copy);
  }catch(e){error="Could not refresh headlines. Try again shortly.";}
  finally{loading=false;render();}
  if(cacheWrite)await cacheWrite;
}
function addInterestRow(interest={name:"",keywords:""}){
  const list=$("researchInterests");
  const row=el("div","interest-row"),head=el("div","interest-head"),name=el("input","field interest-name"),keywords=el("input","field interest-keywords"),remove=el("button","text-btn","Remove");
  name.value=interest.name;name.maxLength=50;name.placeholder="Topic name (e.g. Climate)";
  name.setAttribute("aria-label","Research topic name");name.autocomplete="off";
  keywords.value=interest.keywords;keywords.maxLength=400;keywords.placeholder="Keywords, phrases, synonyms";
  keywords.setAttribute("aria-label","Research topic keywords");keywords.autocomplete="off";
  remove.type="button";remove.addEventListener("click",()=>{row.remove();renderSettingsResearchTags();});
  name.addEventListener("input",renderSettingsResearchTags);
  head.append(name,remove);row.append(head,keywords);list.append(row);
}
function setInterestRows(interests){
  $("researchInterests").replaceChildren();
  interests.forEach(addInterestRow);renderSettingsResearchTags();
}
// A dedicated grip leaves the checkboxes and scrolling independent of reordering.
function weightRows(container){return [...container.querySelectorAll(".weight-row")];}
function weightOrder(container){return weightRows(container).map(row=>row.dataset.topic);}
function updateWeightGrips(container){
  const rows=weightRows(container);
  rows.forEach((row,i)=>{
    const name=DISPLAY[row.dataset.topic]||row.dataset.topic;
    row.querySelector(".weight-grip").setAttribute("aria-label","Reorder "+name+", position "+(i+1)+" of "+rows.length);
  });
}
function moveWeightRow(container,row,index){
  const rows=weightRows(container),order=rows.map(r=>r.dataset.topic),from=rows.indexOf(row);
  if(from<0)return false;
  const next=moveTopic(order,row.dataset.topic,index),to=next.indexOf(row.dataset.topic);
  if(from===to)return false;
  container.insertBefore(row,to>from?rows[to].nextSibling:rows[to]);
  updateWeightGrips(container);return true;
}
function wireWeightReordering(container){
  let drag=null;
  function moveAtY(){
    if(!drag)return;
    const others=weightRows(container).filter(row=>row!==drag.row);
    const index=others.filter(row=>{const r=row.getBoundingClientRect();return drag.y>r.top+r.height/2;}).length;
    moveWeightRow(container,drag.row,index);
  }
  function autoScroll(){
    if(!drag)return;
    const scroller=container.closest(".dialog-scroll");
    if(scroller){
      const bounds=scroller.getBoundingClientRect(),list=container.getBoundingClientRect();
      const delta=drag.y<bounds.top+35&&list.top<bounds.top+12?-9:drag.y>bounds.bottom-35&&list.bottom>bounds.bottom-12?9:0;
      if(delta){scroller.scrollTop+=delta;moveAtY();}
    }
    drag.frame=requestAnimationFrame(autoScroll);
  }
  function finish(event){
    if(!drag||event.pointerId!==drag.id)return;
    const current=drag;drag=null;
    cancelAnimationFrame(current.frame);
    current.row.classList.remove("dragging");
    if(container.hasPointerCapture(current.id))container.releasePointerCapture(current.id);
    current.grip.focus({preventScroll:true});
  }
  container.addEventListener("pointerdown",event=>{
    const grip=event.target.closest(".weight-grip");
    if(!grip||event.button!==0||!event.isPrimary||drag)return;
    event.preventDefault();
    const row=grip.closest(".weight-row");
    grip.focus({preventScroll:true});
    drag={row,grip,id:event.pointerId,y:event.clientY,frame:0};
    row.classList.add("dragging");
    container.setPointerCapture(event.pointerId);
    drag.frame=requestAnimationFrame(autoScroll);
  });
  container.addEventListener("pointermove",event=>{
    if(!drag||event.pointerId!==drag.id)return;
    drag.y=event.clientY;moveAtY();
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])container.addEventListener(event,finish);
  container.addEventListener("keydown",event=>{
    const grip=event.target.closest(".weight-grip");
    if(!grip||!["ArrowUp","ArrowDown","Home","End"].includes(event.key))return;
    event.preventDefault();
    const row=grip.closest(".weight-row"),rows=weightRows(container),i=rows.indexOf(row);
    const to=event.key==="Home"?0:event.key==="End"?rows.length-1:i+(event.key==="ArrowUp"?-1:1);
    if(moveWeightRow(container,row,to)){
      grip.focus({preventScroll:true});row.scrollIntoView({block:"nearest"});
    }
  });
}
function addCustomRow(kind,value={}){
  const isFeed=kind==="feed",list=$(isFeed?"customFeeds":"customTopics");
  if(isFeed&&list.children.length>=10)return;
  const row=el("div","interest-row custom-row"),head=el("div","interest-head"),name=el("input","field custom-name"),detail=el("input","field custom-detail"),remove=el("button","text-btn","Remove"),enabled=el("input");
  row.dataset.id=value.id||newLocalID(isFeed?"localfeed-":"localtopic-");
  name.value=value.name||"";name.maxLength=50;name.placeholder=isFeed?"Feed name (optional)":"Topic name, e.g. Gardening";
  name.setAttribute("aria-label",isFeed?"Custom feed name":"Custom news topic name");name.autocomplete="off";
  detail.value=(isFeed?value.url:value.keywords)||"";detail.maxLength=isFeed?2000:400;detail.placeholder=isFeed?"https://example.org/feed.xml":"Keywords, phrases, separated by commas";
  detail.type=isFeed?"url":"text";detail.autocomplete="off";detail.setAttribute("aria-label",isFeed?"Public RSS or Atom URL":"Topic keywords");
  enabled.type="checkbox";enabled.checked=value.enabled!==false;enabled.setAttribute("aria-label","Show tab");
  remove.type="button";remove.addEventListener("click",()=>row.remove());
  head.append(enabled,name,remove);row.append(head,detail);list.append(row);
  if(isFeed&&value.id){
    const status=localFeedStatus.get(value.id)|| (localFeedCache.has(value.id)?"Cached locally":"Not loaded yet");
    row.append(el("small","hint",status));
  }
}
function populateCustomSettings(){
  for(const kind of ["topic","feed"]){
    $(kind==="topic"?"customTopics":"customFeeds").replaceChildren();
    (kind==="topic"?pref.customTopics:pref.customFeeds).forEach(t=>addCustomRow(kind,t));
  }
}
function readCustomRows(kind){
  const feed=kind==="feed";
  const result=[];
  for(const row of $(feed?"customFeeds":"customTopics").children){
    const name=row.querySelector(".custom-name"),detail=row.querySelector(".custom-detail"),enabled=row.querySelector('input[type="checkbox"]').checked;
    name.setCustomValidity("");detail.setCustomValidity("");
    if(!name.value.trim()&&!detail.value.trim())continue;
    if(feed&&!publicFeedURL(detail.value)){detail.setCustomValidity("Enter a public HTTPS feed URL without credentials.");detail.reportValidity();return null;}
    if(!feed&&!name.value.trim()){name.setCustomValidity("Give the topic a name.");name.reportValidity();return null;}
    if(!feed&&!terms(detail.value).length){detail.setCustomValidity("Enter at least one keyword.");detail.reportValidity();return null;}
    result.push({id:row.dataset.id,name:name.value,[feed?"url":"keywords"]:detail.value,enabled});
  }
  return feed?normalizeCustomFeeds(result):normalizeCustomTopics(result);
}
// Onboarding tags use the same local custom-topic model as Settings.
let welcomeTags=[];
function mergeWelcomeTags(existing,raw){
  const topics=normalizeCustomTopics(existing),seen=new Set(topics.map(t=>t.name.toLowerCase()));
  let added=0;
  for(const value of String(raw||"").split(",")){
    const name=value.trim().slice(0,50),key=name.toLowerCase();
    if(!name||seen.has(key))continue;
    topics.push({id:newLocalID("localtopic-"),name,keywords:name,enabled:true});
    seen.add(key);added++;
  }
  return {topics,added};
}
function renderTagChips(list,tags,onRemove){
  list.replaceChildren();
  for(const tag of tags){
    const chip=el("span","welcome-tag"),remove=el("button","tag-remove","×");
    remove.type="button";remove.setAttribute("aria-label","Remove "+tag.name);
    remove.addEventListener("click",()=>onRemove(tag));
    chip.append(el("span","",tag.name),remove);list.append(chip);
  }
}
function renderWelcomeTags(){
  renderTagChips($("welcomeTags"),welcomeTags,tag=>{welcomeTags=welcomeTags.filter(t=>t.id!==tag.id);renderWelcomeTags();});
}
function addWelcomeTags(){
  const input=$("welcomeTagInput"),raw=input.value;
  if(!raw.trim())return true;
  welcomeTags=mergeWelcomeTags(welcomeTags,raw).topics;input.value="";renderWelcomeTags();
  return true;
}
let welcomeResearchTags=[];
function mergeResearchTags(existing,raw){
  return normalizeInterests([...existing,...String(raw||"").split(",").map(value=>{
    const name=value.trim().slice(0,50);
    return {name,keywords:name};
  })]);
}
function renderWelcomeResearchTags(){
  renderTagChips($("welcomeResearchTags"),welcomeResearchTags,tag=>{
    welcomeResearchTags=welcomeResearchTags.filter(t=>t!==tag);renderWelcomeResearchTags();
  });
}
function addWelcomeResearchTags(){
  const input=$("welcomeResearchInput");
  if(!input.value.trim())return;
  welcomeResearchTags=mergeResearchTags(welcomeResearchTags,input.value);
  input.value="";renderWelcomeResearchTags();
}
function settingsResearchRows(){
  return [...$("researchInterests").querySelectorAll(".interest-row")];
}
function readResearchRows(){
  return normalizeInterests(settingsResearchRows().map(row=>({name:row.querySelector(".interest-name").value,keywords:row.querySelector(".interest-keywords").value.trim()||row.querySelector(".interest-name").value})));
}
function renderSettingsResearchTags(){
  const rows=settingsResearchRows(),tags=rows.map(row=>({row,name:row.querySelector(".interest-name").value.trim()})).filter(t=>t.name);
  renderTagChips($("settingsResearchTags"),tags,tag=>{tag.row.remove();renderSettingsResearchTags();});
}
function addSettingsResearchTags(){
  const input=$("settingsResearchInput");
  if(!input.value.trim())return;
  const names=new Set(settingsResearchRows().map(row=>row.querySelector(".interest-name").value.trim().toLowerCase()));
  for(const tag of mergeResearchTags([],input.value)){
    if(!names.has(tag.name.toLowerCase())){addInterestRow(tag);names.add(tag.name.toLowerCase());}
  }
  input.value="";renderSettingsResearchTags();
}
function syncWelcomeResearch(){
  $("welcomeResearchTopics").hidden=!$("welcomeResearch").checked;
}
function initializeWelcome(){
  const panel=$("welcome");
  panel.hidden=pref.onboarded;
  if(pref.onboarded)return;
  const controls=$("welcomeTopics");controls.replaceChildren();
  for(const name of normalizeTopicOrder(["World","US","Science","Technology",...TOPICS])){
    const label=el("label","utility-tab"),check=el("input");
    check.type="checkbox";check.checked=pref.weights[name]>0;check.dataset.topic=name;label.append(check,el("span","",DISPLAY[name]||name));controls.append(label);
  }
  $("welcomeResearch").checked=!pref.hiddenTabs.includes("Research");
  welcomeResearchTags=normalizeInterests(pref.researchInterests);
  $("welcomeResearchInput").value="";renderWelcomeResearchTags();
  syncWelcomeResearch();
  welcomeTags=normalizeCustomTopics(pref.customTopics);
  $("welcomeTagInput").value="";renderWelcomeTags();
}
function completeWelcome(useChoices){
  if(useChoices){
    if(!addWelcomeTags())return;
    pref.customTopics=normalizeCustomTopics(welcomeTags);
    pref.tabOrder=normalizeTabOrder(pref.tabOrder,pref.topicOrder,pref);
    for(const n of $("welcomeTopics").querySelectorAll("input"))pref.weights[n.dataset.topic]=n.checked?4:0;
    const researchEnabled=$("welcomeResearch").checked;
    pref.hiddenTabs=researchEnabled?pref.hiddenTabs.filter(t=>t!=="Research"):[...new Set([...pref.hiddenTabs,"Research"])];
    if(researchEnabled){
      addWelcomeResearchTags();
      pref.researchInterests=normalizeInterests(welcomeResearchTags);
      researchTheme=pref.researchInterests.length?"My interests":"All papers";
    }
  }
  pref.onboarded=true;writePrefs();$("welcome").hidden=true;
  render();ensurePageResearch();
}
function exportPreferences(){
  const payload={format:"UntrackedNews-settings",version:1,preferences:pref};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),a=el("a");a.href=url;a.download="rip-settings.json";
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function parsePreferencesFile(text){
  const payload=JSON.parse(text);
  if(payload?.format!=="UntrackedNews-settings"||payload.version!==1||!payload.preferences||typeof payload.preferences!=="object"||Array.isArray(payload.preferences))throw Error("Not a RIP settings file");
  const settings=normalizePreferences(payload.preferences);settings.onboarded=true;return settings;
}
async function importPreferences(file){
  if(!file)return;
  try{
    if(file.size>5000000)throw Error("Settings file too large");
    const next=parsePreferencesFile(await file.text());
    if(!confirm("Replace local settings, saved stories and dismissals with this file? Enabled custom RSS feeds will be contacted directly by your browser."))return;
    pref=next;clearReadingPosition();pruneLocalFeedCache();updatePreviewPreloadSettings();previewCache.clear();
    page="Latest";limit=24;query="";$("search").value="";researchTheme=pref.researchInterests.length?"My interests":"All papers";researchSort="relevance";
    writePrefs();applyTheme();initializeWelcome();closeAppDialog($("settingsDialog"));render();ensurePageResearch();loadCustomFeeds();jumpToTop();toast("Settings imported locally.");
  }catch{toast("Could not import this settings file. Choose a valid RIP JSON export.");}
}
function localDataSummary(settings=pref,views=tabViews){
  const count=(n,label)=>n+" "+label+(n===1?"":"s");
  return [
    [count(visibleNewsTopics(settings).length,"news topic"),count(settings.customTopics.length,"custom tag"),count(settings.researchInterests.length,"research topic")].join(" · "),
    [count(settings.customFeeds.length,"RSS feed"),count(Object.keys(settings.saved).length,"saved page"),settings.hidden.length+" dismissed"].join(" · "),
    count(views.size,"reading position")+" · Settings & cached indexes"
  ];
}
function renderLocalDataSummary(){
  $("localDataSummary").replaceChildren(...localDataSummary().map(text=>el("li","",text)));
  $("localDataError").hidden=true;
}
async function clearLocalReaderStorage(){
  // Other LexKravitz GitHub Pages apps share this origin. Never use
  // localStorage.clear() or delete every Cache Storage cache.
  for(const key of [KEY,VIEW_KEY,LOCAL_FEEDS_KEY,PRELOAD_BUDGET_KEY])localStorage.removeItem(key);
  // Keep the public app shell installed. Remove only this app path's shared
  // data snapshots; the next ordinary load downloads fresh headlines.
  if(typeof caches!=="undefined"){
    const cache=await caches.open(RESEARCH_CACHE);
    await Promise.all([cache.delete(newsCacheURL()),cache.delete(researchCacheURL())]);
  }
}
async function resetLocalData(){
  if(resettingLocalData||!confirm("Clear everything saved by RIP on this device? Your topics, settings, saved items, dismissals, reading positions and cached feeds will be removed. You'll return to first-time setup. This cannot be undone."))return;
  const button=$("reset"),status=$("localDataError");
  resettingLocalData=true;button.disabled=true;status.hidden=true;
  // Stop local writes and speculative fetches before deleting storage.
  pausePreviewPreload();stopPreview();
  for(const entry of previewInflight.values())entry.controller.abort();
  previewCache.clear();
  clearTimeout(viewSaveTimer);viewSaveTimer=null;
  try{
    await clearLocalReaderStorage();
  }catch{
    resettingLocalData=false;button.disabled=false;
    status.textContent="Couldn't clear all local data. Try again, or clear RIP's site data in your browser.";status.hidden=false;return;
  }
  // A fresh page starts from cloneDefault(), including onboarded:false.
  // Guard pagehide/visibilitychange so the old tab cannot re-save its state.
  try{history.replaceState(null,"","./");}catch{}
  location.reload();
}
function openSettings(){
  pausePreviewPreload();renderLocalDataSummary();
  const weights=$("weights");weights.replaceChildren();
  for(const t of normalizeTopicOrder(pref.topicOrder)){
    const row=el("div","weight-row"),grip=el("button","weight-grip","⠿"),lab=el("label","",DISPLAY[t]||t),input=el("input");
    row.dataset.topic=t;row.classList.toggle("weight-off",pref.weights[t]===0);
    grip.type="button";grip.title="Drag to reorder, or use the up/down arrow keys";grip.setAttribute("aria-describedby","newsOrderHint");
    const id="weight-"+t.replace(/\W+/g,"-");lab.htmlFor=id;input.type="checkbox";input.checked=pref.weights[t]>0;input.id=id;input.dataset.topic=t;input.addEventListener("change",()=>row.classList.toggle("weight-off",!input.checked));row.append(grip,lab,input);weights.append(row);
  }
  updateWeightGrips(weights);
  const utilities=$("utilityTabs");utilities.replaceChildren();
  for(const t of UTILITY_TABS){
    const row=el("label","utility-tab"),check=el("input");
    check.type="checkbox";check.checked=!pref.hiddenTabs.includes(t);check.dataset.page=t;
    row.append(check,el("span","",t));utilities.append(row);
  }
  $("settingsResearchInput").value="";setInterestRows(pref.researchInterests);populateCustomSettings();
  $("keywords").value=pref.keywords;$("ignored").value=pref.ignored;syncThemeToggle();
  $("previewEnabled").checked=pref.previewEnabled;
  $("previewPreload").checked=pref.previewPreload;
  $("previewPreload").disabled=!pref.previewEnabled;
  $("previewWorker").value=pref.previewWorker===DEFAULT_PREVIEW_WORKER?"":pref.previewWorker;$("previewWorker").setCustomValidity("");
  const source=$("sources");source.replaceChildren();
  for(const name of [...new Set(data.sources.map(s=>s.name))].sort()){
    const row=el("label","source-row"),c=el("input");c.type="checkbox";c.checked=!pref.disabled.includes(name);c.dataset.publisher=name;row.append(el("span","",name),c);source.append(row);
  }
  if(!source.children.length)source.append(el("div","source-row","Publisher list will appear with the first feed update."));
  showAppDialog($("settingsDialog"));
}
function saveSettings(){
  const rawWorker=$("previewWorker").value.trim(),worker=normalizePreviewWorker(rawWorker);
  if(rawWorker&&!worker){$("previewWorker").closest("details").open=true;$("previewWorker").setCustomValidity("Enter the HTTPS untracked-preview.<account>.workers.dev address.");$("previewWorker").reportValidity();return;}
  const customTopics=readCustomRows("topic"),customFeeds=readCustomRows("feed");if(!customTopics||!customFeeds)return;
  pref.customTopics=customTopics;pref.customFeeds=customFeeds;pruneLocalFeedCache();pref.onboarded=true;
  pref.previewWorker=worker||DEFAULT_PREVIEW_WORKER;
  pref.previewEnabled=$("previewEnabled").checked;
  pref.previewPreload=pref.previewEnabled&&$("previewPreload").checked;
  updatePreviewPreloadSettings();
  for(const n of $("weights").querySelectorAll("input"))pref.weights[n.dataset.topic]=n.checked?Math.max(1,pref.weights[n.dataset.topic]):0;
  pref.topicOrder=normalizeTopicOrder(weightOrder($("weights")));
  pref.tabOrder=normalizeTabOrder(pref.tabOrder,pref.topicOrder,pref);
  pref.hiddenTabs=[...$("utilityTabs").querySelectorAll("input")].filter(n=>!n.checked).map(n=>n.dataset.page);
  pref.keywords=$("keywords").value.slice(0,1000);pref.ignored=$("ignored").value.slice(0,1000);
  addSettingsResearchTags();
  const interests=readResearchRows();
  const sameInterests=JSON.stringify(interests)===JSON.stringify(pref.researchInterests);
  pref.researchInterests=interests;
  if(!sameInterests)researchTheme=pref.researchInterests.length?"My interests":"All papers";
  const activeHidden=!navigationPages().includes(page);
  const checks=[...$("sources").querySelectorAll("input")];if(checks.length)pref.disabled=checks.filter(n=>!n.checked).map(n=>n.dataset.publisher);
  applyTheme();writePrefs();closeAppDialog($("settingsDialog"));
  if(activeHidden)showPage("Latest");else{render();ensurePageResearch();persistReadingPosition();}
  initializeWelcome();loadCustomFeeds();toast("Preferences saved locally.");
}
function updatePrivacyStatus(){
  const list=$("statusList");list.replaceChildren();
  for(const s of data.sources){
    const status=data.feeds[s.id];const row=el("div","source-row");
    row.append(el("span","",s.name+" · "+s.section),el("span","status "+(status?.status==="ok"?"ok":""),status?.status==="ok"?status.count+" items":status?.status==="unavailable"?"Unavailable":"Pending"));list.append(row);
  }
  if(!list.children.length)list.append(el("div","source-row","Awaiting first feed update."));
}
function openPrivacy(){
  pausePreviewPreload();
  updatePrivacyStatus();
  showAppDialog($("privacyDialog"));
}
$("refresh").addEventListener("click",refreshCurrentPage);
$("welcomeStart").addEventListener("click",()=>completeWelcome(true));
$("welcomeResearch").addEventListener("change",syncWelcomeResearch);
$("welcomeTagAdd").addEventListener("click",()=>{addWelcomeTags();$("welcomeTagInput").focus();});
$("welcomeTagInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addWelcomeTags();}});
$("welcomeSkip").addEventListener("click",()=>completeWelcome(false));
$("addCustomTopic").addEventListener("click",()=>addCustomRow("topic"));
$("addCustomFeed").addEventListener("click",()=>addCustomRow("feed"));
$("exportPrefs").addEventListener("click",exportPreferences);
$("importPrefs").addEventListener("click",()=>$("importPrefsFile").click());
$("importPrefsFile").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";importPreferences(file);});
$("researchRefresh").addEventListener("click",()=>loadResearch(true));
$("researchSort").addEventListener("change",e=>{researchSort=e.target.value;limit=24;pendingTabView=null;render();persistReadingPosition();});
$("settings").addEventListener("click",openSettings);
wireWeightReordering($("weights"));
wireNavigationReordering($("navigation"));
for(const [input,button,add] of [["welcomeResearchInput","welcomeResearchAdd",addWelcomeResearchTags],["settingsResearchInput","addInterest",addSettingsResearchTags]]){
  $(button).addEventListener("click",()=>{add();$(input).focus();});
  $(input).addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();add();}});
}
$("starterInterests").addEventListener("click",()=>{if(!$("researchInterests").children.length||confirm("Replace research topics with the neuroscience starter set?"))setInterestRows(STARTER_RESEARCH);});
$("clearInterests").addEventListener("click",()=>{$("settingsResearchInput").value="";setInterestRows([]);});
$("aboutSettings").addEventListener("click",openPrivacy);
$("toggleTheme").addEventListener("click",toggleTheme);
window.matchMedia?.("(prefers-color-scheme: light)")?.addEventListener?.("change",syncThemeToggle);
$("closeSettings").addEventListener("click",()=>closeAppDialog($("settingsDialog")));
$("previewEnabled").addEventListener("change",()=>{$("previewPreload").disabled=!$("previewEnabled").checked;});
$("previewWorker").addEventListener("input",()=>$("previewWorker").setCustomValidity(""));
$("closePreview").addEventListener("click",()=>closeAppDialog($("previewDialog")));
$("previewCopy").addEventListener("click",copyPreviewLink);
$("showFigures").addEventListener("click",toggleResearchFigures);
for(const id of ["previewDialog","settingsDialog","privacyDialog","installDialog"])wireAppDialog($(id));
$("backToTop").addEventListener("click",jumpToTop);
window.addEventListener("scroll",()=>{updateTopButton();schedulePreviewPreload();scheduleReadingPositionSave();},{passive:true});
window.addEventListener("resize",schedulePreviewPreload,{passive:true});
document.addEventListener("visibilitychange",()=>{if(document.hidden){pausePreviewPreload();flushReadingPosition();}else schedulePreviewPreload();});
window.addEventListener("pagehide",flushReadingPosition);
$("closePrivacy").addEventListener("click",()=>closeAppDialog($("privacyDialog")));
$("saveSettings").addEventListener("click",saveSettings);
$("more").addEventListener("click",()=>{limit+=24;render();persistReadingPosition();});
$("search").addEventListener("input",e=>{query=e.target.value;limit=24;pendingTabView=null;render();persistReadingPosition();});
$("reset").addEventListener("click",resetLocalData);
try{history.scrollRestoration="manual";}catch{}
readLocalFeedCache();readReadingPosition();applyTheme();initializeWelcome();load().then(()=>{if($("privacyDialog").open)updatePrivacyStatus();});ensurePageResearch();loadCustomFeeds();revealActiveTab();
if(new URLSearchParams(location.search).get("about")==="1")openPrivacy();


