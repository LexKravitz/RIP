"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const full=fs.readFileSync(require("node:path").join(__dirname,"../site/app.js"),"utf8");
// Load pure browser logic without starting the UI.
const code=full.slice(0, full.indexOf('$("refresh").addEventListener'));
function run(source,fresh=false){
  const store=new Map();
  if(!fresh)store.set("newsreader.preferences.v1",JSON.stringify({theme:"dark",hiddenTabs:[]}));
  const context=vm.createContext({URL,Date,Intl,console,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
  vm.runInContext(code,context);
  return vm.runInContext(source,context);
}
test("unsafe links and tracking params are rejected",()=>{
  assert.equal(run('cleanLink("javascript:alert(1)")'),null);
  assert.equal(run('cleanLink("https://example.com/a?utm_source=test&x=2#frag")'),"https://example.com/a?x=2");
});
test("Latest is the default and sorts solely by date, not interest or keyword rank",()=>{
  assert.equal(run(`pref.weights.AI=5;pref.weights.World=1;pref.keywords="dopamine";
    const base={summary:"",source:"X"};
    data.articles=[{...base,id:"old",title:"dopamine AI",topics:["AI"],publishedAt:"2026-12-29"},{...base,id:"new",title:"World news",topics:["World"],publishedAt:"2026-12-30"}];
    page==="Latest"&&filtered().map(a=>a.id).join("|")==="new|old"`),true);
});
test("topic and keyword tabs remain explicit chronological filters",()=>{
  assert.equal(run(`const base={summary:"",source:"X",topics:["Science"]};
    data.articles=[{...base,id:"old",title:"dopamine study",publishedAt:"2026-12-28"},{...base,id:"new",title:"dopamine in mice",publishedAt:"2026-12-30"},{...base,id:"other",title:"World news",topics:["World"],publishedAt:"2026-12-31"}];
    pref.keywords="dopamine";page="My keywords";const keywords=filtered().map(a=>a.id).join("|");
    page="Science";keywords==="new|old"&&filtered().map(a=>a.id).join("|")==="new|old"`),true);
});
test("hidden and disabled stories disappear, saved stories remain",()=>{
  assert.equal(run(`const base={publishedAt:new Date().toISOString(),summary:"",topics:["Science"],title:"News"};
  const a={...base,id:"a",source:"A"}, b={...base,id:"b",source:"B"},c={...base,id:"c",source:"C"};
  data.articles=[a,b,c];pref.hidden=["a"];pref.disabled=["B"];page="Latest";
  filtered().length===1 && filtered()[0].id==="c"`),true);
});
test("similar titles are clustered across publishers",()=>{
  assert.equal(run(`const base={publishedAt:new Date().toISOString(),title:"Researchers reveal new brain circuit in mice"};
  clusters([{...base,source:"A"},{...base,source:"B"}]).length`),1);
});
test("indexed similar coverage exactly matches the previous first-match grouping",()=>{
  assert.equal(run(`const articles=Array.from({length:160},(_,i)=>({
    id:String(i),source:("ABCD")[i%4],publishedAt:new Date(Date.UTC(2026,11,31)-(i%7)*86400000).toISOString(),
    title:["Researchers reveal brain circuit in mice today","Researchers reveal brain circuit in mice","Researchers map circuits in mice and rats","World leaders discuss new climate agreement","World leaders discuss climate agreement today"][i%5]
  }));
  const old=[];for(const a of articles){const g=old.find(x=>similar(x.primary,a));if(g)g.other.push(a);else old.push({primary:a,other:[]});}
  JSON.stringify(clusters(articles))===JSON.stringify(old)`),true);
});
test("indexed paper prefix matching preserves exact, prefix and AND behavior",()=>{
  assert.equal(run(`const p={title:"Dopaminergic cell synthesis",authors:"Álex Smith",journal:"Neuroscience",summary:"",terms:["striatum","feeding-related","α-synuclein"]};
    ["dopam","smi","smith","striat","feed smith","Álex","α-syn","neuro","neuroscience","DOPAMINERGIC","in","neuro feeding"].every(q=>{
      const words=new Set([...paperTokens(p.title+" "+p.authors+" "+p.journal+" "+p.summary),...p.terms]);
      return paperMatches(p,q)===paperTokens(q).every(t=>words.has(t)||(t.length>=4&&[...words].some(w=>w.startsWith(t))));
    })`),true);
});
test("dark is default and legacy system defaults migrate",()=>{
  assert.equal(run('pref.theme'),"dark");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"system"}));readPrefs().theme'),"dark");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"light"}));readPrefs().theme'),"light");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"system",themeVersion:2}));readPrefs().theme'),"system");
});
test("compact theme icon switches and persists immediately without submitting other settings",()=>{
  assert.equal(run(`const icon={textContent:""},btn={title:"",attrs:{},querySelector:()=>icon,setAttribute(k,v){this.attrs[k]=v;}};
  globalThis.document={documentElement:{dataset:{}},getElementById:()=>btn};
  applyTheme();const initial=icon.textContent==="☀︎"&&btn.attrs["aria-label"]==="Switch to light mode";
  toggleTheme();const light=pref.theme==="light"&&document.documentElement.dataset.theme==="light"&&readPrefs().theme==="light"&&icon.textContent==="☾"&&btn.title==="Switch to dark mode";
  toggleTheme();initial&&light&&pref.theme==="dark"&&readPrefs().theme==="dark"&&document.documentElement.dataset.theme==="dark"`),true);
});
test("older system theme preference switches from the current system appearance",()=>{
  assert.equal(run(`const btn={querySelector:()=>({}),setAttribute(){}};
  globalThis.document={documentElement:{dataset:{}},getElementById:()=>btn};
  globalThis.window={matchMedia:()=>({matches:true})};pref.theme="system";applyTheme();
  const system=effectiveTheme()==="light"&&document.documentElement.dataset.theme==="system";
  toggleTheme();system&&pref.theme==="dark"&&readPrefs().theme==="dark"`),true);
});
test("research searches abstract terms and authors with AND matching",()=>{
  assert.equal(run(`const p={title:"Feeding in mice",authors:"A Smith",journal:"Journal",summary:"Circuit selectivity",terms:["dopamine","striatum"]};paperMatches(p,"dopamine smith")&&!paperMatches(p,"dopamine humans")`),true);
});
test("research intersection respects locally configured topics",()=>{
  assert.equal(run(`pref.researchInterests=[{name:"Circuits",keywords:"dopamine"},{name:"Food",keywords:"feeding"}];
  const base={publishedAt:new Date().toISOString(),title:"Study",authors:"",journal:"",summary:"",terms:[],citedBy:0};
  research.papers=[{...base,id:"A",terms:["dopamine","feeding"]},{...base,id:"B",terms:["dopamine"]}];
  researchTheme="Intersection";paperResults().length===1&&paperResults()[0].id==="A"`),true);
});
test("custom research preferences persist locally and clearing stays cleared",()=>{
  assert.equal(run(`localStorage.setItem(KEY,JSON.stringify({researchInterests:[{name:"Ecology",keywords:"forest, biodiversity"}]}));pref=readPrefs();pref.researchInterests[0].name`),"Ecology");
  assert.equal(run(`localStorage.setItem(KEY,JSON.stringify({researchInterests:[]}));readPrefs().researchInterests.length`),0);
});
test("custom topic aliases work and topic cache updates on edit",()=>{
  assert.equal(run(`const p={title:"Forest dynamics",authors:"",journal:"",summary:"",terms:["biodiversity"],citedBy:0};
  pref.researchInterests=[{name:"Ecology",keywords:"trees, biodiversity"}];
  const before=researchFilter(p,"interest:0");pref.researchInterests=[{name:"Robots",keywords:"robotics"}];
  before&&!researchFilter(p,"interest:0")&&researchFilter(p,"All papers")`),true);
});
test("news My keywords uses the same local preferences",()=>{
  assert.equal(run(`pref.keywords="climate";page="My keywords";
  const base={publishedAt:new Date().toISOString(),summary:"",topics:["World"],source:"A"};
  data.articles=[{...base,id:"a",title:"Climate news"},{...base,id:"b",title:"Other news"}];filtered().length===1&&filtered()[0].id==="a"`),true);
});
test("research result links require a valid PMC identifier",()=>{
  assert.equal(run(`normalizePaper({id:"paper-pmc123",pmcid:"PMC123",title:"An open paper",publishedAt:"2026-01-01"}).url`),"https://pmc.ncbi.nlm.nih.gov/articles/PMC123/");
  assert.equal(run(`normalizePaper({id:"paper-pmc123",pmcid:"bad",title:"An open paper",publishedAt:"2026-01-01"})`),null);
});
test("zero-weight topics disappear from navigation while fixed tabs remain",()=>{
  assert.equal(run(`for(const t of TOPICS)pref.weights[t]=0;
    pref.weights.Neuroscience=4;pref.weights.DIY=3;
    navigationPages().join("|")`),"Latest|Research|Neuroscience|DIY|Saved");
  assert.equal(run(`for(const t of TOPICS)pref.weights[t]=0;
    pref.keywords="dopamine";navigationPages().join("|")`),"Latest|Research|My keywords|Saved");
});
test("topic order persists and retains hidden topics for future re-enabling",()=>{
  assert.equal(run(`pref.topicOrder=moveTopic(pref.topicOrder,"St. Louis",0);
    pref.topicOrder=moveTopic(pref.topicOrder,"DIY",1);
    pref.weights["St. Louis"]=0;writePrefs();pref=readPrefs();
    const hidden=visibleNewsTopics().includes("St. Louis");
    pref.weights["St. Louis"]=2;!hidden&&visibleNewsTopics().slice(0,2).join("|")==="St. Louis|DIY"`),true);
});
test("legacy and malformed topic order is repaired without losing any topic",()=>{
  assert.equal(run(`localStorage.setItem(KEY,JSON.stringify({topicOrder:["AI","AI","not a topic","DIY"]}));
    const p=readPrefs();p.topicOrder.slice(0,2).join("|")==="AI|DIY"&&p.topicOrder.length===TOPICS.length&&TOPICS.every(t=>p.topicOrder.includes(t))`),true);
  assert.equal(run('readPrefs().topicOrder.join("|")===TOPICS.join("|")'),true);
});
test("Latest combines visible topic and keyword tabs, while explicit excludes still work",()=>{
  assert.equal(run(`for(const t of TOPICS) pref.weights[t]=0;
    pref.weights.Neuroscience=4;pref.keywords="dopamine";
    const base={publishedAt:"2026-12-30",summary:"",source:"X",title:"News"};
    data.articles=[{...base,id:"a",topics:["Science"]},{...base,id:"b",topics:["Science","Neuroscience"]},{...base,id:"c",topics:["AI"],title:"dopamine"}];
    const latest=filtered().length;page="Neuroscience";const neuroscience=filtered().map(a=>a.id).join("|");
    page="Latest";pref.ignored="dopamine";latest===2&&neuroscience==="b"&&filtered().map(a=>a.id).join("|")==="b"`),true);
});
test("Latest mixes enabled news, keyword matches and matching papers by date, once each",()=>{
  assert.equal(run(`for(const t of TOPICS)pref.weights[t]=0;
    pref.weights.Science=1;pref.weights.Neuroscience=1;pref.keywords="robotics";
    pref.researchInterests=[{name:"Dopamine",keywords:"dopamine"},{name:"Feeding",keywords:"feeding"}];
    const n={summary:"",source:"X",title:"News"};
    const a={...n,id:"a",topics:["Science","Neuroscience"],publishedAt:"2026-12-30"};
    const b={...n,id:"b",title:"robotics",topics:["AI"],publishedAt:"2026-12-28"};
    const c={...n,id:"c",topics:["AI"],publishedAt:"2026-12-31"};
    const hidden={...n,id:"hidden",topics:["Science"],publishedAt:"2026-12-31"};
    const disabled={...n,id:"disabled",source:"Blocked",topics:["Science"],publishedAt:"2026-12-31"};
    data.articles=[a,b,c,a,hidden,disabled];pref.hidden=["hidden","dismissed"];pref.disabled=["Blocked"];
    const p={authors:"",journal:"Journal",summary:"",terms:[],citedBy:0};
    research.papers=[{...p,id:"new-paper",title:"Feeding",publishedAt:"2026-12-31"},{...p,id:"old-paper",title:"Dopamine",publishedAt:"2026-12-29",citedBy:9999},{...p,id:"unrelated",title:"Volcano",publishedAt:"2026-12-31"},{...p,id:"dismissed",title:"Feeding",publishedAt:"2026-12-31"}];
    pref.saved={saved:{...n,id:"saved",topics:["Science"],publishedAt:"2026-12-31"}};
    researchTheme="Intersection";researchSort="cited";
    const ids=()=>latestItems().map(x=>x.article.id).join("|");
    const mixed=ids()==="new-paper|a|old-paper|b";
    pref.hiddenTabs=["Research","My keywords"];const onlyNews=ids()==="a";
    pref.hiddenTabs=[];pref.researchInterests=[];const broad=ids()==="new-paper|unrelated|a|old-paper|b";
    query="feeding";mixed&&onlyNews&&broad&&ids()==="new-paper"`),true);
});
test("Latest refresh updates both shared snapshots only when Research is visible",async()=>{
  const result=run(`const calls=[];load=async()=>calls.push("news");loadResearch=async(force)=>calls.push(force?"research refresh":"research cached");
    (async()=>{await ensurePageResearch();await refreshCurrentPage();pref.hiddenTabs=["Research"];await ensurePageResearch();await refreshCurrentPage();return calls.join("|");})()`);
  assert.equal(await result,"research cached|news|research refresh|news");
});
test("unchanged timeline reuses sorted results; query, preferences, dismissals and snapshots invalidate it",()=>{
  assert.equal(run(`const base={summary:"",source:"X",title:"Dopamine news",topics:["Science"],publishedAt:"2026-12-31"};
    data.articles=[{...base,id:"a"},{...base,id:"b",source:"Y"}];
    const first=latestItems(),list=filtered();limit+=24;pref.saved.a=data.articles[0];
    const reused=first===latestItems()&&list===filtered();
    query="absent";const empty=latestItems().length===0;
    query="";pref.disabled=["X"];const disabled=latestItems().map(x=>x.article.id).join("|")==="b";
    pref.hidden=["b"];const dismissed=latestItems().length===0;
    pref.disabled=[];pref.hidden=[];pref.weights.Science=0;const hiddenTopic=latestItems().length===0;
    pref.weights.Science=1;data.articles=[{...base,id:"c"}];const refreshed=latestItems()[0].article.id==="c";
    reused&&empty&&disabled&&dismissed&&hiddenTopic&&refreshed`),true);
});
test("topic filters and similar groups reuse results until the list changes",()=>{
  assert.equal(run(`data.articles=[{id:"a",title:"News",source:"A",summary:"",topics:["Science"],publishedAt:"2026-12-31"}];
    page="Science";const first=filtered(),groups=groupedNews(first);
    page="World";const world=filtered();page="Science";const again=filtered();
    pref.hidden.push("a");const after=filtered();
    first===again&&groups===groupedNews(again)&&world.length===0&&after.length===0&&after!==first`),true);
});
test("feed reconciliation preserves unchanged cards, appends only new ones, and updates save state in place",()=>{
  assert.equal(run(`let created=0;
    function makeCard(a){
      created++;const attrs={"aria-pressed":String(!!pref.saved[a.id])};
      const button={children:[{textContent:"☆"},{textContent:"Save"}],classList:{toggle(){}},getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v};
      const time={textContent:""};
      return {id:a.id,title:a.title,button,time,querySelector:s=>s==="time"?time:button};
    }
    story=g=>makeCard(g.primary);paperCard=p=>makeCard(p);
    const feed={children:[],replaceChildren(...nodes){this.children=nodes;},removeChild(n){this.children.splice(this.children.indexOf(n),1);},insertBefore(n,b){
      const old=this.children.indexOf(n);if(old>=0)this.children.splice(old,1);
      const at=b?this.children.indexOf(b):this.children.length;this.children.splice(at,0,n);}};
    const base={summary:"",source:"X",title:"News",topics:["Science"],publishedAt:"2026-12-31"};
    const a={...base,id:"a"},b={...base,id:"b"},c={...base,id:"c"};
    const row=article=>({kind:"news",article});
    reconcileFeed(feed,[row(a),row(b)]);const aNode=feed.children[0],bNode=feed.children[1];aNode.expanded=true;
    reconcileFeed(feed,[row({...a}),row({...b}),row(c)]);
    const append=created===3&&feed.children[0]===aNode&&feed.children[1]===bNode&&aNode.expanded;
    pref.saved.a=a;reconcileFeed(feed,[row(a),row(b),row(c)]);
    const saved=created===3&&feed.children[0]===aNode&&aNode.button.getAttribute("aria-pressed")==="true"&&aNode.button.children[1].textContent==="Saved";
    reconcileFeed(feed,[row(c),row(a)]);const reorder=created===3&&feed.children[1]===aNode&&feed.children.length===2;
    reconcileFeed(feed,[row(c),row({...a,title:"Updated headline"})]);const update=created===4&&feed.children[1]!==aNode&&feed.children[1].title==="Updated headline";
    append&&saved&&reorder&&update`),true);
});
test("feed reconciliation updates cards when related coverage changes and keeps papers separate from news",()=>{
  assert.equal(run(`let created=0;const make=a=>({id:a.id,querySelector:()=>null});
    story=g=>{created++;return make(g.primary)};paperCard=p=>{created++;return make(p)};
    const feed={children:[],replaceChildren(...n){this.children=n;},removeChild(n){this.children.splice(this.children.indexOf(n),1);},insertBefore(n,b){this.children.splice(b?this.children.indexOf(b):this.children.length,0,n);}};
    const a={id:"a",title:"Story",source:"X",summary:"",topics:["Science"],publishedAt:"2026-12-31"},b={...a,id:"b",source:"Y"};
    const row={kind:"news",group:{primary:a,other:[b]}};
    reconcileFeed(feed,[row]);const first=feed.children[0];
    reconcileFeed(feed,[{kind:"news",group:{primary:{...a},other:[{...b}]}}]);
    const same=created===1&&feed.children[0]===first;
    reconcileFeed(feed,[{kind:"news",group:{primary:a,other:[]}}]);const updated=created===2&&feed.children[0]!==first;
    const p={...a,authors:"",journal:"Journal",terms:["dopamine"],citedBy:0};
    reconcileFeed(feed,[{kind:"paper",article:p}]);const separate=created===3;
    pref.researchInterests=[{name:"Different interest",keywords:"dopamine"}];
    reconcileFeed(feed,[{kind:"paper",article:p}]);
    same&&updated&&separate&&created===4`),true);
});
test("research theme tab controls keep identity and scroll position on selection",()=>{
  assert.equal(run(`const themes={children:[],scrollLeft:83,replaceChildren(...nodes){this.children=nodes;}};
    function button(){const attrs={},classes=new Set();return {dataset:{},textContent:"",classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k);}},setAttribute(k,v){attrs[k]=v;},addEventListener(){},attrs,classes};}
    globalThis.document={getElementById:()=>themes,createElement:button};
    renderResearchThemes();const original=[...themes.children];
    researchTheme="All papers";renderResearchThemes();
    original.every((b,i)=>themes.children[i]===b)&&themes.scrollLeft===83&&themes.children[0].attrs["aria-pressed"]==="true"&&themes.children[1].attrs["aria-pressed"]==="false"`),true);
});
test("legacy preferences remove For you, restore Latest, and retain topic order and hidden topics",()=>{
  assert.equal(run(`localStorage.setItem(KEY,JSON.stringify({tabOrder:["For you","DIY","Latest","Research","Science"],topicOrder:["DIY","Science"],weights:{Science:0,DIY:3},hiddenTabs:["Latest","Research"],keywords:"dopamine"}));
    pref=readPrefs();
    !pref.tabOrder.includes("For you")&&navigationPages().slice(0,2).join("|")==="DIY|Latest"&&!navigationPages().includes("Science")&&!navigationPages().includes("Research")&&pref.keywords==="dopamine"&&hideNavigationTab(pref,"Latest")===null`),true);
});
test("reordering settings rows moves the DOM and updates accessible positions",()=>{
  assert.equal(run(`const rows=["Science","Neuroscience","AI","DIY"].map(t=>{
    const grip={setAttribute(k,v){this[k]=v;}};
    return {dataset:{topic:t},querySelector(){return grip;}};
  });
  const container={querySelectorAll(){return rows;},insertBefore(row,before){
    rows.splice(rows.indexOf(row),1);
    rows.splice(before?rows.indexOf(before):rows.length,0,row);
  }};
  for(const row of rows)Object.defineProperty(row,"nextSibling",{get(){return rows[rows.indexOf(row)+1]||null}});
  moveWeightRow(container,rows[0],2);
  moveWeightRow(container,rows[3],0);
  weightOrder(container).join("|")==="DIY|Neuroscience|AI|Science"&&rows[0].querySelector()["aria-label"]==="Reorder DIY, position 1 of 4"`),true);
});
test("direct tab ordering includes utility tabs and persists alongside topic order",()=>{
  assert.equal(run(`const visible=navigationPages();
    const reordered=moveTopic(moveTopic(visible,"Saved",1),"DIY",2);
    const ok=reorderVisibleTabs(pref,reordered);writePrefs();pref=readPrefs();
    ok&&navigationPages().join("|")===reordered.join("|")&&pref.topicOrder[0]==="DIY"`),true);
});
test("direct drag preserves hidden slots and rejects invalid orders",()=>{
  assert.equal(run(`pref.weights.Science=0;pref.hiddenTabs=["Research"];
    const start=navigationPages(),reordered=moveTopic(start,"DIY",1);
    const ok=reorderVisibleTabs(pref,reordered),invalid=reorderVisibleTabs(pref,["Latest","DIY"]);
    const unchanged=navigationPages().join("|")===reordered.join("|");
    pref.weights.Science=3;pref.hiddenTabs=[];
    ok&&!invalid&&unchanged&&navigationPages().includes("Research")&&navigationPages().includes("Science")`),true);
});
test("hiding a topic sets its weight to zero and undo restores its old weight",()=>{
  assert.equal(run(`pref.weights.DIY=3;const undo=hideNavigationTab(pref,"DIY");
    const hidden=pref.weights.DIY===0&&!navigationPages().includes("DIY");
    undo();hidden&&pref.weights.DIY===3&&navigationPages().includes("DIY")`),true);
});
test("utility tab closes persist without destroying research interests or keywords",()=>{
  assert.equal(run(`pref.keywords="dopamine";const undo=hideNavigationTab(pref,"Research");
    hideNavigationTab(pref,"My keywords");writePrefs();pref=readPrefs();
    !navigationPages().includes("Research")&&!navigationPages().includes("My keywords")&&pref.researchInterests.length===4&&pref.keywords==="dopamine"&&hideNavigationTab(pref,"Latest")===null&&navigationPages().includes("Latest")`),true);
});
test("settings topic reordering keeps utility tabs in their directly arranged slots",()=>{
  assert.equal(run(`const reordered=moveTopic(navigationPages(),"Saved",1);reorderVisibleTabs(pref,reordered);
    pref.topicOrder=moveTopic(pref.topicOrder,"DIY",0);pref.tabOrder=normalizeTabOrder(pref.tabOrder,pref.topicOrder);
    navigationPages()[1]==="Saved"&&navigationPages().filter(t=>TOPICS.includes(t))[0]==="DIY"`),true);
});


test("dismissals persist past 1500 IDs, and hide papers, news and saved copies",()=>{
  assert.equal(run(`const a={id:"news-one",title:"News",summary:"",source:"X",topics:["Science"],url:"https://example.com/story",publishedAt:"2026-12-31"};
    const p=normalizePaper({id:"paper-pmc123",pmcid:"PMC123",title:"Paper",publishedAt:"2026-12-31"});
    data.articles=[a];research.papers=[p];researchTheme="All papers";
    pref.hidden=Array.from({length:1700},(_,i)=>"old-"+i);
    pref.saved[a.id]=a;pref.saved[p.id]=asBookmark(p);
    const undoNews=dismissArticle(a),undoPaper=dismissArticle(p);
    page="Latest";const newsHidden=filtered().length===0;
    page="Saved";const savedHidden=filtered().length===0;
    const paperHidden=paperResults().length===0;
    undoPaper();const paperRestored=paperResults().length===1&&!!pref.saved[p.id];
    undoNews();page="Latest";const newsRestored=filtered().length===1&&!!pref.saved[a.id];
    dismissArticle(a);dismissArticle(p);writePrefs();pref=readPrefs();
    newsHidden&&savedHidden&&paperHidden&&paperRestored&&newsRestored&&pref.hidden.includes("old-0")&&pref.hidden.includes(a.id)&&pref.hidden.includes(p.id)&&pref.hidden.length===1702&&!pref.saved[a.id]&&!pref.saved[p.id]`),true);
});
test("existing saved but dismissed articles no longer reappear in Saved",()=>{
  assert.equal(run(`const a={id:"hidden",title:"News",source:"X",summary:"",topics:[],publishedAt:"2026-12-31"};
    pref.saved[a.id]=a;pref.hidden=[a.id];page="Saved";filtered().length`),0);
});
test("paper results reuse a cached sort and invalidate when filters or dismissals change",()=>{
  assert.equal(run(`const p=normalizePaper({id:"paper-pmc123",pmcid:"PMC123",title:"Dopamine",publishedAt:"2026-12-31"});
    research.papers=[p];researchTheme="All papers";const first=paperResults();
    const reused=paperResults()===first;const undo=dismissArticle(p);
    const hidden=paperResults().length===0;undo();const restored=paperResults().length===1;
    query="not a match";reused&&hidden&&restored&&paperResults().length===0`),true);
});

const researchURL="https://lexkravitz.github.io/RIP/research.json";
const snapshot=(id)=>({schemaVersion:1,indexVersion:3,generatedAt:"2026-12-31T12:00:00Z",papers:[{id:"paper-pmc"+id,pmcid:"PMC"+id,title:"Dopamine in mice",publishedAt:"2026-12-31"}]});
function researchContext(storage,fetcher,cached=true){
  const cache={match:async key=>storage.get(key)?.clone(),put:async(key,response)=>storage.set(key,response.clone())};
  const vmctx=vm.createContext({URL,Date,Intl,console,Response,location:{href:"https://lexkravitz.github.io/RIP/?install=1"},
    localStorage:{getItem:()=>null},caches:{open:async name=>{assert.equal(name,"newsreader-pwa-feeds-v1");if(!cached)throw Error("disabled");return cache;}},fetch:fetcher});
  vm.runInContext(code,vmctx);
  vm.runInContext("render=()=>{};researchTheme='All papers'",vmctx);
  return source=>vm.runInContext(source,vmctx);
}
test("news paints a cached snapshot before the network request finishes, then refreshes it",async()=>{
  const feedURL="https://lexkravitz.github.io/RIP/feed.json";
  const news=id=>({schemaVersion:1,generatedAt:"2026-12-31",articles:[{id,title:"Headline "+id,source:"A",url:"https://www.npr.org/"+id,topics:["Science"],publishedAt:"2026-12-31"}]});
  const stored=new Map([[feedURL,Response.json(news("old"))]]);let networkDone,networkStarted;
  const start=new Promise(resolve=>{networkStarted=resolve;});
  const execute=researchContext(stored,async(url,opts)=>{assert.equal(url,"./feed.json");assert.equal(opts.credentials,"omit");networkStarted();return new Promise(resolve=>{networkDone=resolve;});});
  const loading=execute("load()");await start;
  assert.equal(execute("data.articles[0].id"),"old");
  networkDone(Response.json(news("new")));await loading;
  assert.equal(execute("data.articles[0].id"),"new");
  assert.equal((await stored.get(feedURL).json()).articles[0].id,"new");
});
test("research downloads once, uses persistent Cache Storage after reload, and refresh only on request",async()=>{
  const stored=new Map();let calls=0;
  const fetcher=async(url,opts)=>{
    assert.equal(url,"./research.json");assert.equal(opts.credentials,"omit");assert.equal(opts.referrerPolicy,"no-referrer");
    return Response.json(snapshot(++calls));
  };
  let execute=researchContext(stored,fetcher);
  await execute("loadResearch()");assert.equal(calls,1);assert.ok(stored.has(researchURL));
  assert.equal(execute("research.papers[0].id"),"paper-pmc1");
  await execute("loadResearch()");assert.equal(calls,1);
  execute=researchContext(stored,fetcher);
  await execute("loadResearch()");assert.equal(calls,1);assert.equal(execute("researchFromCache"),true);
  execute("query='dopamine';paperResults()");assert.equal(calls,1);
  await execute("loadResearch(true)");assert.equal(calls,2);assert.equal(execute("research.papers[0].id"),"paper-pmc2");
  const later=researchContext(stored,fetcher);await later("loadResearch()");
  assert.equal(calls,2);assert.equal(later("research.papers[0].id"),"paper-pmc2");
});
test("invalid cache falls back to download; a failed refresh retains the last valid index",async()=>{
  const stored=new Map([[researchURL,Response.json({schemaVersion:999})]]);let calls=0;
  const execute=researchContext(stored,async()=>{if(++calls>1)throw Error("offline");return Response.json(snapshot(5));});
  await execute("loadResearch()");assert.equal(execute("research.papers[0].id"),"paper-pmc5");
  await execute("loadResearch(true)");assert.equal(execute("research.papers[0].id"),"paper-pmc5");
  assert.match(execute("researchError"),/Could not load/);
});
test("offline worker fallback retains the cached index and accurately identifies it",async()=>{
  const stored=new Map([[researchURL,Response.json(snapshot(7))]]);
  const execute=researchContext(stored,async()=>Response.json(snapshot(7),{headers:{"X-Untracked-Cached":"1"}}));
  await execute("loadResearch()");await execute("loadResearch(true)");
  assert.equal(execute("researchFromCache"),true);
  assert.match(execute("researchError"),/Could not refresh/);
  assert.equal(execute("research.papers[0].id"),"paper-pmc7");
});
test("research still loads and works in memory if browser cache is unavailable",async()=>{
  let calls=0;const execute=researchContext(new Map(),async()=>Response.json(snapshot(++calls)),false);
  await execute("loadResearch()");await execute("loadResearch()");
  assert.equal(calls,1);assert.equal(execute("research.papers[0].id"),"paper-pmc1");
});
test("touch swipe only accepts a deliberate horizontal left swipe",()=>{
  assert.equal(run('swipeIntent(-40,2)==="left"&&swipeIntent(-10,40)==="cancel"&&swipeIntent(40,2)==="cancel"&&swipeIntent(-3,4)==="pending"'),true);
  assert.equal(run('swipeDismissed(-100,5,350)&&!swipeDismissed(-40,5,350)&&!swipeDismissed(-100,90,350)&&!swipeDismissed(120,5,350)'),true);
});
function swipeHarness(){
  const listeners={},classes=new Set(),scheduled=[];
  const card={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},style:{setProperty(){},removeProperty(){}},
    addEventListener:(k,fn)=>listeners[k]=fn,setPointerCapture(){this.captured=true;},hasPointerCapture(){return !!this.captured;},releasePointerCapture(){this.captured=false;},getBoundingClientRect:()=>({width:350})};
  const target={closest:sel=>sel===".swipe-dismiss"?card:null};
  let hidden=0;
  const ctx=vm.createContext({URL,Date,Intl,console,localStorage:{getItem:()=>null},card,onDismiss:()=>hidden++,setTimeout:fn=>scheduled.push(fn)});
  vm.runInContext(code,ctx);vm.runInContext("wireSwipeDismiss(card,onDismiss)",ctx);
  const event=(name,x,y,options={})=>{
    const e={target,clientX:x,clientY:y,button:0,pointerId:1,isPrimary:true,pointerType:"touch",cancelable:true,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...options};
    listeners[name](e);return e;
  };
  return {event,card,classes,flush:()=>{while(scheduled.length)scheduled.shift()();},hidden:()=>hidden};
}
test("swipe gesture suppresses the synthesized headline click and dismisses the card once",()=>{
  const h=swipeHarness();
  h.event("pointerdown",220,100);h.event("pointermove",110,102);
  assert.ok(h.classes.has("swipe-dragging"));
  // Touch pointers can lose implicit capture on the headline when capture is
  // transferred to the card. That must not cancel the actual card's gesture.
  h.event("lostpointercapture",110,102);
  h.event("pointerup",100,104);
  assert.ok(h.classes.has("swipe-dismissed"));
  const click=h.event("click",100,104);assert.ok(click.prevented&&click.stopped);
  h.flush();assert.equal(h.hidden(),1);
});
test("vertical scrolling, right swipe, short swipe, mouse selection, nested controls and cancellation never dismiss",()=>{
  const h=swipeHarness();
  for(const [endX,endY,opts] of [[212,220,{}],[320,100,{}],[190,102,{}],[100,102,{pointerType:"mouse"}],[100,102,{target:{closest:()=>({})}}]]){
    h.event("pointerdown",220,100,opts);h.event("pointermove",endX,endY,opts);h.event("pointerup",endX,endY,opts);
  }
  h.event("pointerdown",220,100);h.event("pointermove",100,100);h.event("pointercancel",100,100);h.event("pointerup",100,100);
  h.flush();assert.equal(h.hidden(),0);assert.equal(h.classes.has("swipe-dismissed"),false);
});

function navHarness(){
  const navEvents={},windowEvents={},timers=new Map(),frames=new Map(),store=new Map();
  let nextId=1,items=[],scrollLeft=0,captures=0,scrollWrites=0,rebuilds=0;
  const cls=()=>{const values=new Set();return{add:k=>values.add(k),remove:k=>values.delete(k),contains:k=>values.has(k),toggle(k,on){if(on)values.add(k);else values.delete(k);}};};
  const nav={
    classList:cls(),addEventListener:(k,fn,options)=>navEvents[k]={fn,options},
    querySelectorAll:()=>items,insertBefore(item,before){
      items.splice(items.indexOf(item),1);items.splice(before?items.indexOf(before):items.length,0,item);
    },
    getBoundingClientRect:()=>({left:0,right:350}),setPointerCapture(){captures++;},hasPointerCapture(){return false;},
    replaceChildren(){rebuilds++;items=[];},append(item){items.push(item);}
  };
  Object.defineProperty(nav,"scrollLeft",{get:()=>scrollLeft,set:v=>{scrollLeft=v;scrollWrites++;}});
  const window={addEventListener:(k,fn,options)=>windowEvents[k]={fn,options}};
  function makeItem(name){
    const item={dataset:{page:name},classList:cls(),getBoundingClientRect(){const left=100*items.indexOf(this)-scrollLeft;return {left,width:100};},scrollIntoView(){}};
    const btn={attrs:{},closest:sel=>sel===".nav-item"?item:sel===".nav-btn"?btn:null,focus(){},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
    Object.defineProperty(item,"nextSibling",{get(){return items[items.indexOf(item)+1]||null}});
    item.querySelector=()=>btn;
    return item;
  }
  const ctx=vm.createContext({URL,Date,Intl,console,window,document:{getElementById:()=>nav},
    localStorage:{getItem:k=>store.get(k)||(k==="newsreader.preferences.v1"?JSON.stringify({theme:"dark",hiddenTabs:[]}):null),setItem:(k,v)=>store.set(k,v)},
    setTimeout:(fn,ms)=>{const id=nextId++;timers.set(id,{fn,ms});return id;},
    clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{const id=nextId++;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id)});
  vm.runInContext(code,ctx);
  items=Array.from(vm.runInContext("navigationPages()",ctx),makeItem);
  const evaluate=source=>vm.runInContext(source,ctx);
  evaluate("wireNavigationReordering($('navigation'))");
  const getTarget=()=>items[0].querySelector(".nav-btn");
  function touch(type,x,y,options={}){
    const finger={identifier:1,clientX:x,clientY:y};
    const e={target:getTarget(),changedTouches:[finger],touches:type==="touchend"||type==="touchcancel"?[]:[finger],cancelable:true,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...options};
    navEvents[type].fn(e);return e;
  }
  function pointer(type,x,y,options={}){
    const e={target:getTarget(),clientX:x,clientY:y,pointerType:"mouse",button:0,pointerId:1,isPrimary:true,cancelable:true,preventDefault(){this.prevented=true;},...options};
    (type==="pointerdown"?navEvents:windowEvents)[type].fn(e);return e;
  }
  function timer(){for(const [id,t] of [...timers]){timers.delete(id);assert.equal(t.ms,500);t.fn();}}
  return {nav,items:()=>items,touch,pointer,timer,evaluate,frames,store,getTarget,navEvents,names:()=>items.map(x=>x.dataset.page),captures:()=>captures,scrollWrites:()=>scrollWrites,rebuilds:()=>rebuilds,scroll(v){scrollLeft=v;navEvents.scroll.fn({});}};
}

test("navigation uses native horizontal touch scrolling instead of manually assigning scrollLeft",()=>{
  const h=navHarness(),before=h.names();
  h.pointer("pointerdown",50,10,{pointerType:"touch"});
  h.touch("touchstart",50,10);const move=h.touch("touchmove",10,12);
  assert.equal(move.prevented,undefined);assert.equal(h.scrollWrites(),0);assert.equal(h.captures(),0);
  h.timer();assert.equal(h.nav.classList.contains("is-reordering"),false);
  const end=h.touch("touchend",10,12);assert.equal(end.prevented,undefined);
  assert.deepEqual(h.names(),before);assert.equal(h.store.size,0);
  assert.equal(h.navEvents.touchstart.options.passive,true);
  assert.match(fs.readFileSync(require("node:path").join(__dirname,"../site/style.css"),"utf8"),/#navigation\{[^}]*overflow-x:auto[^}]*touch-action:auto/);
});
test("ordinary swipes from a gap or tab close button cannot activate reordering",()=>{
  const h=navHarness(),target={closest:()=>null};
  h.touch("touchstart",50,10,{target});h.timer();
  const move=h.touch("touchmove",10,10,{target});
  assert.equal(move.prevented,undefined);assert.equal(h.nav.classList.contains("is-reordering"),false);
});
test("a deliberate 500ms touch hold permits subsequent drag, persists order, and suppresses its click",()=>{
  const h=navHarness(),before=h.names();
  h.touch("touchstart",50,10);h.timer();assert.equal(h.nav.classList.contains("is-reordering"),true);
  assert.equal(h.frames.size,0,"holding alone must not move the bar");
  const move=h.touch("touchmove",255,10);assert.equal(move.prevented,true);
  assert.equal(h.captures(),0,"native touch events must not acquire pointer capture");
  assert.notDeepEqual(h.names(),before);
  const end=h.touch("touchend",255,10);assert.equal(end.prevented,true);
  assert.deepEqual(Array.from(h.evaluate("navigationPages()")),h.names());
  assert.equal(h.nav.classList.contains("is-reordering"),false);
  assert.equal(h.rebuilds(),0,"no replacement after a successful reorder");
  const click={detail:1,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};
  h.navEvents.click.fn(click);assert.equal(click.prevented,true);
  // The next normal swipe is entirely native.
  const writes=h.scrollWrites();h.touch("touchstart",250,10);assert.equal(h.touch("touchmove",110,12).prevented,undefined);h.touch("touchend",110,12);
  assert.equal(h.scrollWrites(),writes);
});
test("vertical movement, pinch, coasting and cancelled touches never trigger a tab reorder",()=>{
  for(const mode of ["vertical","pinch","coast","cancel"]){
    const h=navHarness(),before=h.names();
    h.touch("touchstart",50,10);
    if(mode==="vertical")h.touch("touchmove",51,40);
    if(mode==="pinch")h.touch("touchmove",51,10,{touches:[{identifier:1},{identifier:2}]});
    if(mode==="coast")h.scroll(15);
    if(mode==="cancel")h.touch("touchcancel",50,10);
    h.timer();assert.equal(h.nav.classList.contains("is-reordering"),false,mode);
    assert.deepEqual(h.names(),before);assert.equal(h.store.size,0);
  }
});
test("a noncancelable native touchmove after hold yields to browser scrolling",()=>{
  const h=navHarness(),before=h.names();
  h.touch("touchstart",50,10);h.timer();
  const e=h.touch("touchmove",250,10,{cancelable:false});
  assert.equal(e.prevented,undefined);assert.equal(h.nav.classList.contains("is-reordering"),false);
  assert.deepEqual(h.names(),before);assert.equal(h.store.size,0);
});
test("direct mouse drag and keyboard reorder remain supported",()=>{
  const h=navHarness(),before=h.names();
  h.pointer("pointerdown",50,10);h.pointer("pointermove",260,10);
  assert.equal(h.nav.classList.contains("is-reordering"),true);assert.equal(h.captures(),1);
  h.pointer("pointerup",260,10);
  assert.notDeepEqual(h.names(),before);
  assert.deepEqual(Array.from(h.evaluate("navigationPages()")),h.names());
  const prev=h.names();
  const e={target:h.getTarget(),altKey:true,key:"ArrowRight",preventDefault(){this.prevented=true;}};
  h.navEvents.keydown.fn(e);
  assert.equal(e.prevented,true);assert.notDeepEqual(h.names(),prev);
});
test("refresh and tab selection retain existing navigation DOM and native scroll position",()=>{
  const h=navHarness(),before=h.items(),names=h.names();
  h.scroll(125);
  h.evaluate("renderNav();page='Research';renderNav()");
  assert.equal(h.items(),before);assert.deepEqual(h.names(),names);assert.equal(h.rebuilds(),0);assert.equal(h.scrollWrites(),0);
  assert.equal(h.nav.scrollLeft,125);
  const active=h.items().find(item=>item.dataset.page==="Research");
  assert.equal(active.classList.contains("active"),true);assert.equal(active.querySelector().attrs["aria-current"],"page");
});

const viewHarness=`
  var y=0,scrollCalls=[],writes=0,rows={},heightFor={},topButton={hidden:true},search={value:""},nav={scrollLeft:0,querySelector:()=>null},feed={children:[]};
  var nodes={navigation:nav,feed,search,backToTop:topButton};
  globalThis.window={get scrollY(){return y;},scrollTo({top}){y=Math.max(0,Math.min(top,Math.max(0,limit*100-400)));scrollCalls.push(y);}};
  globalThis.document={querySelector:()=>({getBoundingClientRect:()=>({bottom:100})}),getElementById:id=>nodes[id]};
  function paintRows(){
    const ids=rows[page]||Array.from({length:100},(_,i)=>page+"-"+i);
    feed.children=ids.slice(0,limit).map((id,i)=>{
      const n={getBoundingClientRect(){const top=140+i*(heightFor[page]||100)-y;return {top,bottom:top+(heightFor[page]||100)};}};
      feedRowMeta.set(n,{key:id});return n;
    });
  }
  render=paintRows;ensurePageResearch=()=>{};loading=false;researchLoaded=true;paintRows();
`;
test("each tab remembers scroll position, search and loaded count independently",()=>{
  assert.equal(run(viewHarness+`
    limit=48;query="dopamine";y=3100;paintRows();
    showPage("Science");
    const firstVisit=y===0&&query===""&&limit===24&&topButton.hidden;
    limit=72;query="mice";y=4500;paintRows();
    showPage("Latest");
    const restoredLatest=y===3100&&query==="dopamine"&&search.value==="dopamine"&&limit===48&&!topButton.hidden;
    showPage("Science");
    firstVisit&&restoredLatest&&y===4500&&limit===72&&query==="mice"&&search.value==="mice"
  `),true);
});
test("restoration uses the same row when its position changes after a refresh",()=>{
  assert.equal(run(viewHarness+`
    y=800;showPage("Science");
    rows.Latest=["new-headline","another-headline",...Array.from({length:100},(_,i)=>"Latest-"+i)];
    showPage("Latest");
    y===1000
  `),true);
});
test("a removed anchor falls back to the previous pixel offset",()=>{
  assert.equal(run(viewHarness+`
    y=800;showPage("Science");
    rows.Latest=Array.from({length:100},(_,i)=>"replacement-"+i);
    showPage("Latest");y===800
  `),true);
});
test("top arrow scrolls only the active tab; first visit and repeated tab tap are stable",()=>{
  assert.equal(run(viewHarness+`
    y=900;updateTopButton();const visible=!topButton.hidden;
    showPage("Science");const newTop=y===0&&topButton.hidden;
    y=1200;showPage("Science");const sameTab=y===1200;
    jumpToTop();const jumped=y===0&&topButton.hidden;
    showPage("Latest");const latestPreserved=y===900;
    showPage("Science");visible&&newTop&&sameTab&&jumped&&latestPreserved&&y===0
  `),true);
});
test("revealing the selected tab scrolls only the horizontal navigation",()=>{
  assert.equal(run(viewHarness+`
    y=777;nav.scrollLeft=100;
    nav.getBoundingClientRect=()=>({left:0,right:300});
    nav.querySelector=()=>({getBoundingClientRect:()=>({left:270,right:370})});
    revealActiveTab();nav.scrollLeft===170&&y===777&&scrollCalls.length===0
  `),true);
});

test("local reading bookmarks survive reopening, including the active tab, queries and loaded counts",()=>{
  assert.equal(run(viewHarness+`
    limit=48;query="dopamine";y=1700;paintRows();showPage("Research");
    limit=72;query="feeding";researchTheme="interest:0";researchSort="newest";y=2200;paintRows();
    persistReadingPosition();
    const saved=JSON.parse(localStorage.getItem(VIEW_KEY));
    const savedCorrect=saved.page==="Research"&&saved.views.Latest.top===1700&&saved.views.Research.top===2200&&saved.views.Research.limit===72;
    tabViews.clear();page="Latest";query="";limit=24;y=0;researchTheme="My interests";researchSort="relevance";
    readReadingPosition();paintRows();
    const restoredFilters=page==="Research"&&query==="feeding"&&search.value==="feeding"&&limit===72&&researchTheme==="interest:0"&&researchSort==="newest";
    maybeRestoreReadingPosition();const restoredScroll=y===2200;
    showPage("Latest");savedCorrect&&restoredFilters&&restoredScroll&&y===1700&&limit===48&&query==="dopamine"
  `),true);
});
test("loading placeholders cannot overwrite the last known position before cached data arrives",()=>{
  assert.equal(run(viewHarness+`
    y=900;persistReadingPosition();tabViews.clear();y=0;loading=true;researchLoaded=false;
    readReadingPosition();maybeRestoreReadingPosition();persistReadingPosition();
    const preserved=y===0&&pendingTabView?.top===900&&JSON.parse(localStorage.getItem(VIEW_KEY)).views.Latest.top===900;
    loading=false;researchLoaded=true;paintRows();maybeRestoreReadingPosition();
    preserved&&y===900&&pendingTabView===null
  `),true);
});
test("locally saved story anchors restore after reopened feed receives new headlines",()=>{
  assert.equal(run(viewHarness+`
    rows.Latest=Array.from({length:100},(_,i)=>"news|story"+i+"|0");paintRows();y=800;persistReadingPosition();
    tabViews.clear();y=0;rows.Latest.unshift("news|newstory|0");
    readReadingPosition();paintRows();maybeRestoreReadingPosition();
    y===900
  `),true);
});
test("malformed or hidden-tab bookmarks are ignored; unreasonable values are bounded",()=>{
  assert.equal(run(viewHarness+`
    pref.weights.Science=0;
    localStorage.setItem(VIEW_KEY,JSON.stringify({page:"Science",views:{Science:{top:500},Latest:{top:-5,limit:999999,query:4,anchor:"https://example.test"},Unknown:{top:200}}}));
    readReadingPosition();
    page==="Latest"&&limit===5000&&query===""&&pendingTabView.top===0&&!pendingTabView.anchor&&!tabViews.has("Unknown")
  `),true);
});
test("storage failure leaves functional session-only tab state",()=>{
  assert.equal(run(viewHarness+`
    localStorage.getItem=()=>{throw Error("blocked")};
    localStorage.setItem=()=>{throw Error("blocked")};
    readReadingPosition();y=900;showPage("Science");showPage("Latest");y===900
  `),true);
});

test("fresh users see general news and no predefined neuroscience research or St. Louis feed",()=>{
  assert.equal(run(`!pref.onboarded&&pref.researchInterests.length===0&&!navigationPages().includes("Research")&&!navigationPages().includes("Neuroscience")&&!navigationPages().includes("St. Louis")&&["World","US","Science","Technology"].every(t=>navigationPages().includes(t))`,true),true);
});
test("previous users retain their existing news and neuroscience defaults without onboarding",()=>{
  assert.equal(run(`pref.onboarded&&pref.researchInterests.length===4&&navigationPages().includes("Research")&&navigationPages().includes("Neuroscience")&&navigationPages().includes("St. Louis")`),true);
});
test("named local keyword tabs independently filter stories, contribute to Latest, and persist ordering",()=>{
  assert.equal(run(`pref=cloneDefault();pref.customTopics=normalizeCustomTopics([{id:"localtopic-garden",name:"Gardening",keywords:"garden, herbs"},{id:"localtopic-bikes",name:"Bikes",keywords:"bicycle"}]);
    const base={publishedAt:"2026-12-31",summary:"",source:"Test",topics:[]};
    data.articles=[{...base,id:"a",title:"Garden beds"},{...base,id:"b",title:"Bicycle repair"},{...base,id:"c",title:"Other news"}];
    page="localtopic-garden";const own=filtered().map(x=>x.id).join("")==="a";
    page="Latest";const both=filtered().map(x=>x.id).join("")==="ab";
    const order=moveTopic(navigationPages(),"localtopic-bikes",1);reorderVisibleTabs(pref,order);writePrefs();pref=readPrefs();
    const retained=navigationPages().join("|")===order.join("|")&&tabLabel("localtopic-bikes")==="Bikes";
    const undo=hideNavigationTab(pref,"localtopic-bikes");const hidden=filtered().map(x=>x.id).join("")==="a";undo();
    own&&both&&retained&&hidden&&filtered().length===2
  `,true),true);
});
test("editing an enabled keyword topic invalidates the cached filter even with an unchanged tab ID",()=>{
  assert.equal(run(`pref.customTopics=[{id:"localtopic-a",name:"A",keywords:"garden",enabled:true}];page="localtopic-a";
    const base={publishedAt:"2026-12-31",summary:"",source:"Test",topics:[]};data.articles=[{...base,id:"a",title:"Garden"},{...base,id:"b",title:"Bike"}];
    const first=filtered()[0].id==="a";pref.customTopics[0].keywords="bike";first&&filtered()[0].id==="b"`),true);
});
test("custom feed addresses reject credentials, private host forms and obvious secret URLs",()=>{
  assert.equal(run(`publicFeedURL("https://example.org/feed.xml")==="https://example.org/feed.xml"&&["http://example.org/rss","https://abc@example.org/rss","https://127.0.0.1/rss","https://example.local/rss","https://example.org:123/rss","https://example.org/rss?token=secret"].every(x=>!publicFeedURL(x))`),true);
});
test("user-added feeds contribute to Latest and their named tab, and hiding them removes their items",()=>{
  assert.equal(run(`pref.customFeeds=normalizeCustomFeeds([{id:"localfeed-example",name:"My blog",url:"https://example.org/rss"}]);
    const f=pref.customFeeds[0],a={id:"rss-1",title:"A post",source:f.name,summary:"Text",url:"https://example.org/post",publishedAt:"2026-12-31",topics:[],feedId:f.id,localFeed:true};
    localFeedCache.set(f.id,{url:f.url,articles:[a],updatedAt:Date.now()});localFeedRevision++;
    const latest=filtered()[0]===a;page=f.id;const personal=filtered()[0]===a;
    page="Latest";hideNavigationTab(pref,f.id);latest&&personal&&!navigationPages().includes(f.id)&&filtered().length===0`,true),true);
});
test("local RSS extraction accepts public dated links and drops gated items and HTML clutter",()=>{
  assert.equal(run(`
    const element=(localName,textContent="",children=[],attrs={})=>({localName,textContent,children,getAttribute:k=>attrs[k]||null});
    const item=(title,url,date="Wed, 30 Dec 2026 12:00:00 GMT")=>element("item","",[element("title",title),element("link",url),element("pubDate",date),element("description","<p>Hello <b>world</b></p><script>bad()</script>")]);
    const entries=[item("Public news","https://example.org/post"),item("Subscriber-only story","https://example.org/paid"),item("Broken link","javascript:alert(1)"),item("No date","https://example.org/undated","")];
    globalThis.DOMParser=class{parseFromString(){return {documentElement:element("rss"),getElementsByTagName:()=>[],getElementsByTagNameNS:()=>entries};}};
    const feed={id:"localfeed-news",name:"Blog",url:"https://example.org/feed"};
    const articles=parseCustomFeed("<rss/>",feed);
    const valid=articles.length===1&&articles[0].summary==="Hello world"&&articles[0].localFeed&&articles[0].feedId===feed.id;
    let blocked=false;try{parseCustomFeed("<!DOCTYPE rss><rss/>",feed);}catch{blocked=true;}
    valid&&blocked
  `),true);
});
test("settings JSON imports validated local settings without accepting unrelated files",()=>{
  assert.equal(run(`const parsed=parsePreferencesFile(JSON.stringify({format:"UntrackedNews-settings",version:1,preferences:{theme:"light",customTopics:[{id:"localtopic-bikes",name:"Cycling",keywords:"bikes"}],customFeeds:[{id:"localfeed-unsafe",url:"http://example.org/feed"}],researchInterests:[],hiddenTabs:["Research"]}}));
    let rejected=false;try{parsePreferencesFile('{"foo":1}');}catch{rejected=true;}
    parsed.theme==="light"&&parsed.onboarded&&parsed.customTopics.length===1&&parsed.customFeeds.length===0&&rejected`),true);
});
test("personal feed snapshots are stored locally and reload without contacting the feed",()=>{
  assert.equal(run(`const f={id:"localfeed-blog",name:"Blog",url:"https://example.org/feed",enabled:true};pref.customFeeds=[f];
    localFeedCache.set(f.id,{url:f.url,updatedAt:Date.now(),articles:[{id:"rss-a",title:"Story",summary:"Text",source:"Blog",url:"https://example.org/story",publishedAt:"2026-12-31",topics:[],feedId:f.id}]});
    saveLocalFeedCache();localFeedCache.clear();readLocalFeedCache();
    localFeedCache.get(f.id).articles[0].localFeed===true`),true);
});
test("personal RSS refresh fetches the exact feed directly without cookies, referrer or redirects and preserves cache on failure",async()=>{
  const result=run(`
    const f={id:"localfeed-demo",name:"Demo",url:"https://example.org/feed.xml",enabled:true};pref.customFeeds=[f];
    globalThis.AbortController=class{constructor(){this.signal={}} abort(){}};
    globalThis.setTimeout=()=>1;globalThis.clearTimeout=()=>{};render=()=>{};
    const calls=[];globalThis.fetch=async(url,options)=>{
      calls.push({url,options});throw Error("CORS blocked");
    };
    localFeedCache.set(f.id,{url:f.url,updatedAt:1,articles:[{id:"old"}]});
    (async()=>{await refreshLocalFeed(f,true);const c=calls[0];
      return calls.length===1&&c.url===f.url&&c.options.mode==="cors"&&c.options.credentials==="omit"&&c.options.referrerPolicy==="no-referrer"&&c.options.redirect==="error"&&localFeedCache.get(f.id).articles[0].id==="old"&&localFeedStatus.get(f.id).includes("Unavailable");
    })()
  `);
  assert.equal(await result,true);
});

test("welcome tags create ordinary local named topics, deduplicate comma-separated phrases and retain existing topics",()=>{
  assert.equal(run(`const original=[{id:"localtopic-existing",name:"Existing",keywords:"existing",enabled:true}];
    const result=mergeWelcomeTags(original,"Gardening, cycling, local politics, gardening, , CYCLING");
    result.added===3&&original.length===1&&result.topics.length===4&&
      result.topics.slice(1).every(t=>t.enabled&&t.name===t.keywords&&t.id.startsWith("localtopic-"))&&
      result.topics.map(t=>t.name).join("|")==="Existing|Gardening|cycling|local politics"
  `,true),true);
});
test("welcome tags accept more than 12 topics and can save pending typed tags directly on Start reading",()=>{
  assert.equal(run(`const many=mergeWelcomeTags([],Array.from({length:40},(_,i)=>"Topic "+i).join(","));
    const nodes={welcomeTagInput:{value:"Robotics, conservation"},welcomeTagStatus:{hidden:true},welcomeTopics:{querySelectorAll:()=>[]},welcomeResearch:{checked:false},welcome:{hidden:false}};
    globalThis.document={getElementById:id=>nodes[id]};
    renderWelcomeTags=()=>{};render=()=>{};ensurePageResearch=()=>{};
    welcomeTags=[];completeWelcome(true);
    const stored=JSON.parse(localStorage.getItem(KEY));
    many.topics.length===40&&normalizeCustomTopics(many.topics).length===40&&stored.onboarded&&nodes.welcome.hidden&&
      stored.customTopics.map(t=>t.name).join("|")==="Robotics|conservation"&&
      stored.customTopics.every(t=>navigationPages().includes(t.id))&&
      stored.customTopics.every(t=>stored.tabOrder.includes(t.id))
  `,true),true);
});
test("skipping welcome does not save unsaved custom tag choices",()=>{
  assert.equal(run(`globalThis.document={getElementById:()=>({hidden:false})};
    render=()=>{};ensurePageResearch=()=>{};
    welcomeTags=mergeWelcomeTags([],"Gardening").topics;completeWelcome(false);
    const stored=JSON.parse(localStorage.getItem(KEY));stored.onboarded&&stored.customTopics.length===0
  `,true),true);
});

test("research onboarding reveals the topic input only when research is enabled and saves topics locally",()=>{
  assert.equal(run(`const nodes={welcomeResearch:{checked:false},welcomeResearchTopics:{hidden:true},welcomeResearchInput:{value:"dopamine, climate change, DOPAMINE"},welcomeTagInput:{value:""},welcomeTopics:{querySelectorAll:()=>[]},welcome:{hidden:false}};
    globalThis.document={getElementById:id=>nodes[id]};render=()=>{};ensurePageResearch=()=>{};renderWelcomeResearchTags=()=>{};
    syncWelcomeResearch();const initiallyHidden=nodes.welcomeResearchTopics.hidden;
    nodes.welcomeResearch.checked=true;syncWelcomeResearch();const shown=!nodes.welcomeResearchTopics.hidden;
    completeWelcome(true);const stored=JSON.parse(localStorage.getItem(KEY));
    initiallyHidden&&shown&&stored.researchInterests.length===2&&stored.researchInterests[0].keywords==="dopamine"&&
      stored.researchInterests[1].keywords==="climate change"&&navigationPages().includes("Research")&&researchTheme==="My interests"
  `,true),true);
});
test("research selection with no interests browses all papers and existing advanced keywords are preserved",()=>{
  assert.equal(run(`const existing=[{name:"Dopamine",keywords:"dopamine, D1R, D2R"}];
    mergeResearchTags([],"").length===0&&mergeResearchTags(existing,"Dopamine, feeding")[0].keywords==="dopamine, D1R, D2R"
  `,true),true);
});


test("research topics are unlimited, deduplicated and retained after reopening",()=>{
  assert.equal(run(`const tags=mergeResearchTags([{name:"Dopamine",keywords:"dopamine, D1R"}],Array.from({length:75},(_,i)=>"Research "+i).join(",")+",dopamine");
    pref.researchInterests=tags;localStorage.setItem(KEY,JSON.stringify(pref));pref=readPrefs();
    tags.length===76&&pref.researchInterests.length===76&&pref.researchInterests[0].keywords==="dopamine, D1R"&&researchTabs().some(t=>t[1]==="Research 74")`,true),true);
});
test("research chip Add clears input; adding a pending topic does not replace the previous tags",()=>{
  assert.equal(run(`const input={value:"Dopamine, Robotics"};
    globalThis.document={getElementById:()=>input};renderWelcomeResearchTags=()=>{};
    addWelcomeResearchTags();const cleared=input.value==="";
    input.value="robotics, Gardening";addWelcomeResearchTags();
    cleared&&welcomeResearchTags.map(t=>t.name).join("|")==="Dopamine|Robotics|Gardening"`,true),true);
});
test("motorcycles matches singular headline words and specialist publisher metadata",()=>{
  assert.equal(run(`pref.customTopics=mergeWelcomeTags([],"motorcycles").topics;const topic=pref.customTopics[0];
    const base={source:"Publisher",summary:"",topics:[],publishedAt:"2026-12-30",url:"https://example.org/story"};
    data.articles=[normalizeArticle({...base,id:"singular",title:"A new motorcycle"}),normalizeArticle({...base,id:"tagged",title:"Honda unveils its latest model",searchTags:["Motorcycling","motorcycles"],excerptOnly:true}),normalizeArticle({...base,id:"other",title:"Climate news"})];
    page=topic.id;const matches=filtered();page="Latest";const latest=filtered();
    matches.length===2&&latest.length===2&&matches.some(a=>a.excerptOnly)&&matches.every(a=>a.id!=="other")`,true),true);
});

test("local storage summary reports saved and dismissed totals without a reading log",()=>{
  assert.equal(run(`pref.saved={one:{id:"one"}};pref.hidden=["first","second"];
    localDataSummary().some(s=>s.includes("1 saved page · 2 dismissed"))&&localDataSummary().some(s=>s.includes("reading positions"))`),true);
});
test("clear everything removes all RIP personal storage and only this app's public snapshots",async()=>{
  assert.equal(await run(`(async()=>{
    for(const key of [KEY,VIEW_KEY,LOCAL_FEEDS_KEY,PRELOAD_BUDGET_KEY])localStorage.setItem(key,"old");
    localStorage.setItem("other-app-key","keep");
    const deleted=[];globalThis.location={href:"https://lexkravitz.github.io/RIP/"};
    globalThis.caches={open:async name=>({delete:async url=>{deleted.push([name,url]);return true;}})};
    await clearLocalReaderStorage();
    const defaults=readPrefs();
    return [KEY,VIEW_KEY,LOCAL_FEEDS_KEY,PRELOAD_BUDGET_KEY].every(k=>localStorage.getItem(k)===null)&&
      localStorage.getItem("other-app-key")==="keep"&&!defaults.onboarded&&defaults.theme==="dark"&&
      defaults.researchInterests.length===0&&defaults.customTopics.length===0&&
      deleted.length===2&&deleted.every(([cache,url])=>cache===RESEARCH_CACHE&&url.startsWith("https://lexkravitz.github.io/RIP/"));
  })()`,true),true);
});
test("canceling clear everything makes no changes; confirmed reset reloads first-run and blocks old tab writes",async()=>{
  assert.equal(await run(`(async()=>{
    const button={disabled:false},status={hidden:true};globalThis.document={getElementById:id=>id==="reset"?button:status};
    globalThis.clearTimeout=()=>{};globalThis.confirm=()=>false;globalThis.history={replaceState(){}};
    let reloads=0;globalThis.location={href:"https://lexkravitz.github.io/RIP/",reload:()=>{reloads++;}};
    pref.onboarded=true;pref.customTopics=mergeWelcomeTags([],"motorcycles").topics;writePrefs();
    await resetLocalData();if(!localStorage.getItem(KEY)||reloads!==0)return false;
    globalThis.confirm=()=>true;await resetLocalData();
    writePrefs();persistReadingPosition();saveLocalFeedCache();
    return reloads===1&&resettingLocalData&&button.disabled&&[KEY,VIEW_KEY,LOCAL_FEEDS_KEY,PRELOAD_BUDGET_KEY].every(k=>localStorage.getItem(k)===null)&&!readPrefs().onboarded;
  })()`,true),true);
});

test("compact local summary gives counts of all local topic types, feeds and remembered positions",()=>{
  assert.equal(run(`pref.customTopics=mergeWelcomeTags([],"motorcycles, books").topics;pref.researchInterests=mergeResearchTags([],"dopamine, climate");pref.customFeeds=normalizeCustomFeeds([{id:"localfeed-example",name:"My feed",url:"https://example.org/rss"}]);tabViews.set("Latest",{top:10});
    const summary=localDataSummary();summary[0]==="4 news topics · 2 custom tags · 2 research topics"&&summary[1]==="1 RSS feed · 0 saved pages · 0 dismissed"&&summary[2].startsWith("1 reading position")
  `,true),true);
});

test("short custom tags match whole words, and plurals and hyphenated phrases still match",()=>{
  assert.equal(run(`const item=title=>({title,summary:"",topics:[],source:"News"});
    !customTopicHits(item("Officials said health care improved"),["ai","cars"])&&customTopicHits(item("Autonomous cars"),["car"])&&customTopicHits(item("New motorcycle"),["motorcycles"])&&customTopicHits(item("Open-source project"),["open source"])&&customTopicHits(item("AI model"),["ai"])
  `,true),true);
});

test("abstract-only research is labeled, kept in local search and survives bookmarking",()=>{
  const p={id:"paper-pmid12345",pmid:"12345",openAccess:false,title:"A subscription paper",publishedAt:"2026-12-31",journal:"Journal",authors:"A Scientist",doi:"10.1234/paper",abstract:"Public abstract about the ventral pallidum.",summary:"A short summary",terms:["ventral","pallidum"]};
  assert.equal(run(`const p=normalizePaper(${JSON.stringify(p)});p.url==="https://doi.org/10.1234/paper"&&!p.openAccess&&paperMatches(p,"ventral pallidum")&&!sharedPreviewAllowed(p)&&researchFigureID(p)===null`),true);
  assert.equal(run(`const p=normalizePaper(${JSON.stringify(p)});const saved=normalizeArticle(asBookmark(p));saved.abstract===p.abstract&&saved.openAccess===false&&saved.authors===p.authors&&saved.url===p.url&&!sharedPreviewAllowed(saved)`),true);
  assert.equal(run(`normalizePaper(${JSON.stringify({...p,doi:"https://evil.invalid"})}).url`),"https://pubmed.ncbi.nlm.nih.gov/12345/");
  assert.equal(run(`normalizePaper(${JSON.stringify({...p,openAccess:true})})`),null);
  assert.equal(run(`normalizeArticle({id:"paper-pmc123",source:"Journal",title:"Previously saved",feedId:"research",url:"https://pmc.ncbi.nlm.nih.gov/articles/PMC123/",publishedAt:"2026-12-31"}).openAccess`),true);
});
test("the old OA-only cache is upgraded once and still works offline",async()=>{
  const old={...snapshot(1),indexVersion:2},stored=new Map([[researchURL,Response.json(old)]]);let calls=0;
  const offline=researchContext(stored,async()=>{calls++;throw Error("offline")});
  await offline("loadResearch()");assert.equal(calls,1);assert.equal(offline("research.papers[0].id"),"paper-pmc1");
  const online=researchContext(stored,async()=>{calls++;return Response.json(snapshot(2))});
  await online("loadResearch()");assert.equal(calls,2);assert.equal(online("research.papers[0].id"),"paper-pmc2");
});
