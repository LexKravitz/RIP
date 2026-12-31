"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const full=fs.readFileSync(require("node:path").join(__dirname,"../site/app.js"),"utf8");
// Load pure browser logic without starting the UI.
const code=full.slice(0, full.indexOf('$("refresh").addEventListener'));
function run(source){
  const store=new Map();
  const context=vm.createContext({URL,Date,Intl,console,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});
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
test("dark is default and legacy system defaults migrate",()=>{
  assert.equal(run('pref.theme'),"dark");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"system"}));readPrefs().theme'),"dark");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"light"}));readPrefs().theme'),"light");
  assert.equal(run('localStorage.setItem(KEY,JSON.stringify({theme:"system",themeVersion:2}));readPrefs().theme'),"system");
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
test("hidden topic tabs don't alter chronological Latest, while explicit excludes still work",()=>{
  assert.equal(run(`for(const t of TOPICS) pref.weights[t]=0;
    pref.weights.Neuroscience=4;pref.keywords="dopamine";
    const base={publishedAt:"2026-12-30",summary:"",source:"X",title:"News"};
    data.articles=[{...base,id:"a",topics:["Science"]},{...base,id:"b",topics:["Science","Neuroscience"]},{...base,id:"c",topics:["AI"],title:"dopamine"}];
    const latest=filtered().length;page="Neuroscience";const neuroscience=filtered().map(a=>a.id).join("|");
    page="Latest";pref.ignored="dopamine";latest===3&&neuroscience==="b"&&filtered().length===2`),true);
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
  assert.equal(run(`const a={id:"news-one",title:"News",summary:"",source:"X",topics:[],url:"https://example.com/story",publishedAt:"2026-12-31"};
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

const researchURL="https://lexkravitz.github.io/UntrackedNews/research.json";
const snapshot=(id)=>({schemaVersion:1,generatedAt:"2026-12-31T12:00:00Z",papers:[{id:"paper-pmc"+id,pmcid:"PMC"+id,title:"Dopamine in mice",publishedAt:"2026-12-31"}]});
function researchContext(storage,fetcher,cached=true){
  const cache={match:async key=>storage.get(key)?.clone(),put:async(key,response)=>storage.set(key,response.clone())};
  const vmctx=vm.createContext({URL,Date,Intl,console,Response,location:{href:"https://lexkravitz.github.io/UntrackedNews/?install=1"},
    localStorage:{getItem:()=>null},caches:{open:async name=>{assert.equal(name,"newsreader-pwa-feeds-v1");if(!cached)throw Error("disabled");return cache;}},fetch:fetcher});
  vm.runInContext(code,vmctx);
  vm.runInContext("render=()=>{};researchTheme='All papers'",vmctx);
  return source=>vm.runInContext(source,vmctx);
}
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
