'use strict';
// Android WebView startup isolation: retire the offline service-worker registration without deleting stored data.
const ANDROID_STARTUP_BYPASS=/Android/i.test(self.navigator.userAgent||'');
const CACHE='pixhero-offline-shell-v1';
const SHELLS=['/racesmbl','/calendar','/journey'];
const RAW='https://raw.githubusercontent.com/cncreativesph/races/main/';
const FEEDS=[RAW+'photogs.json',RAW+'racesphil.json'];
const STATIC=['https://cdn.tailwindcss.com/','https://cdnjs.cloudflare.com/ajax/libs/lottie-web/5.12.2/lottie.min.js','https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;900&display=swap','https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap'];
function shell(path){path=path.replace(/\/+$/,'')||'/';return ['/','/racesmbl','/results'].includes(path)?'/racesmbl':['/calendar','/racesmbl2'].includes(path)?'/calendar':path==='/journey'?'/journey':null;}
async function network(request,ms){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{return await fetch(request,{signal:c.signal});}finally{clearTimeout(t);}}
async function shellFetch(req,path){const cache=await caches.open(CACHE),key=new URL(path,self.location.origin).href;
 try{const response=await network(req,4500);if(response.ok&&response.headers.get('Content-Type')?.includes('text/html')){await cache.put(key,response.clone()).catch(()=>{});return response;}
 if(response.status<500)return response;}catch{}
 const hit=await cache.match(key);return hit||new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>PixHero</title><body style="background:#111;color:white;font-family:Arial;padding:32px;text-align:center"><h2>PixHero</h2><p>This page hasn’t been saved on this device yet. Connect to the internet once to make it available offline.</p><button onclick="location.reload()">Try again</button></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
async function publicFetch(request,key=request.url){const cache=await caches.open(CACHE);try{const response=await network(request,4500);if(response.ok||response.type==='opaque'){await cache.put(key,response.clone()).catch(()=>{});return response;}if(response.status<500)return response;}catch{}return (await cache.match(key))||Response.error();}
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{await self.clients.claim();if(ANDROID_STARTUP_BYPASS){await self.registration.unregister();return;}await Promise.allSettled([...SHELLS.map(path=>shellFetch(new Request(new URL(path,self.location.origin),{cache:'no-cache',credentials:'omit'}),path)),...FEEDS.map(url=>publicFetch(new Request(url,{cache:'no-cache',credentials:'omit'}))),...STATIC.map(url=>publicFetch(new Request(url,{mode:'no-cors',credentials:'omit'})))]);})()));
self.addEventListener('fetch',event=>{if(ANDROID_STARTUP_BYPASS)return;const req=event.request;if(req.method!=='GET')return;const u=new URL(req.url);
 if(req.mode==='navigate'&&u.origin===self.location.origin){const path=shell(u.pathname);if(path){event.respondWith(shellFetch(req,path));return;}}
 if(FEEDS.includes(u.href)){event.respondWith(publicFetch(req));return;}
 // Cache public styling and images only; never cache authentication, private API responses, CSV or uploads.
 const staticHost=['fonts.googleapis.com','fonts.gstatic.com','cdn.tailwindcss.com','cdnjs.cloudflare.com'].includes(u.hostname);
 const publicImage=u.href.startsWith(RAW)&&/^\/cncreativesph\/races\/main\/(?:Logos|Banners)\//.test(u.pathname)&&req.destination==='image';
 if((staticHost&&['script','style','font'].includes(req.destination))||publicImage){event.respondWith(publicFetch(req));}
});