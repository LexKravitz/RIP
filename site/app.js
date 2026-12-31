"use strict";
const TOPICS = ["Science","Neuroscience","AI","Technology","DIY","Privacy","World","US","St. Louis"];
const NAV = [
  ["For you","✳"],["Latest","◷"],["Science","♧"],["Neuroscience","≋"],["AI","✦"],["Technology","⌘"],["DIY","⌑"],["Privacy","◈"],["World","◎"],["US","◉"],["St. Louis","⌂"],["Saved","☆"]
];
const DISPLAY = {"US":"U.S."};
const DESCRIPTIONS = {"For you":"Ranked by your interests, not your clicks.","Latest":"All stories in reverse chronological order.","Saved":"Stories you have explicitly bookmarked on this device.","St. Louis":"Local St. Louis news and Missouri coverage."};
const KEY = "newsreader.preferences.v1";
const DEFAULT = {weights:{Science:4,Neuroscience:4,AI:4,Technology:4,DIY:3,Privacy:2,World:2,US:2,"St. Louis":3},keywords:"",ignored:"",disabled:[],hidden:[],saved:{},theme:"system"};
const $ = id => document.getElementById(id);
const el = (tag, cls, txt) => {
  const n=document.createElement(tag); if(cls) n.className=cls; if(txt!==undefined) n.textContent=txt; return n;
};
const cloneDefault = () => JSON.parse(JSON.stringify(DEFAULT));
function readPrefs(){
  try {
    const p=JSON.parse(localStorage.getItem(KEY)); if(!p||typeof p!=="object") return cloneDefault();
    const result=cloneDefault();
    for(const t of TOPICS) if(Number.isFinite(p.weights?.[t])) result.weights[t]=Math.max(0,Math.min(5,Math.round(p.weights[t])));
    for(const k of ["keywords","ignored"]) if(typeof p[k]==="string") result[k]=p[k].slice(0,1000);
    for(const k of ["disabled","hidden"]) if(Array.isArray(p[k])) result[k]=p[k].filter(x=>typeof x==="string").slice(-1500);
    if(p.saved&&typeof p.saved==="object"&&!Array.isArray(p.saved)) {
      for(const item of Object.values(p.saved).slice(-500)) {const a=normalizeArticle(item); if(a) result.saved[a.id]=a;}
    }
    if(["system","light","dark"].includes(p.theme)) result.theme=p.theme;
    return result;
  } catch {return cloneDefault();}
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
function normalizeArticle(a){
  if(!a || typeof a.id!=="string" || !/^[A-Za-z0-9_-]{1,80}$/.test(a.id) || typeof a.title!=="string" || typeof a.source!=="string") return null;
  const url=cleanLink(a.url); if(!url || !Number.isFinite(Date.parse(a.publishedAt))) return null;
  return {id:a.id,title:a.title.slice(0,240),source:a.source.slice(0,100),summary:typeof a.summary==="string"?a.summary.slice(0,300):"",url,publishedAt:a.publishedAt,topics:Array.isArray(a.topics)?a.topics.filter(t=>TOPICS.includes(t)):[],feedId:typeof a.feedId==="string"?a.feedId:""};
}
let pref=readPrefs(), page="For you", query="", limit=24;
let data={articles:[],sources:[],feeds:{},generatedAt:null}, loading=true, error="", toastTimer;
function writePrefs(){
  try {localStorage.setItem(KEY,JSON.stringify(pref));}
  catch {toast("Storage is unavailable. Changes will last only until this tab closes.");}
}
function toast(text, action=null){
  clearTimeout(toastTimer);const t=$("toast");t.replaceChildren(el("span","",text));
  if(action){const b=el("button","",action.label);b.addEventListener("click",()=>{action.run();t.hidden=true;});t.append(b);}
  t.hidden=false;toastTimer=setTimeout(()=>{t.hidden=true;},5000);
}
function applyTheme(){if(pref.theme==="system") document.documentElement.removeAttribute("data-theme");else document.documentElement.dataset.theme=pref.theme;}
function terms(text){return [...new Set(text.split(",").map(t=>t.trim().toLowerCase()).filter(Boolean))].slice(0,60);}
function hay(a){return (a.title+" "+a.summary+" "+a.topics.join(" ")+" "+a.source).toLowerCase();}
function age(a){return Math.max(0,(Date.now()-Date.parse(a.publishedAt))/3600000);}
function relativeDate(s){
  if(!s) return "not yet updated";
  const hours=Math.max(0,(Date.now()-Date.parse(s))/3600000);
  if(!Number.isFinite(hours)) return "unknown";
  if(hours<1) return "just now"; if(hours<24) return Math.floor(hours)+"h ago";
  if(hours<168) return Math.floor(hours/24)+"d ago";
  return new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric"}).format(new Date(s));
}
function hits(a,list){const h=hay(a);return list.filter(t=>h.includes(t));}
function score(a){
  const matched=hits(a,terms(pref.keywords));
  const high=Math.max(0,...a.topics.map(t=>pref.weights[t]||0));
  return high*9+Math.min(30,matched.length*12)+18*Math.exp(-age(a)/36);
}
function reason(a){
  const match=hits(a,terms(pref.keywords))[0];if(match)return "Matches "+match;
  const ranked=[...a.topics].sort((x,y)=>(pref.weights[y]||0)-(pref.weights[x]||0));
  return ranked.length && pref.weights[ranked[0]]>0 ? "Interest: "+(DISPLAY[ranked[0]]||ranked[0]):"Recent story";
}
function rankDiverse(list){
  const pool=[...list].sort((a,b)=>score(b)-score(a)), out=[];
  // Soft diversity penalty across the previous six stories.
  while(pool.length){
    let best=0,bestScore=-Infinity;
    for(let i=0;i<Math.min(pool.length,60);i++){
      const a=pool[i], recent=out.slice(-6);
      const penalty=recent.filter(x=>x.source===a.source).length*7 + recent.filter(x=>x.topics[0]===a.topics[0]).length*1.3;
      const s=score(a)-penalty;if(s>bestScore){bestScore=s;best=i;}
    }
    out.push(pool.splice(best,1)[0]);
  }
  return out;
}
const STOP = new Set("the a an to of in is for on and or as by with from at new after are be has have it that this says says will about why how what who over into more its".split(" "));
function titleTokens(s){return new Set(s.toLowerCase().replace(/[^a-z0-9]+/g," ").split(" ").filter(t=>t.length>2&&!STOP.has(t)));}
function similar(a,b){
  if(a.source===b.source || Math.abs(Date.parse(a.publishedAt)-Date.parse(b.publishedAt))>172800000) return false;
  const ta=titleTokens(a.title),tb=titleTokens(b.title);
  const common=[...ta].filter(x=>tb.has(x)).length;
  const union=ta.size+tb.size-common;
  return common>=4 && union>0 && common/union>=.64;
}
function clusters(articles){
  const groups=[];
  for(const a of articles){
    const g=groups.find(g=>similar(g.primary,a));
    if(g)g.other.push(a);else groups.push({primary:a,other:[]});
  }
  return groups;
}
function filtered(){
  const src=page==="Saved"?Object.values(pref.saved):data.articles;
  const excluded=terms(pref.ignored),q=query.trim().toLowerCase();
  let list=src.filter(a=>page==="Saved"||(!pref.hidden.includes(a.id)&&!pref.disabled.includes(a.source)&&!hits(a,excluded).length));
  if(page==="For you") list=list.filter(a=>a.topics.some(t=>pref.weights[t]>0)||hits(a,terms(pref.keywords)).length);
  else if(TOPICS.includes(page)) list=list.filter(a=>a.topics.includes(page));
  if(q)list=list.filter(a=>hay(a).includes(q));
  return page==="For you"?rankDiverse(list):[...list].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
}
function link(a,label,cls){
  const anchor=el("a",cls,label);anchor.href=a.url;anchor.target="_blank";anchor.rel="noopener noreferrer";anchor.referrerPolicy="no-referrer";return anchor;
}
function action(label,symbol,run,pressed=false){
  const b=el("button",pressed?"action saved":"action");b.type="button";b.setAttribute("aria-label",label);b.title=label;
  b.append(el("span","",symbol),el("span","action-label",label));
  b.addEventListener("click",run);return b;
}
function bookmark(a){
  if(pref.saved[a.id]){delete pref.saved[a.id];toast("Bookmark removed.");}
  else{pref.saved[a.id]=a;toast("Story saved on this device.");}
  writePrefs();render();
}
function hide(a){
  if(!pref.hidden.includes(a.id))pref.hidden.push(a.id);
  writePrefs();render();toast("Story dismissed.",{label:"Undo",run:()=>{pref.hidden=pref.hidden.filter(x=>x!==a.id);writePrefs();render();}});
}
function story(group,index){
  const a=group.primary;
  const card=el("article", "story"+(index===0&&page==="For you"?" featured":""));
  const meta=el("div","meta");meta.append(el("span","source",a.source),el("span","dot","·"),el("time","",relativeDate(a.publishedAt)));
  meta.querySelector("time").dateTime=a.publishedAt;
  for(const t of a.topics.slice(0,3))meta.append(el("span","topic",DISPLAY[t]||t));
  card.append(meta);
  const h=el("h2");h.append(link(a,a.title,"headline"));card.append(h);
  if(a.summary)card.append(el("p","summary",a.summary));
  const footer=el("div","story-bottom");footer.append(link(a,"Read article ↗","read-link"));
  if(page==="For you") footer.append(el("span","reason",reason(a)));
  const actions=el("div","story-actions");
  const saved=!!pref.saved[a.id];
  actions.append(action(saved?"Saved":"Save",saved?"★":"☆",()=>bookmark(a),saved));
  if(page!=="Saved") actions.append(action("Hide","×",()=>hide(a)));
  footer.append(actions);card.append(footer);
  if(group.other.length){
    const detail=el("details","coverage"), summaries=[...new Set(group.other.map(x=>x.source))];
    detail.append(el("summary","", "Similar coverage · "+summaries.join(", ")));
    const ul=el("ul");for(const b of group.other){const li=el("li");li.append(link(b,b.source+": "+b.title+" ↗",""));ul.append(li);} detail.append(ul);card.append(detail);
  }
  return card;
}
function showPage(t){
  page=t;limit=24;query="";$("search").value="";render();
  window.scrollTo({top:0,behavior:"instant"});
  const selected=$("navigation").querySelector(".active");if(selected)selected.scrollIntoView({block:"nearest",inline:"nearest"});
}
function renderNav(){
  const nav=$("navigation");nav.replaceChildren();
  for(const [name,icon] of NAV){
    if(name==="Science"||name==="Saved")nav.append(el("div","nav-rule"));
    const b=el("button","nav-btn"+(page===name?" active":""));
    b.type="button";b.append(el("span","nav-icon",icon),el("span","",DISPLAY[name]||name));
    b.firstChild.setAttribute("aria-hidden","true");if(page===name)b.setAttribute("aria-current","page");b.addEventListener("click",()=>showPage(name));nav.append(b);
  }
}
function renderOverview(){
  const view=$("interestOverview");view.replaceChildren();
  const active=[...TOPICS].sort((a,b)=>pref.weights[b]-pref.weights[a]).filter(t=>pref.weights[t]>0).slice(0,6);
  for(const t of active){const row=el("div","interest-row"), dots=el("span","interest-dots");dots.setAttribute("aria-label",pref.weights[t]+" of 5");for(let i=0;i<5;i++)dots.append(el("i",i<pref.weights[t]?"on":""));row.append(el("span","",DISPLAY[t]||t),dots);view.append(row);}
  if(!active.length)view.append(el("p","","No topics prioritized."));
}
function render(){
  $("today").textContent=new Intl.DateTimeFormat(undefined,{weekday:"long",month:"long",day:"numeric"}).format(new Date());
  $("pageTitle").textContent=DISPLAY[page]||page;
  $("pageSubtitle").textContent=DESCRIPTIONS[page]||"Latest stories in this topic.";
  renderNav();renderOverview();
  const list=filtered(), groups=page==="Saved"?list.map(a=>({primary:a,other:[]})):clusters(list);
  const publishers=new Set(data.sources.map(s=>s.name)), active=new Set(data.sources.filter(s=>!pref.disabled.includes(s.name)).map(s=>s.name));
  $("sourceCount").textContent=publishers.size?active.size+" enabled publishers":"Public RSS feeds";
  $("feedStatus").textContent=loading?"Loading headlines…":error?error:
    (page==="Saved"?list.length+" saved":groups.length+" stories · Updated "+relativeDate(data.generatedAt));
  const feed=$("feed");feed.replaceChildren();
  if(groups.length) groups.slice(0,limit).forEach((g,i)=>feed.append(story(g,i)));
  else{
    const empty=el("div","empty");
    const message=loading?["Checking the news…","One moment."]:page==="Saved"?["Nothing saved yet","Use Save on any story to keep it here."]:!data.articles.length?["The first news update is pending","The scheduled collector will fill this reader as soon as the first feed snapshot is published."]:["No matching stories","Try another section or adjust your filters."];
    empty.append(el("h2","",message[0]),el("p","",message[1]));
    if(!loading&&page!=="Saved"&&data.articles.length){const b=el("button","primary","Edit preferences");b.addEventListener("click",openSettings);empty.append(b);}
    feed.append(empty);
  }
  $("more").hidden=groups.length<=limit;
}
async function load(){
  loading=true;error="";$("refresh").disabled=true;render();
  try {
    const r=await fetch("./feed.json",{cache:"no-cache",credentials:"omit",referrerPolicy:"no-referrer"});
    if(!r.ok)throw new Error("Unable to load feed");
    const d=await r.json();if(d.schemaVersion!==1||!Array.isArray(d.articles))throw new Error("Unsupported feed");
    data={...d,articles:d.articles.map(normalizeArticle).filter(Boolean),sources:Array.isArray(d.sources)?d.sources.filter(s=>s&&typeof s.name==="string"):[],feeds:d.feeds||{}};
  } catch(e){error="Could not refresh headlines. Try again shortly.";}
  finally{loading=false;$("refresh").disabled=false;render();}
}
function openSettings(){
  const weights=$("weights");weights.replaceChildren();
  for(const t of TOPICS){
    const row=el("div","weight-row"),lab=el("label","",DISPLAY[t]||t),input=el("input"),o=el("output","",pref.weights[t]);
    const id="weight-"+t.replace(/\W+/g,"-");lab.htmlFor=id;input.type="range";input.min="0";input.max="5";input.step="1";input.value=pref.weights[t];input.id=id;input.dataset.topic=t;o.htmlFor=id;input.addEventListener("input",()=>{o.value=input.value;});row.append(lab,input,o);weights.append(row);
  }
  $("keywords").value=pref.keywords;$("ignored").value=pref.ignored;$("theme").value=pref.theme;
  const source=$("sources");source.replaceChildren();
  for(const name of [...new Set(data.sources.map(s=>s.name))].sort()){
    const row=el("label","source-row"),c=el("input");c.type="checkbox";c.checked=!pref.disabled.includes(name);c.dataset.publisher=name;row.append(el("span","",name),c);source.append(row);
  }
  if(!source.children.length)source.append(el("div","source-row","Publisher list will appear with the first feed update."));
  $("settingsDialog").showModal();
}
function saveSettings(){
  for(const n of $("weights").querySelectorAll("input"))pref.weights[n.dataset.topic]=Number(n.value);
  pref.keywords=$("keywords").value.slice(0,1000);pref.ignored=$("ignored").value.slice(0,1000);pref.theme=$("theme").value;
  const checks=[...$("sources").querySelectorAll("input")];if(checks.length)pref.disabled=checks.filter(n=>!n.checked).map(n=>n.dataset.publisher);
  applyTheme();writePrefs();$("settingsDialog").close();limit=24;render();toast("Preferences saved locally.");
}
function openPrivacy(){
  const list=$("statusList");list.replaceChildren();
  for(const s of data.sources){
    const status=data.feeds[s.id];const row=el("div","source-row");
    row.append(el("span","",s.name+" · "+s.section),el("span","status "+(status?.status==="ok"?"ok":""),status?.status==="ok"?status.count+" items":status?.status==="unavailable"?"Unavailable":"Pending"));list.append(row);
  }
  if(!list.children.length)list.append(el("div","source-row","Awaiting first feed update."));
  $("privacyDialog").showModal();
}
$("refresh").addEventListener("click",load);
for(const id of ["settings","tune","editInterests"])$(id).addEventListener("click",openSettings);
for(const id of ["about","learnPrivacy"])$(id).addEventListener("click",openPrivacy);
$("closeSettings").addEventListener("click",()=>$("settingsDialog").close());
$("closePrivacy").addEventListener("click",()=>$("privacyDialog").close());
$("saveSettings").addEventListener("click",saveSettings);
$("more").addEventListener("click",()=>{limit+=24;render();});
$("search").addEventListener("input",e=>{query=e.target.value;limit=24;render();});
$("reset").addEventListener("click",()=>{if(confirm("Reset all preferences, saved stories and dismissals on this device?")){pref=cloneDefault();writePrefs();applyTheme();$("settingsDialog").close();render();toast("Local data reset.");}});
applyTheme();load();
