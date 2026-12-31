"use strict";
// This scope caches public app assets and shared feed snapshots only.
// Never intercept publisher links or requests outside NewsReader.
const PREFIX="newsreader-pwa-";
const SHELL=PREFIX+"shell-v4";
const FEEDS=PREFIX+"feeds-v1";
const urlFor=path=>new URL(path,self.registration.scope).href;
const home=urlFor("./");
const shellFiles=["./","./style.css?v=4","./app.js?v=4","./install.js?v=4","./manifest.webmanifest","./icons/icon-192.png","./icons/icon-512.png","./icons/apple-touch-icon.png"].map(urlFor);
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
async function publicSnapshot(request){
  const cache=await caches.open(FEEDS);
  try{
    const response=await fetch(request);
    if(response.ok&&!response.redirected)await cache.put(request.url,response.clone()).catch(()=>{});
    if(response.ok)return response;
    return (await cache.match(request.url))||response;
  }catch(error){const fallback=await cache.match(request.url);if(fallback)return fallback;throw error;}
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
