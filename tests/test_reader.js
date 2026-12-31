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
test("more explicit interest yields higher score",()=>{
  assert.equal(run(`pref.weights.AI=5; pref.weights.World=1;
    const base={publishedAt:new Date().toISOString(),summary:"",source:"X"};
    score({...base,title:"AI",topics:["AI"]})>score({...base,title:"News",topics:["World"]})`),true);
});
test("local keywords boost matching stories",()=>{
  assert.equal(run(`pref.keywords="dopamine";const base={publishedAt:new Date().toISOString(),summary:"",source:"X",topics:["Science"]};
  score({...base,title:"dopamine study"})>score({...base,title:"cell study"})`),true);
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
test("research intersection restricts to all three topics",()=>{
  assert.equal(run(`const base={publishedAt:new Date().toISOString(),title:"Study",authors:"",journal:"",summary:"",terms:[],citedBy:0};
  research.papers=[{...base,id:"A",themes:["Dopamine","Basal ganglia","Feeding & obesity"]},{...base,id:"B",themes:["Dopamine","Basal ganglia"]}];
  researchTheme="Intersection";paperResults().length===1&&paperResults()[0].id==="A"`),true);
});
test("research result links require a valid PMC identifier",()=>{
  assert.equal(run(`normalizePaper({id:"paper-pmc123",pmcid:"PMC123",title:"An open paper",publishedAt:"2026-01-01"}).url`),"https://pmc.ncbi.nlm.nih.gov/articles/PMC123/");
  assert.equal(run(`normalizePaper({id:"paper-pmc123",pmcid:"bad",title:"An open paper",publishedAt:"2026-01-01"})`),null);
});
