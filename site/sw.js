"use strict";
// This scope caches public app assets and shared feed snapshots only.
// Never intercept publisher links or requests outside Untracked News.
const PREFIX="newsreader-pwa-";
const SHELL=PREFIX+"shell-v22";
const FEEDS=PREFIX+"feeds-v1";
const urlFor=path=>new URL(path,self.registration.scope).href;
const home=urlFor("./");
const shellFiles=["./","./style.css?v=22","./app.js?v=22","./install.js?v=22","./manifest.webmanifest?v=22","./icons/untracked-192.png","./icons/untracked-512.png","./icons/untracked-touch.png"].map(urlFor);
const dataFiles=["./feed.json","./research.json"].map(urlFor);
self.addEventListener("install",event=>{
  event.waitUntil(caches.open(SHELL).then(cache=>cache.addAll(shellFiles.map(url=>new Request(url,{cache:"reload",credentials:"omit"})))));
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==SHELL&&key!==FEEDS)await caches.delete(key);
    await self.clients.claim();
  })());
});
function cachedSnapshot(response){
  const headers=new Headers(response.headers);
  headers.set("X-Untracked-Cached","1");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function publicSnapshot(request){
  const cache=await caches.open(FEEDS);
  try{
    const response=await fetch(request);
    if(response.ok&&!response.redirected)await cache.put(request.url,response.clone()).catch(()=>{});
    if(response.ok)return response;
    const fallback=await cache.match(request.url);return fallback?cachedSnapshot(fallback):response;
  }catch(error){const fallback=await cache.match(request.url);if(fallback)return cachedSnapshot(fallback);throw error;}
}
async function navigation(request){
  try{const response=await fetch(request);if(response.ok)return response;return (await caches.match(home,{cacheName:SHELL}))||response;}
  catch(error){const fallback=await caches.match(home,{cacheName:SHELL});if(fallback)return fallback;throw error;}
}
async function staticAsset(request){
  // Versioned assets never mix with older HTML. Unversioned assets are shared
  // branding only; updated shell contents arrive on worker activation.
  const cache=await caches.open(SHELL);
  return (await cache.match(request.url))||fetch(request);
}
self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;
  const url=new URL(request.url);
  if(url.origin!==new URL(home).origin)return;
  if(request.mode==="navigate"&&(url.pathname===new URL(home).pathname||url.pathname===new URL("index.html",home).pathname)){
    event.respondWith(navigation(request));return;
  }
  if(dataFiles.includes(request.url)){event.respondWith(publicSnapshot(request));return;}
  if(shellFiles.includes(request.url)){event.respondWith(staticAsset(request));}
});


