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
