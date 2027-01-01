"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const mod=import("../worker/preview.mjs");
const origin="https://lexkravitz.github.io",endpoint="https://untracked-preview.test.workers.dev/figures",archive="https://pmc-oa-opendata.s3.amazonaws.com";
const id="PMC1234",prefix=id+".1";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAioAAAAASUVORK5CYII=","base64");
const file=(name,p=prefix)=>"s3://pmc-oa-opendata/"+p+"/"+name+"?md5=abc";
const goodMeta={pmcid:id,version:1,title:"A test paper",citation:"Test journal",is_pmc_openaccess:true,is_manuscript:false,is_retracted:false,license_code:"CC BY",media_urls:[file("f1.png"),file("f2.png"),file("f3.png"),file("extra.svg")]};
const makeXML=(figures)=>'<article><front><article-meta><contrib-group><contrib contrib-type="author"><name><surname>Test</surname><given-names>A</given-names></name></contrib></contrib-group><permissions><copyright-statement>© Test authors</copyright-statement><license xlink:href="https://creativecommons.org/licenses/by/4.0/"><license-p>CC BY</license-p></license></permissions></article-meta></front><body>'+figures+'</body></article>';
const fig=(label,name,caption="An original plotted result.",extra="")=>'<fig id="F1"><label>'+label+'</label><caption><p>'+caption+'</p></caption>'+extra+'<graphic xlink:href="'+name+'"/></fig>';
const listing=(versions=[prefix])=>'<ListBucketResult><IsTruncated>false</IsTruncated>'+versions.map(p=>'<CommonPrefixes><Prefix>'+p+'/</Prefix></CommonPrefixes>').join("")+'</ListBucketResult>';
const request=(body={pmcid:id},from=origin)=>new Request(endpoint,{method:"POST",headers:{Origin:from,"Content-Type":"application/json",Cookie:"visitor=yes",Referer:"https://private.example"},body:JSON.stringify(body)});
function mock({meta=goodMeta,xml=makeXML(fig("Figure 1","f1.png")),versions=[prefix],image=()=>new Response(png,{headers:{"Content-Type":"image/png"}})}={}){
  const calls=[];
  const fetcher=async(raw,opts)=>{
    const u=new URL(raw);calls.push(u);
    assert.equal(u.origin,archive);assert.equal(opts.redirect,"manual");assert.equal(opts.cache,"no-store");
    assert.equal(opts.headers.Cookie,undefined);assert.equal(opts.headers.Referer,undefined);
    if(u.pathname==="/"){assert.equal(u.searchParams.get("prefix"),id+".");return new Response(listing(versions));}
    if(u.pathname.endsWith(".json"))return new Response(JSON.stringify(typeof meta==="function"?meta(u):meta));
    if(u.pathname.endsWith(".xml"))return new Response(xml);
    return image(u);
  };
  return {calls,fetcher};
}
async function packet(r){
  assert.equal(r.headers.get("content-type"),"application/vnd.rip.figures");
  const b=new Uint8Array(await r.arrayBuffer()),n=new DataView(b.buffer).getUint32(0);
  const manifest=JSON.parse(new TextDecoder().decode(b.subarray(4,4+n)));
  let i=4+n;
  for(const f of manifest.figures){assert.deepEqual(Buffer.from(b.subarray(i,i+f.length)),png);i+=f.length;}
  assert.equal(i,b.length);return manifest;
}
test("figures are delivered from curated archive metadata as untouched raster bytes, captions and attribution",async()=>{
  const {handle}=await mod,m=mock({xml:makeXML(fig("Figure 1","f1","Data at 20 &amp; 30 °C.")+fig("Figure 2","f2.png","Adapted from another publisher.")+fig("Figure 3","f3.png","Credit.",'<permissions/>'))});
  const response=await handle(request(),m.fetcher);
  assert.equal(response.headers.get("Cache-Control"),"no-store");assert.equal(response.headers.get("Access-Control-Allow-Origin"),origin);
  const data=await packet(response);
  assert.deepEqual(data.figures.map(f=>f.label),["Figure 1"]);
  assert.equal(data.figures[0].caption,"Data at 20 & 30 °C.");
  assert.equal(data.found,3);assert.equal(data.version,1);assert.equal(data.authors,"A Test");assert.equal(data.license,"CC BY");
  assert.equal(data.licenseURL,"https://creativecommons.org/licenses/by/4.0/");
  assert.deepEqual(m.calls.map(u=>u.pathname),["/","/"+prefix+"/"+prefix+".json","/"+prefix+"/"+prefix+".xml","/"+prefix+"/f1.png"]);
});
test("figures don't follow untrusted graphics, cross-paper URLs, non-raster files, or separate credit notices",async()=>{
  const {archiveFigureRecords}=await mod;
  const xml=makeXML(fig("Figure 1","https://evil.example/f1.png")+fig("Figure 2","f2.png","courtesy of another photographer")+fig("Figure 3","extra.svg")+fig("Figure 4","wrong.png")+fig("Figure 5","bad.png")+fig("Figure 6","f1.png"));
  const res=archiveFigureRecords(xml,[...goodMeta.media_urls,file("wrong.png","PMC42.1"),"https://evil.example/"+prefix+"/bad.png"],prefix);
  assert.deepEqual(res.records.map(x=>x.file),["f1.png"]);
});
test("figures reject arbitrary URLs, malformed PMC identifiers and wrong app origin without any network requests",async()=>{
  const {handle}=await mod;let calls=0;const never=()=>{calls++;throw Error("unexpected");};
  for(const body of [{url:"https://example.org/image.png"},{pmcid:"PMC1234/../PMC42"},{pmcid:"https://example.org"},{pmcid:"PMC1234.1"}])
    assert.equal((await handle(request(body),never)).status,400);
  assert.equal((await handle(request({pmcid:id},"https://evil.example"),never)).status,403);
  assert.equal(calls,0);
});
test("non-reusable or retracted versions are rejected before requesting full text or images",async()=>{
  const {handle}=await mod;
  for(const meta of [{...goodMeta,license_code:"TDM"},{...goodMeta,license_code:""},{...goodMeta,is_pmc_openaccess:false},{...goodMeta,is_retracted:true}]){
    const m=mock({meta});const r=await handle(request(),m.fetcher);
    assert.equal((await r.json()).reason,"license");assert.equal(m.calls.length,2);
  }
});
test("free noncommercial app supports explicitly CC BY-NC-ND original figures without modifying bytes",async()=>{
  const {handle}=await mod,m=mock({meta:{...goodMeta,license_code:"CC BY-NC-ND"}});
  const got=await packet(await handle(request(),m.fetcher));assert.equal(got.license,"CC BY-NC-ND");
});
test("archive versions are checked; a lone published version is preferred but competing published versions fail closed",async()=>{
  const {handle}=await mod,other=id+".2";
  for(const manuscript of [true,false]){
    const m=mock({versions:[prefix,other],meta:u=>u.pathname.includes(other)?{...goodMeta,version:2,is_manuscript:manuscript}:goodMeta});
    const r=await handle(request(),m.fetcher);
    if(manuscript)assert.equal((await packet(r)).version,1);
    else{assert.equal((await r.json()).reason,"unavailable");assert.equal(m.calls.length,3);}
  }
});
test("archive responses reject bad signatures, oversized images and SVG regardless of filename",async()=>{
  const {handle}=await mod;
  for(const image of [()=>new Response("<html>not image</html>",{headers:{"Content-Type":"image/png"}}),
    ()=>new Response(png,{headers:{"Content-Type":"image/svg+xml"}}),
    ()=>new Response(png,{headers:{"Content-Type":"image/png","Content-Length":String(4*1024*1024)}})]){
    const r=await handle(request(),mock({image}).fetcher);assert.equal((await r.json()).reason,"unavailable");
  }
});
test("only numbered figures are included, main figures precede extended data, and figure count is bounded",async()=>{
  const {archiveFigureRecords}=await mod;
  const names=Array.from({length:13},(_,i)=>"f"+i+".png");
  const xml=makeXML(fig("Extended Fig. 1",names[0])+fig("Graphical abstract",names[1])+names.slice(2).map((n,i)=>fig("Figure "+(i+1),n)).join(""));
  const data=archiveFigureRecords(xml,names.map(n=>file(n)),prefix);
  assert.equal(data.found,12);assert.equal(data.records.length,10);assert.equal(data.records[0].label,"Figure 1");
});
test("figure payload caps the total bytes even when several valid individual figures are large",async()=>{
  const {handle}=await mod,large=Buffer.alloc(3*1024*1024);png.copy(large);
  const response=await handle(request(),mock({xml:makeXML(fig("Figure 1","f1.png")+fig("Figure 2","f2.png")+fig("Figure 3","f3.png")),image:()=>new Response(large,{headers:{"Content-Type":"image/png"}})}).fetcher);
  const bytes=new Uint8Array(await response.arrayBuffer()),size=new DataView(bytes.buffer).getUint32(0);
  const m=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+size)));
  assert.equal(m.found,3);assert.equal(m.figures.length,2);assert.equal(m.figures.reduce((n,f)=>n+f.length,0),6*1024*1024);
});
test("figure preflight supports only the official app origin",async()=>{
  const {handle}=await mod;
  const allowed=await handle(new Request(endpoint,{method:"OPTIONS",headers:{Origin:origin}}));
  assert.equal(allowed.status,204);assert.equal(allowed.headers.get("Access-Control-Allow-Origin"),origin);
  const denied=await handle(new Request(endpoint,{method:"OPTIONS",headers:{Origin:"https://elsewhere.example"}}));
  assert.equal(denied.status,403);
});
