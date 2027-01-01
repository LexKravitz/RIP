"use strict";
// This scope caches public app assets and shared feed snapshots only.
// Never intercept publisher links or requests outside RIP.
// Separate the new path’s app shell from the old installation’s cache.
const PREFIX="rip-pwa-";
const SHELL=PREFIX+"shell-v35";
// Keep the existing public snapshot cache name for the frontend.
const FEEDS="newsreader-pwa-feeds-v1";
const urlFor=path=>new URL(path,self.registration.scope).href;
const home=urlFor("./"),about=urlFor("./about.html");
const shellFiles=["./","./about.html","./about.js?v=35","./style.css?v=35","./app.js?v=35","./install.js?v=35","./manifest.webmanifest?v=35","./icons/untracked-192.png","./icons/untracked-512.png","./icons/untracked-touch.png","./icons/untracked-192.png?v=35","./icons/untracked-touch.png?v=35"].map(urlFor);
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
function markedSnapshot(response,name="X-Untracked-Cached"){
  const headers=new Headers(response.headers);
  headers.set(name,"1");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function publicSnapshot(request){
  const cache=await caches.open(FEEDS);
  try{
    const response=await fetch(request);
    if(response.ok&&!response.redirected){
      // Tell the page if we already stored the public feed, so it does not
      // write the same snapshot to Cache Storage a second time.
      try{await cache.put(request.url,response.clone());return markedSnapshot(response,"X-Untracked-Cache-Stored");}catch{}
    }
    if(response.ok)return response;
    const fallback=await cache.match(request.url);return fallback?markedSnapshot(fallback):response;
  }catch(error){const fallback=await cache.match(request.url);if(fallback)return markedSnapshot(fallback);throw error;}
}
async function navigation(request){
  const fallbackURL=new URL(request.url).pathname===new URL(about).pathname?about:home;
  try{const response=await fetch(request);if(response.ok)return response;return (await caches.match(fallbackURL,{cacheName:SHELL}))||response;}
  catch(error){const fallback=await caches.match(fallbackURL,{cacheName:SHELL});if(fallback)return fallback;throw error;}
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
  if(request.mode==="navigate"&&(url.pathname===new URL(home).pathname||url.pathname===new URL("index.html",home).pathname||url.pathname===new URL(about).pathname)){
    event.respondWith(navigation(request));return;
  }
  if(dataFiles.includes(request.url)){event.respondWith(publicSnapshot(request));return;}
  if(shellFiles.includes(request.url)){event.respondWith(staticAsset(request));}
});


