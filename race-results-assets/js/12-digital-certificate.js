
(()=>{
'use strict';
const d=document.getElementById('certificate-editor'), q=s=>d.querySelector(s), lookup=q('[data-lookup]'), editor=q('[data-editor]'), canvas=q('[data-canvas]'), out=q('[data-export]'), status=q('[data-general]');
const repo='https://raw.githubusercontent.com/cncreativesph/races/main/Certificates/', backup='https://cdn.jsdelivr.net/gh/cncreativesph/races@main/Certificates/';
const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
let photo, cfg, artwork, foreground, row, session=0, aborter, visionPromise, busy=false, editing=false, active='main', hintDismissed=false, layers={}, pointers=new Map(), gesture=null, hintTimer;
const slots=['main','background','action'];
let uploadJob=null;
function cancelUpload(){const job=uploadJob;if(!job)return;uploadJob=null;job.cancelled=true;job.stop?.();busy=false;const card=q('[data-shot="'+job.slot+'"]');card.querySelector('[data-status]').textContent=layers[job.slot]?'Photo accepted.':'';card.querySelector('[data-error]').textContent='';}
const yieldUI=()=>new Promise(r=>setTimeout(r,0));
// Keep only low-resolution bitmaps live during editing. High-resolution cutouts
// are compressed, and all large canvas/model operations are serialized.
const PREVIEW_EDGE=900, CUTOUT_PREVIEW_EDGE=1000;
let exportGeneration=0, heavyQueue=Promise.resolve(), certificateDownloadUrl=null;
function queueHeavyTask(task){const run=heavyQueue.then(task,task);heavyQueue=run.catch(()=>{});return run;}
function releaseCanvas(c){if(c){c.width=1;c.height=1;}}
function releaseUnusedCuts(oldLayers,newLayers){
  const live=new Set(Object.values(newLayers).map(l=>l.cut));
  for(const cut of new Set(Object.values(oldLayers).map(l=>l.cut)))if(!live.has(cut)){releaseCanvas(cut.preview);cut.blob=null;cut.originalBlob=null;cut.initialBlob=null;}
}
function canvasBlob(c,type,quality){return new Promise((resolve,reject)=>{if(!c.toBlob){reject(Error('Image export is unavailable on this device.'));return;}c.toBlob(b=>b&&b.size&&b.type===type?resolve(b):reject(Error('Could not encode image.')),type,quality);});}
function blobDataURL(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not prepare download'));r.readAsDataURL(blob);});}
async function openCutout(cut){
  if(!cut.blob)throw Error('Photo is no longer available');
  if(typeof createImageBitmap==='function'){try{const image=await createImageBitmap(cut.blob);return {image,release:()=>image.close()};}catch{}}
  const url=URL.createObjectURL(cut.blob);
  try{const image=await loadImage(url);return {image,release:()=>{image.removeAttribute('src');URL.revokeObjectURL(url);}};}catch(e){URL.revokeObjectURL(url);throw e;}
}

function assetPath(name){if(typeof name!=='string'||!name.trim()||name.split('/').some(s=>!s||s==='.'||s==='..')||/[:\\?#]/.test(name))throw Error('Invalid certificate asset name');return name.split('/').map(encodeURIComponent).join('/');}
async function fetchAsset(name,signal){const path=assetPath(name);for(const base of [repo,backup]){try{const r=await fetch(base+path,{signal,cache:'no-store'});if(r.ok)return r;}catch(e){if(signal?.aborted)throw e;}}throw Error('Missing certificate asset: '+name);}
async function loadArtwork(name,signal){const r=await fetchAsset(name,signal), url=URL.createObjectURL(await r.blob());try{return await loadImage(url);}finally{URL.revokeObjectURL(url);}}
function loadImage(src){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Could not open image'));i.src=src;});}
function validArtworkPlacement(p){return !!p&&['x','y','width','height'].every(k=>Number.isFinite(p[k]))&&p.width>0&&p.height>0;}
function validConfig(c){return c&&Number.isInteger(c.width)&&Number.isInteger(c.height)&&c.width>=100&&c.height>=100&&c.width*c.height<=16000000&&typeof c.artwork==='string'&&Array.isArray(c.text)&&c.text.length>0&&c.text.every(t=>Number.isFinite(t.x)&&Number.isFinite(t.y)&&t.size>0&&t.size<300)&&c.photos?.main&&c.photos?.background&&c.photos?.action&&(!c.artworkPlacement||validArtworkPlacement(c.artworkPlacement));}
q('[data-download]').addEventListener('click',e=>{if(ios||editing||busy||!q('[data-download]').hasAttribute('href'))e.preventDefault();});
function clearExport(){if(certificateDownloadUrl){URL.revokeObjectURL(certificateDownloadUrl);certificateDownloadUrl=null;}exportGeneration++;out.onload=out.onerror=null;out.hidden=true;out.removeAttribute('src');q('[data-download]').hidden=true;q('[data-download]').style.visibility='';q('[data-download]').removeAttribute('href');q('[data-save-hint]').hidden=true;q('[data-save-hint]').style.visibility='';status.classList.remove('cert-save-status-space');}
function resultFeedback(message='',copy=''){
  const el=q('[data-feedback]');
  el.dataset.state=copy?'no-results':'';
  if(copy)el.replaceChildren(window.pixheroCreateResultsNotice(message,copy));
  else el.textContent=message;
}
let lookupBusy=false;
function updateCertificateLookup(){const email=lookup.elements.email;const value=email.value.trim();q('[data-find]').disabled=lookupBusy||!lookup.elements.name.value.trim()||value.length>254||!email.validity.valid||!/^\S+@[^\s@]+\.[^\s@]+$/.test(value);}
function showLookupFields(show){for(const el of lookup.querySelectorAll('label,[data-find]'))el.hidden=!show;q('[data-search-again]').hidden=show;}
function reset(){closePixel();resumePositionEditing=false;effectVariant=9;layoutVariant=-1;q('[data-photo-layout]').value='9';certRoute=null;routeLayer=null;certRouteToken++;cancelUpload();hideGuides();showLookupFields(true);busy=false;editing=false;active='main';hintDismissed=false;releaseUnusedCuts(layers,{});layers={};row=cfg=artwork=foreground=null;pointers.clear();gesture=null;clearTimeout(hintTimer);lookup.reset();lookup.hidden=false;q('[data-mode]').disabled=false;editor.hidden=true;resultFeedback();q('[data-matches]').replaceChildren();lookupBusy=false;updateCertificateLookup();q('[data-mode]').value='personalized';q('[data-frame]').hidden=true;clearExport();for(const k of slots){q('[data-shot="'+k+'"]').hidden=k!=='main';q('[data-file="'+k+'"]').value='';q('[data-shot="'+k+'"] [data-error]').textContent='';q('[data-shot="'+k+'"] [data-status]').textContent='';}status.textContent='';canvas.width=1;canvas.height=1;}
window.pixheroIdentityHistory.attach(lookup.elements.name,'names');
window.pixheroIdentityHistory.attach(lookup.elements.email,'emails');
function remember(){window.pixheroIdentityHistory.remember(lookup.elements.name,'names');window.pixheroIdentityHistory.remember(lookup.elements.email,'emails');window.pixheroIdentityHistory.hide();}
lookup.addEventListener('input',e=>{
  if(!['name','email'].includes(e.target.name))return;
  session++;aborter?.abort();lookupBusy=false;updateCertificateLookup();resultFeedback();q('[data-matches]').replaceChildren();
});
q('[data-search-again]').onclick=()=>{session++;aborter?.abort();resultFeedback();q('[data-matches]').replaceChildren();showLookupFields(true);lookupBusy=false;updateCertificateLookup();lookup.elements.name.focus();};
window.openCertificateEditor=p=>{if(!window.canAccessFinisherPersonalization()){window.openFinisherAppPrompt();return;}aborter?.abort();session++;reset();photo=p;q('[data-event]').textContent=[p.nameP,p.dateP?formatDate(p.dateP):''].filter(Boolean).join('  ·  ');d.showModal();d.scrollTop=0;};
q('[data-close]').onclick=()=>d.close();
d.addEventListener('close',()=>{session++;aborter?.abort();reset();window.pixheroIdentityHistory.hide();photo=null;});
lookup.onsubmit=async e=>{e.preventDefault();updateCertificateLookup();if(q('[data-find]').disabled)return;const tick=++session;aborter?.abort();aborter=new AbortController();const signal=aborter.signal;row=null;editor.hidden=true;clearExport();remember();resultFeedback('Finding your official result…');q('[data-matches]').replaceChildren();lookupBusy=true;updateCertificateLookup();
try{const rows=await window.pixheroCertificateResults.lookup(photo.resultsCsv,lookup.elements.name.value.trim(),signal);if(tick!==session)return;if(!rows.length){resultFeedback('No results found!','Please check the full name you used upon registration and try again. An official result is required to generate your E-Certificate.');return;}const valid=rows.filter(r=>r.chip&&window.pixheroCertificateResults.validTime(r.chip));if(!valid.length){resultFeedback('No official result available!','An official chip time is not yet available for this runner. Please try again once your result is available.');return;}void window.pixheroCertificateResults.collect({full_name:lookup.elements.name.value.trim(),email:lookup.elements.email.value.trim(),race_name:[photo.nameP,photo.dateP?formatDate(photo.dateP):''].filter(Boolean).join('  ·  '),category:valid.length===1?valid[0].distance:''}).catch(()=>{});
cfg=await (await fetchAsset(photo.certificate,signal)).json();if(!validConfig(cfg))throw Error('Certificate layout is invalid.');artwork=await loadArtwork(cfg.artwork,signal);if(!cfg.artworkPlacement&&(artwork.naturalWidth!==cfg.width||artwork.naturalHeight!==cfg.height))throw Error('Certificate artwork dimensions do not match its layout.');foreground=cfg.foreground?await loadArtwork(cfg.foreground,signal):null;if(foreground&&(foreground.naturalWidth!==cfg.width||foreground.naturalHeight!==cfg.height))throw Error('Certificate foreground dimensions do not match.');if(Array.isArray(cfg.fontFiles)){for(const f of cfg.fontFiles){const bytes=await (await fetchAsset(f.file,signal)).arrayBuffer();const face=new FontFace(cfg.fontFamily,bytes,{weight:String(f.weight||400)});document.fonts.add(await face.load());}}else if(document.fonts){await document.fonts.load('400 37px '+(cfg.fontFamily||'Arial')).catch(()=>{});await document.fonts.load('700 37px '+(cfg.fontFamily||'Arial')).catch(()=>{});}if(tick!==session)return;
autoPositionCertificatePhotos(cfg,artwork);
if(valid.length===1){selectRow(valid[0]);return;}showLookupFields(false);resultFeedback('Select your official result.');for(const r of valid){const b=document.createElement('button');b.type='button';b.textContent=[r.runner,r.distance,r.chip,r.bib?'Bib '+r.bib:''].filter(Boolean).join(' · ');b.onclick=()=>selectRow(r);q('[data-matches]').append(b);}
}catch(err){if(tick===session)resultFeedback(err.message||'Unable to load the certificate. Please try again.');}finally{if(tick===session){lookupBusy=false;updateCertificateLookup();}}};
function ensurePreviewSize(){q('[data-frame]').style.setProperty('--cert-frame-ratio',cfg.width+' / '+cfg.height);const scale=Math.min(1,PREVIEW_EDGE/Math.min(cfg.width,cfg.height),1400/Math.max(cfg.width,cfg.height));const w=Math.max(1,Math.round(cfg.width*scale)),h=Math.max(1,Math.round(cfg.height*scale));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}}
function selectRow(r){closePixel();resumePositionEditing=false;certRoute=null;row=Object.freeze({...r});releaseUnusedCuts(layers,{});layers={};editing=false;hintDismissed=false;ensurePreviewSize();lookup.hidden=true;editor.hidden=false;q('[data-runner]').textContent=[r.runner,r.distance,r.chip].filter(Boolean).join(' · ');resultFeedback();q('[data-matches]').replaceChildren();sync();void loadCertRoute();}
function clamp(v,min,max){return Math.max(min,Math.min(max,v));}
function photoGroupBounds(config){
  const g=config.photoGroup||{};
  const left=clamp(Number.isFinite(g.left)?g.left:0,0,.95),top=clamp(Number.isFinite(g.top)?g.top:0,0,.95);
  return {left,top,right:clamp(Number.isFinite(g.right)?g.right:1,left+.05,1),bottom:clamp(Number.isFinite(g.bottom)?g.bottom:1,top+.05,1)};
}
// Analyze small artwork samples once, before any runner photos are placed.
function artworkSideScore(data,w,h,left,right,top,bottom){
 let sum=0,n=0;
 for(let y=Math.max(1,Math.ceil(top*h));y<Math.min(h-1,Math.floor(bottom*h));y++){
  for(let x=Math.max(1,Math.ceil(left*w));x<Math.min(w-1,Math.floor(right*w));x++){
   const i=(y*w+x)*4;let edge=0;
   for(let c=0;c<3;c++)edge+=Math.abs(data[i+c]-data[i+4+c])+Math.abs(data[i+c]-data[i+w*4+c]);
   sum+=Math.min(1,Math.max(0,(edge-24)/180));n++;
  }
 }
 return sum/Math.max(1,n);
}
function autoPositionCertificatePhotos(config,img){
 const g=photoGroupBounds(config);let side=config.photoSide;
 if(side!=='left'&&side!=='right'){
  const sample=document.createElement('canvas');sample.width=192;sample.height=Math.max(1,Math.round(192*config.height/config.width));
  try{
   const ctx=sample.getContext('2d',{willReadFrequently:true});ctx.scale(sample.width/config.width,sample.height/config.height);
   const p=config.artworkPlacement||{x:0,y:0,width:config.width,height:config.height};
   ctx.fillStyle=config.artworkBackgroundColor||'#fff';ctx.fillRect(0,0,config.width,config.height);ctx.drawImage(img,p.x,p.y,p.width,p.height);
   const {data}=ctx.getImageData(0,0,sample.width,sample.height);
   const l=artworkSideScore(data,sample.width,sample.height,.04,.44,.24,.88),r=artworkSideScore(data,sample.width,sample.height,.56,.96,.24,.88);
   side=r>l*1.35&&r-l>.025?'left':'right';
  }catch(e){side='right';}finally{sample.width=sample.height=1;}
 }
 const currentlyLeft=(g.left+g.right)/2<.5;
 if((side==='left')!==currentlyLeft){
  config.photoGroup={...g,left:1-g.right,right:1-g.left};
  config.photos=Object.fromEntries(Object.entries(config.photos).map(([k,v])=>[k,{...v,x:1-v.x}]));
 }
}
function fitLayer(config,k,cut){
  const a=config.photos[k],g=photoGroupBounds(config),W=config.width,H=config.height;
  const scale=Math.min(a.height*H/cut.height,(g.bottom-g.top)*H/cut.height,(g.right-g.left)*W/cut.width,(Number.isFinite(a.maxWidth)?a.maxWidth:1)*W/cut.width);
  const hw=cut.width*scale/(2*W),hh=cut.height*scale/(2*H);
  return {cut,x:clamp(a.x,g.left+hw,g.right-hw),y:a.alignBottom?g.bottom-hh:clamp(a.y,g.top+hh,g.bottom-hh),scale,opacity:k==='background'?.5:a.opacity??1,rotation:0};
}
function layerDefaults(k,cut){const l=fitLayer(cfg,k,cut);if(k==='action'&&layers.main){const m=layers.main;l.scale=Math.max(l.scale,.72*m.cut.height*m.scale/cut.height);l.y=m.y+(m.cut.height*m.scale-cut.height*l.scale)/(2*cfg.height);const g=photoGroupBounds(cfg);l.x=clamp(l.x,g.left+cut.width*l.scale/(2*cfg.width),g.right-cut.width*l.scale/(2*cfg.width));}return l;}
function ensureBackgroundSize(){const m=layers.main,bg=layers.background||layers.duplicate;if(!m||!bg)return;const min=1.30*m.cut.height*m.scale/bg.cut.height;if(bg.scale<min)bg.scale=min;}
function visibleLayers(){if(q('[data-mode]').value==='standard'||!layers.main)return [];const list=[];if(layers.background)list.push(['background',layers.background]);if(layers.action)list.push(['action',layers.action]);list.push(['main',layers.main]);return list;}
function sync(){const personalized=q('[data-mode]').value==='personalized';if(personalized&&pixelDrafts){return;}hideGuides();q('[data-mode]').disabled=busy;q('[data-photos]').hidden=!personalized;for(const k of slots){q('[data-shot="'+k+'"]').hidden=k==='background'?!layers.main:k==='action'?!layers.background:false;const card=q('[data-shot="'+k+'"]'),accepted=!!layers[k],processing=uploadJob?.slot===k;const allowed=(k==='main'||!!layers.main)&&(k!=='action'||!!layers.background);q('[data-file="'+k+'"]').disabled=!allowed;const choose=card.querySelector('[data-choose]');choose.disabled=!allowed;choose.hidden=accepted&&!processing;card.querySelector('small').hidden=accepted&&!processing;card.querySelector('.cert-shot br').hidden=accepted&&!processing;q('[data-remove="'+k+'"]').hidden=!accepted&&!processing;q('[data-remove="'+k+'"]').disabled=false;}const list=visibleLayers();if(personalized&&!(active==='route'&&routeLayer)&&!list.some(([k])=>k===active))active=list.length?list[list.length-1][0]:'main';q('[data-pixel-open]').hidden=true;if(selectedLayer()){q('[data-opacity]').value=Math.round(selectedLayer().opacity*100);q('[data-opacity-label]').textContent=q('[data-opacity]').value+'%';}
const ready=!!row&&(!personalized||!!(layers.main&&layers.background))&&!busy;q('[data-pixel-open]').hidden=!ready||!personalized||editing||!list.some(([,l])=>l.cut.originalBlob);q('[data-frame]').hidden=!ready;q('[data-adjust]').hidden=!ready||!personalized||!editing;q('[data-edit]').hidden=!ready||!personalized||editing;q('[data-optimize]').hidden=!ready||!personalized||editing||list.length<2;q('[data-reset]').hidden=!ready||!personalized||editing||list.length<2;q('[data-hint-copy]').textContent=editing?'Drag to move\nPinch to resize\nTwist to rotate':'Edit the Photo\nto move or resize your photos';q('[data-hint]').hidden=!ready||!personalized||hintDismissed;canvas.hidden=!ready;canvas.style.touchAction=editing?'none':'auto';clearExport();status.textContent='';if(ready){ensurePreviewSize();draw();if(!editing){reserveSaveSpace();exportImage();}}else releaseCanvas(canvas);}
function distance(v){const s=String(v||'').trim();const m=s.match(/^(\d+(?:[.,]\d+)?)\s*(?:K(?:M(?:S)?)?|KILOMETERS?)?$/i);return m?m[1].replace(',','.')+'KM':s;}
function displayTime(v){const s=String(v||'').trim();return /^00:\d{2}:\d{2}$/.test(s)?s.slice(3):s;}
function textValue(t){if(t.field==='ageGroup'&&!row.agePlace)return '';if(t.field==='agePlace'&&!row.agePlace)return '';if(t.requires&&!row[t.requires])return '';let v=t.field?row[t.field]:t.text;if(t.field==='distance')v=distance(v);if(['chip','gun'].includes(t.field))v=displayTime(v);return String(v??'').trim()?String(t.prefix||'')+String(v)+String(t.suffix||''):'';}
const CERT_SHORT_EDGE=4000;
function exportDimensions(w,h){const scale=CERT_SHORT_EDGE/Math.min(w,h);return {width:Math.round(w*scale),height:Math.round(h*scale)};}
// Match the organizer's original page background and CSS image placement.
// A smaller source PNG is drawn in its exact original design-space rectangle.
function drawArtwork(ctx){
  const p=cfg.artworkPlacement||{x:0,y:0,width:cfg.width,height:cfg.height};
  if(cfg.artworkBackgroundColor){ctx.fillStyle=cfg.artworkBackgroundColor;ctx.fillRect(0,0,cfg.width,cfg.height);}
  ctx.drawImage(artwork,p.x,p.y,p.width,p.height);
}
function beginDraw(target){
  if(!artwork||!row)throw Error('Certificate is unavailable');
  const ctx=target.getContext('2d');if(!ctx)throw Error('Canvas is unavailable');
  const sx=target.width/cfg.width,sy=target.height/cfg.height;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,target.width,target.height);
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.setTransform(sx,0,0,sy,0,0);drawArtwork(ctx);
  return {ctx,sx,sy};
}
let certRoute=null,routeLayer=null,certRouteToken=0;
function certDistance(v){const t=String(v||'').trim().toUpperCase();if(t==='HALF MARATHON')return '21KM';if(/^(FULL )?MARATHON$/.test(t))return '42KM';const m=t.match(/^(\d+(?:[.,]\d+)?)\s*(?:KILOMETERS?|KM|K)?(?:\s|$)/);return m?Number(m[1].replace(',','.'))+'KM':t;}
 function simplifyRoute(points,tolerance=6){
   if(points.length<3)return points;
   const keep=new Uint8Array(points.length);keep[0]=keep[points.length-1]=1;const work=[[0,points.length-1]];
   while(work.length){const [a,b]=work.pop(),p=points[a],q=points[b],dx=q.x-p.x,dy=q.y-p.y,d=dx*dx+dy*dy;let best=tolerance*tolerance,index=-1;
     for(let i=a+1;i<b;i++){const v=points[i],t=d?Math.max(0,Math.min(1,((v.x-p.x)*dx+(v.y-p.y)*dy)/d)):0;const e=(v.x-p.x-t*dx)**2+(v.y-p.y-t*dy)**2;if(e>best){best=e;index=i;}}
     if(index>=0){keep[index]=1;work.push([a,index],[index,b]);}
   }return points.filter((_,i)=>keep[i]);
 }
 function parseRouteGpx(text){
   const xml=new DOMParser().parseFromString(text,'application/xml');if(xml.querySelector('parsererror')||xml.documentElement.localName!=='gpx')throw Error('Invalid GPX');
   const elements=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
   let groups=elements(xml,'trkseg').map(n=>elements(n,'trkpt'));if(!groups.length)groups=elements(xml,'rte').map(n=>elements(n,'rtept'));
   const raw=groups.map(g=>g.flatMap(p=>{const lat=Number(p.getAttribute('lat')),lon=Number(p.getAttribute('lon'));return p.hasAttribute('lat')&&p.hasAttribute('lon')&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?[{lat,lon}]:[];})).filter(g=>g.length>=2);
   if(!raw.length)throw Error('No route points');const origin=raw[0][0],scale=111195,cos=Math.cos(origin.lat*Math.PI/180);
   const segments=raw.map(g=>simplifyRoute(g.map(p=>({x:(p.lon-origin.lon)*scale*cos,y:(origin.lat-p.lat)*scale})),6));
   let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const g of segments)for(const p of g){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}
   const w=maxX-minX,h=maxY-minY;if(!(Math.max(w,h)>0))throw Error('Empty route');
   return {w:Math.max(w,1),h:Math.max(h,1),segments:segments.map(g=>g.map(p=>({x:p.x-minX,y:p.y-minY})))};
 }

async function loadCertRoute(){const token=++certRouteToken,version=session;certRoute=null;routeLayer=null;const files=photo?.routeGpx||{},file=Object.entries(files).find(([k])=>certDistance(k)===certDistance(row?.distance))?.[1];if(typeof file!=='string'||!/^[^/\\]+\.gpx$/i.test(file))return;try{const r=await fetch('https://raw.githubusercontent.com/cncreativesph/races/main/Routes/'+encodeURIComponent(file),{signal:aborter?.signal});if(!r.ok)return;const t=await r.text();if(t.length>8000000)return;const g=parseRouteGpx(t);if(token!==certRouteToken||version!==session||!d.open)return;certRoute=g;sync();}catch{}}
function optimizeRoute(frame){
 if(!certRoute||!visibleLayers().length)return;
 const {ctx}=frame,W=cfg.width,H=cfg.height,g=photoGroupBounds(cfg),left=(g.left+g.right)/2<.5;
 const c=document.createElement('canvas');c.width=120;c.height=90;const x=c.getContext('2d');
 x.scale(120/W,90/H);drawArtwork(x);const data=x.getImageData(0,0,120,90).data;
 const rightBusy=artworkSideScore(data,120,90,.56,.96,.24,.88)>artworkSideScore(data,120,90,.04,.44,.24,.88)*1.35+.025;
 const side=left&&!rightBusy?1:0, logoRects=(cfg.protectedArtwork||[]).filter(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[2]>0&&r[3]>0);
 const scale=Math.min(W*.25/certRoute.w,H*.23/certRoute.h),w=certRoute.w*scale,h=certRoute.h*scale;
 // Align the actual route's left edge to the left edge of a protected left-side logo.
 // Prefer the outermost logo in the upper or lower artwork, and reserve its rectangle.
 const logos=logoRects.filter(r=>r[0]+r[2]/2<W*.5&&(r[1]+r[3]/2<H*.35||r[1]+r[3]/2>H*.65)).sort((a,b)=>a[0]-b[0]);
 const leftEdge=clamp(logos[0]?.[0]??W*.05,0,W-w);
 const centers=side?[.72,.82,.88]:[(leftEdge+w/2)/W];
 const ys=[.15,.22,.29,.36,.43,.50,.57,.64,.71,.78,.85];
 for(const r of logos){ys.push((r[1]+r[3]+h/2+H*.025)/H,(r[1]-h/2-H*.025)/H);}
 const textRects=[];ctx.save();
 for(const t of cfg.text){const v=textValue(t);if(!v)continue;let fs=t.size;ctx.font=(t.weight||400)+' '+fs+'px '+(t.font||cfg.fontFamily||'Arial');let tw=ctx.measureText(v).width;if(t.maxWidth&&tw>t.maxWidth){fs*=t.maxWidth/tw;tw=t.maxWidth;}const align=t.align||'center';textRects.push([t.x-(align==='center'?tw/2:['right','end'].includes(align)?tw:0)-fs*.12,t.y-fs,tw+fs*.24,fs*1.25]);}ctx.restore();
 const overlap=(a,b)=>Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
 const candidates=[];
 for(const cx of centers)for(const y of ys){const cy=clamp(y,h/(2*H)+.015,1-h/(2*H)-.015),box=[cx*W-w/2,cy*H-h/2,w,h];let cost=0;
  for(const r of textRects)if(overlap(box,r))cost+=1000+1000*overlap(box,r)/(w*h);
  for(const r of logoRects)if(overlap(box,r))cost+=1500+1000*overlap(box,r)/(w*h);
  for(const [k,l] of visibleLayers()){if(Math.abs(cx-l.x)<w/2/W+l.cut.width*l.scale/2/W&&Math.abs(cy-l.y)<h/2/H+l.cut.height*l.scale/2/H)cost+=k==='background'?1:3;}
  cost+=artworkSideScore(data,120,90,cx-w/2/W,cx+w/2/W,cy-h/2/H,cy+h/2/H)*12+30*Math.hypot(cx-(side?.80:centers[0]),cy-.43);
  candidates.push({cx,cy,cost});
 }
 const p=candidates.sort((a,b)=>a.cost-b.cost)[0];routeLayer={x:p.cx,y:p.cy,scale,rotation:0,opacity:.75,cut:{width:certRoute.w,height:certRoute.h}};releaseCanvas(c);
}
function drawCertRoute(frame){if(!certRoute||!visibleLayers().length)return;if(!routeLayer)optimizeRoute(frame);const l=routeLayer,{ctx}=frame,W=cfg.width;ctx.save();ctx.translate(l.x*W,l.y*cfg.height);ctx.rotate(l.rotation);ctx.translate(-certRoute.w*l.scale/2,-certRoute.h*l.scale/2);ctx.strokeStyle='#fff';ctx.globalAlpha=l.opacity;ctx.lineWidth=W*.003;ctx.lineJoin=ctx.lineCap='round';ctx.shadowColor='#000';ctx.shadowBlur=5;for(const seg of certRoute.segments){ctx.beginPath();seg.forEach((v,i)=>i?ctx.lineTo(v.x*l.scale,v.y*l.scale):ctx.moveTo(v.x*l.scale,v.y*l.scale));ctx.stroke();}ctx.restore();}
function selectedLayer(){return active==='route'?routeLayer:layers[active];}

let effectVariant=9;
function effectColor(l){try{const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');const ax=clamp(l.x,0,.999)*artwork.width,ay=clamp(l.y,0,.999)*artwork.height;x.drawImage(artwork,ax,ay,1,1,0,0,1,1);const d=x.getImageData(0,0,1,1).data;return `rgb(${Math.round(130+d[0]*.49)},${Math.round(130+d[1]*.49)},${Math.round(130+d[2]*.49)})`;}catch{return '#ffffff';}}
// Creative treatments use a bounded transparent raster, preserving the cutout alpha.
const creativeStyles=['Cinematic','Graphic novel','Duotone','Neon edge','Halftone print',null,'Vintage poster','Monochrome editorial','Drifter motion','Particle dispersion','Double exposure','Abstract exposure','Right Fade Blend','Left Fade Blend'];
const creativeCache=new WeakMap();
// True photo-colored dispersion: carve the right half of each visible silhouette
// row into irregular, mixed-size chips and send those same colors outward.
// The normalized sample keeps fragment generation consistent in preview/export.
function buildDispersion(source){
 const maxEdge=520,ratio=Math.min(1,maxEdge/Math.max(source.width,source.height));
 const sample=document.createElement('canvas');sample.width=Math.max(1,Math.round(source.width*ratio));sample.height=Math.max(1,Math.round(source.height*ratio));
 const W=sample.width,H=sample.height,x=sample.getContext('2d',{willReadFrequently:true});x.drawImage(source,0,0,W,H);
 const pixels=x.getImageData(0,0,W,H).data,mask=x.createImageData(W,H),md=mask.data;
 for(let i=0;i<md.length;i+=4)md[i+3]=255;
 // Estimate the local body boundary, so even a narrower head, arm or leg
 // disperses on its right side; the intact left side remains recognizable.
 const left=new Int32Array(H),right=new Int32Array(H),mid=new Float32Array(H);
 for(let y=0;y<H;y++){let a=W,b=-1;for(let j=0;j<W;j++)if(pixels[(y*W+j)*4+3]>=64){a=Math.min(a,j);b=j;}left[y]=a;right[y]=b;mid[y]=b>=a?a+(b-a)*.48:W;}
 const random=(a,b,k)=>{const n=Math.sin(a*127.1+b*311.7+k*74.7+12.98)*43758.5453;return n-Math.floor(n);};
 const fragments=[];
 function tile(tx,ty,tw,th){
  const x1=Math.min(W,tx+tw),y1=Math.min(H,ty+th);
  let n=0,t=0,valid=0,rr=0,gg=0,bb=0,alpha=0,cx=0,cy=0,pick=null,pickScore=-1;
  for(let y=ty;y<y1;y++)for(let px=tx;px<x1;px++){
   const i=(y*W+px)*4,a=pixels[i+3];if(a<48)continue;valid++;
   if(px<mid[y]||right[y]<left[y])continue;
   const f=(px-mid[y])/Math.max(1,right[y]-mid[y]),weight=a/255;
   n++;t+=f;alpha+=weight;cx+=px*weight;cy+=y*weight;rr+=pixels[i]*weight;gg+=pixels[i+1]*weight;bb+=pixels[i+2]*weight;
   const score=random(px,y,4);if(a>130&&score>pickScore){pickScore=score;pick=[pixels[i],pixels[i+1],pixels[i+2]];}
  }
  if(!n||!alpha||n/valid<.28)return;
  const f=Math.max(0,Math.min(1,t/n)),r=random(tx,ty,1);
  // More erosion toward the outside edge, at every height, not just below the face.
  if(r>.20+.80*Math.pow(f,.60)&&f<.88)return;
  for(let y=ty;y<y1;y++)for(let px=tx;px<x1;px++)if(px>=mid[y])md[(y*W+px)*4+3]=0;
  const col=pick||[Math.round(rr/alpha),Math.round(gg/alpha),Math.round(bb/alpha)];
  const avg=[Math.round(rr/alpha),Math.round(gg/alpha),Math.round(bb/alpha)];
  const X=cx/alpha/W-.5,Y=cy/alpha/H-.5;
  const size=Math.max(.003,Math.sqrt(n)/W),r2=random(tx,ty,2),r3=random(tx,ty,3);
  // Large pieces stay closer to the runner. Fine dust travels farther.
  const distance=.018+(.10+.46*f)*(.22+.78*r2)*(size>.035?.65:1);
  fragments.push({x:X+distance,y:Y+(r3-.5)*(.025+.11*f),size:size*(.80+.45*r),aspect:.55+random(tx,ty,5)*.8,angle:(random(tx,ty,6)-.5)*Math.PI,color:col,alpha:.72+.28*random(tx,ty,7),shape:random(tx,ty,8)});
  // Secondary fine chips have the same locally sampled skin/clothing colors.
  // Their spread grows to the right while retaining their original body height.
  const dust=size>.025?3:size>.013?2:1;
  for(let j=0;j<dust;j++){
   const a=random(tx,ty,11+j*5),b=random(tx,ty,12+j*5),c=random(tx,ty,13+j*5);
   fragments.push({x:X+.13+(.18+.84*f)*(.25+.75*a),y:Y+(b-.5)*(.045+.20*f),size:.0025+.012*c*c,aspect:.65+.7*b,angle:a*Math.PI,color:j%2?avg:col,alpha:.38+.57*(1-a*.55),shape:c});
  }
 }
 // Uneven subdivision: a mix of large fragments, medium chunks and tiny chips.
 const step=Math.max(5,Math.round(W*.072));
 for(let ty=0;ty<H;ty+=step)for(let tx=0;tx<W;tx+=step){
  const r=random(tx,ty,9),parts=r<.24?1:r<.58?2:r<.85?3:4;
  for(let iy=0;iy<parts;iy++)for(let ix=0;ix<parts;ix++){
   const a=tx+Math.floor(ix*step/parts),b=ty+Math.floor(iy*step/parts),tw=Math.floor((ix+1)*step/parts)-Math.floor(ix*step/parts),th=Math.floor((iy+1)*step/parts)-Math.floor(iy*step/parts);
   if(a<W&&b<H&&tw&&th)tile(a,b,tw,th);
  }
 }
 // Preserve full source detail in the intact body. Only the alpha mask is low-res.
 const body=document.createElement('canvas');body.width=source.width;body.height=source.height;const ctx=body.getContext('2d');ctx.drawImage(source,0,0);
 x.putImageData(mask,0,0);ctx.globalCompositeOperation='destination-in';ctx.imageSmoothingEnabled=true;ctx.drawImage(sample,0,0,body.width,body.height);ctx.globalCompositeOperation='source-over';
 releaseCanvas(sample);
 // Bound work on mobile, retaining fragments from top to bottom.
 const limit=1200,list=fragments.length<=limit?fragments:fragments.filter((_,i)=>Math.floor((i+1)*limit/fragments.length)>Math.floor(i*limit/fragments.length));
 return {canvas:body,fragments:list};
}
function drawDispersionParticles(ctx,fragments,w,h,opacity){
 if(!fragments?.length)return;
 ctx.save();ctx.shadowBlur=0;ctx.shadowColor='transparent';
 for(const p of fragments){
  const size=p.size*w,px=p.x*w,py=p.y*h;if(size<=0)continue;
  ctx.save();ctx.translate(px,py);ctx.rotate(p.angle);ctx.globalAlpha=opacity*p.alpha;
  ctx.fillStyle='rgb('+p.color.join(',')+')';
  // Broken polygons and a sprinkling of round dust; no generic template color.
  ctx.beginPath();
  if(p.shape<.19&&p.size<.018)ctx.ellipse(0,0,size*.50,size*p.aspect*.43,0,0,Math.PI*2);
  else{ctx.moveTo(-size*.53,-size*p.aspect*.21);ctx.lineTo(-size*.13,-size*p.aspect*.53);ctx.lineTo(size*.48,-size*p.aspect*.36);ctx.lineTo(size*.55,size*p.aspect*.16);ctx.lineTo(size*.08,size*p.aspect*.51);ctx.lineTo(-size*.43,size*p.aspect*.36);ctx.closePath();}
  ctx.fill();ctx.restore();
 }
 ctx.restore();
}

function creativeRaster(source,variant,back){
 if(variant===0||variant===12||variant===13||(!back&&variant>=8))return source;
 const key=variant+':'+back;let cache=creativeCache.get(source);if(cache?.key===key)return cache.canvas;
 if(variant===9&&back){const dispersion=buildDispersion(source);if(cache)releaseCanvas(cache.canvas);creativeCache.set(source,{key,...dispersion});return dispersion.canvas;}
 const c=document.createElement('canvas'),ratio=Math.min(1,((source.width>1600||source.height>1600)?Math.max(source.width,source.height):1600)/Math.max(source.width,source.height));c.width=Math.max(1,Math.round(source.width*ratio));c.height=Math.max(1,Math.round(source.height*ratio));const x=c.getContext('2d',{willReadFrequently:true});
 x.drawImage(source,0,0,c.width,c.height);const im=x.getImageData(0,0,c.width,c.height),d=im.data,W=c.width;
 for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;const r=d[i],g=d[i+1],b=d[i+2],v=(.299*r+.587*g+.114*b)/255;let R=r,G=g,B=b;
 if(variant===1){const q=z=>Math.round(z/51)*51;R=q(r);G=q(g);B=q(b);}
 if(variant===2){R=35+220*v;G=20+155*v;B=90+130*v;}
 if(variant===3){R=255*Math.pow(r/255,.78);G=255*Math.pow(g/255,1.3);B=255*Math.pow(b/255,.65);}
 if(variant===4){const px=(i/4)%W,py=Math.floor(i/4/W),step=Math.max(3,Math.round(W/110)),dot=Math.hypot(px%step-step/2,py%step-step/2)<(1-v)*step*.65;const f=dot?.48:1.08;R=r*f;G=g*f;B=b*f;}
 if(variant===5){const px=(i/4)%W,py=Math.floor(i/4/W),band=Math.floor((px+py*.65)/Math.max(1,W/8))%3;R=r*.75+[55,0,35][band];G=g*.75+[0,65,25][band];B=b*.75+[70,25,0][band];}
 if(variant===6){R=45+210*v;G=28+185*v;B=18+145*v;R=Math.round(R/32)*32;G=Math.round(G/32)*32;B=Math.round(B/32)*32;}
 if(variant===7){R=G=B=Math.max(0,Math.min(255,(v-.5)*300+128));}
 if(variant===8){R=40+215*v;G=35+130*v;B=110+120*(1-v);}

 if(variant===11){R=35+220*v;G=25+170*v;B=80+150*v;}
 const mix=back?1:.78;d[i]=r*(1-mix)+R*mix;d[i+1]=g*(1-mix)+G*mix;d[i+2]=b*(1-mix)+B*mix;}
 x.putImageData(im,0,0);
 if(back&&(variant===10||variant===11)){x.globalCompositeOperation='source-atop';x.globalAlpha=.65;x.drawImage(artwork,0,0,c.width,c.height);x.globalAlpha=1;x.globalCompositeOperation='source-over';}
 if(cache)releaseCanvas(cache.canvas);creativeCache.set(source,{key,canvas:c});return c;
}
function blendDirection(variant){return variant===12?1:variant===13?-1:0;}
function applyBackgroundFade(ctx,w,h,ww,hh,variant){
 ctx.save();ctx.globalCompositeOperation='destination-in';
 const bottom=ctx.createLinearGradient(0,h*.08,0,h*.5);
 bottom.addColorStop(0,'#fff');bottom.addColorStop(1,'transparent');
 ctx.fillStyle=bottom;ctx.fillRect(-ww/2-2,-hh/2-2,ww+4,hh+4);
 const dir=blendDirection(variant);
 if(dir){
  // Fade across the selected side of the portrait, not the whole certificate.
  // Preserve the head and opposite side. Leave room for the full-body runner.
  const side=ctx.createLinearGradient(-dir*w*.12,0,dir*w*.50,0);
  side.addColorStop(0,'rgba(255,255,255,1)');
  side.addColorStop(.40,'rgba(255,255,255,.78)');
  side.addColorStop(.72,'rgba(255,255,255,.27)');
  side.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=side;ctx.fillRect(-ww/2-2,-hh/2-2,ww+4,hh+4);
 }
 ctx.restore();
}
function drawLayer(frame,k,l,source){
 const back=k==='background'||k==='duplicate',w=l.cut.width*l.scale,h=l.cut.height*l.scale;
 const padX=w*(back?1.3:.15),padY=h*.18,ww=w+2*padX,hh=h+2*padY;
 const r=Math.min(Math.max(frame.sx,frame.sy),(back?3000:4000)/Math.max(ww,hh));
 const c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(ww*r));c.height=Math.max(1,Math.ceil(hh*r));
 const x=c.getContext('2d');x.setTransform(r,0,0,r,c.width/2,c.height/2);
 try{drawLayerEffects({ctx:x,sx:r,sy:r},k,{...l,x:0,y:0,rotation:0,opacity:1},source);
 if(back)applyBackgroundFade(x,w,h,ww,hh,effectVariant);
 const ctx=frame.ctx;ctx.save();ctx.translate(l.x*cfg.width,l.y*cfg.height);ctx.rotate(l.rotation);ctx.globalAlpha=l.opacity;ctx.drawImage(c,-c.width/r/2,-c.height/r/2,c.width/r,c.height/r);ctx.restore();}finally{releaseCanvas(c);}
}
function drawLayerEffects(frame,k,l,source){
 const {ctx,sx,sy}=frame;ctx.save();
 try{const w=l.cut.width*l.scale,h=l.cut.height*l.scale,u=Math.min(sx,sy),back=k==='background'||k==='duplicate',v=effectVariant,accent=effectColor(l);ctx.translate(l.x*cfg.width,l.y*cfg.height);ctx.rotate(l.rotation);ctx.globalAlpha=l.opacity;
 let styled=source;try{styled=creativeRaster(source,v,back);}catch{}
 if(back&&v===8){ctx.save();for(let i=12;i>=1;i--){ctx.globalAlpha=l.opacity*.065*(1-i/15);ctx.drawImage(styled,-w/2+w*i*.025,-h/2,w,h);}ctx.restore();}
 if(back&&v===9)drawDispersionParticles(ctx,creativeCache.get(source)?.fragments,w,h,l.opacity);
 if(back){ctx.globalAlpha=l.opacity;ctx.shadowColor=accent;ctx.shadowBlur=(v===3?65:28)*u;}
 else{ctx.save();ctx.globalAlpha=l.opacity*(v===3?.65:.3);ctx.shadowColor=v===3?'#6df5ff':accent;ctx.shadowBlur=(v===3?65:30)*u;ctx.drawImage(styled,-w/2,-h/2,w,h);ctx.restore();ctx.shadowColor='rgba(0,0,0,.35)';ctx.shadowBlur=18*u;ctx.shadowOffsetY=8*sy;}
 if(v===5&&!back){ctx.save();ctx.globalAlpha=l.opacity*.17;ctx.drawImage(styled,-w/2-w*.045,-h/2,w,h);ctx.drawImage(styled,-w/2+w*.045,-h/2,w,h);ctx.restore();}
 ctx.drawImage(styled,-w/2,-h/2,w,h);
 if(styled!==source&&source!==l.cut.preview){creativeCache.delete(source);releaseCanvas(styled);}
 }finally{ctx.restore();}
}
function finishDraw(frame){const {ctx}=frame;
if(foreground)ctx.drawImage(foreground,0,0);for(const rect of cfg.protectedArtwork||[]){const [x,y,w,h]=rect;if(cfg.artworkPlacement){ctx.save();try{ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();drawArtwork(ctx);}finally{ctx.restore();}}else ctx.drawImage(artwork,x,y,w,h,x,y,w,h);}
for(const t of cfg.text){const v=textValue(t);if(!v)continue;ctx.fillStyle=t.color||cfg.textColor||'#fff';ctx.textAlign=t.align||'center';ctx.textBaseline='alphabetic';let size=t.size;const font=t.font||cfg.fontFamily||'Arial';ctx.font=(t.weight||400)+' '+size+'px '+font;if(t.maxWidth&&ctx.measureText(v).width>t.maxWidth){size*=t.maxWidth/ctx.measureText(v).width;ctx.font=(t.weight||400)+' '+size+'px '+font;}ctx.fillText(v,t.x,t.y);}
}
function draw(target=canvas){
  if(!artwork||!row)return;
  const frame=beginDraw(target);
  for(const [k,l] of visibleLayers())if(l)drawLayer(frame,k,l,l.cut.preview);
  drawCertRoute(frame);
  finishDraw(frame);
  if(target===canvas&&editing&&selectedLayer()){const l=selectedLayer(),ctx=target.getContext('2d'),sx=target.width/cfg.width,sy=target.height/cfg.height,w=l.cut.width*l.scale,h=l.cut.height*l.scale;ctx.save();ctx.setTransform(sx,0,0,sy,0,0);ctx.translate(l.x*cfg.width,l.y*cfg.height);ctx.rotate(l.rotation);const u=cfg.width/Math.max(1,canvas.getBoundingClientRect().width);ctx.strokeStyle='#c4b5fd';ctx.lineWidth=1.5*u;ctx.setLineDash([5*u,3*u]);ctx.strokeRect(-w/2,-h/2,w,h);ctx.setLineDash([]);ctx.fillStyle='#181818';ctx.beginPath();ctx.arc(0,0,13*u,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.5*u;for(let i=0;i<4;i++){ctx.save();ctx.rotate(i*Math.PI/2);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-8*u);ctx.moveTo(-3*u,-5*u);ctx.lineTo(0,-8*u);ctx.lineTo(3*u,-5*u);ctx.stroke();ctx.restore();}ctx.restore();}
}
function reserveSaveSpace(){
 const hint=q('[data-save-hint]'),link=q('[data-download]');status.classList.add('cert-save-status-space');
 if(ios){hint.hidden=false;hint.style.visibility='hidden';}
 else{link.hidden=false;link.style.visibility='hidden';}
}
function restorePreviewAfterError(message){
 clearExport();reserveSaveSpace();canvas.hidden=false;status.textContent=message;try{ensurePreviewSize();draw();}catch{}
}
function exportImage(){
  const generation=exportGeneration, version=session;
  const current=()=>generation===exportGeneration&&version===session&&d.open&&!editing&&!busy&&(!pixelDrafts||q('[data-mode]').value==='standard');
  const selected=visibleLayers().filter(([,l])=>!!l);
  status.textContent='Preparing your full-resolution certificate…';
  void queueHeavyTask(async()=>{
    if(!current())return;
    let output;
    try{
      const size=exportDimensions(cfg.width,cfg.height);
      output=document.createElement('canvas');output.width=size.width;output.height=size.height;
      const frame=beginDraw(output);
      for(const [k,l] of selected){
        if(!current())return;
        const decoded=await openCutout(l.cut);
        let enhanced;try{if(!current())return;enhanced=pixHeroEnhanceCutout(decoded.image,l.scale*Math.max(frame.sx,frame.sy));drawLayer(frame,k,l,enhanced||decoded.image);}finally{releaseCanvas(enhanced);decoded.release();}
      }
      if(!current())return;
      drawCertRoute(frame);
      finishDraw(frame);
      // Encode the PNG before building a data URL; free the 20+ MP surface first.
      const png=await canvasBlob(output,'image/png');
      releaseCanvas(output);output=null;
      if(!current())return;
      const src=await blobDataURL(png);
      if(!current())return;
      if(typeof src!=='string'||!src.startsWith('data:image/png;base64,'))throw Error('PNG export failed');
      const link=q('[data-download]');link.href=src;link.download='PixHero-E-Certificate-'+row.runner.replace(/[^\p{L}\p{N}-]+/gu,'-')+'.png';
      // iOS holds on the original-resolution image. Android uses a small live
      // preview and the identical DOWNLOAD link, avoiding a second decoded 20 MP image.
      if(ios){
        // Keep the small canvas visible until the replacement has actually decoded.
        const onReady=()=>{if(!current()||out.src!==src)return;out.onload=out.onerror=null;out.hidden=false;canvas.hidden=true;releaseCanvas(canvas);q('[data-save-hint]').style.visibility='';status.textContent='';};
        out.onload=onReady;
        out.onerror=()=>{if(current())restorePreviewAfterError('Could not open the full-resolution certificate. Please try again.');};
        out.src=src;if(out.complete&&out.naturalWidth>0)onReady();
      }else{
        out.hidden=true;canvas.hidden=false;link.hidden=false;link.style.visibility='';status.textContent='';
      }
    }catch(error){
      if(current())restorePreviewAfterError('Could not create the 4,000 px full-resolution certificate. Please try again.');
    }finally{releaseCanvas(output);}
  }).catch(()=>{});
}
async function getModel(){
  if(!visionPromise)visionPromise=(async()=>{const root='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';const {FilesetResolver,PoseLandmarker}=await import(root+'/vision_bundle.mjs');const vision=await FilesetResolver.forVisionTasks(root+'/wasm');return {vision,PoseLandmarker};})().catch(e=>{visionPromise=null;throw e;});
  const {vision,PoseLandmarker}=await visionPromise;
  return PoseLandmarker.createFromOptions(vision,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',delegate:'CPU'},runningMode:'IMAGE',numPoses:3,outputSegmentationMasks:true,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45});
}
async function detectInWorker(source,job){
 if(!window.Worker||!window.OffscreenCanvas||!window.createImageBitmap)throw Error('Worker unavailable');
 const bitmap=await createImageBitmap(source);if(job.cancelled){bitmap.close();throw Error('Cancelled');}
 const code=`self.onmessage=async e=>{let model,res;try{const root='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';const {FilesetResolver,PoseLandmarker}=await import(root+'/vision_bundle.mjs');const vision=await FilesetResolver.forVisionTasks(root+'/wasm');const canvas=new OffscreenCanvas(e.data.width,e.data.height);canvas.getContext('2d').drawImage(e.data,0,0);e.data.close();model=await PoseLandmarker.createFromOptions(vision,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',delegate:'CPU'},canvas:new OffscreenCanvas(1,1),runningMode:'IMAGE',numPoses:3,outputSegmentationMasks:true,minPoseDetectionConfidence:.45,minPosePresenceConfidence:.45});res=model.detect(canvas);const masks=(res.segmentationMasks||[]).map(m=>({width:m.width,height:m.height,values:new Float32Array(m.getAsFloat32Array())}));self.postMessage({landmarks:res.landmarks,masks},masks.map(m=>m.values.buffer));}catch(e){self.postMessage({error:String(e)});}finally{res?.close?.();model?.close?.();}};`;
 const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));let worker;
 try{return await new Promise((resolve,reject)=>{let timer;const finish=(error,value)=>{clearTimeout(timer);worker?.terminate();job.stop=null;error?reject(error):resolve(value);};try{worker=new Worker(url,{type:'module'});}catch(e){bitmap.close();finish(e);return;}job.stop=()=>finish(Error('Cancelled'));worker.onmessage=e=>{const v=e.data;if(v.error)finish(Error(v.error));else finish(null,{landmarks:v.landmarks,segmentationMasks:v.masks.map(m=>({...m,getAsFloat32Array:()=>m.values}))});};worker.onerror=()=>finish(Error('Worker analysis unavailable'));timer=setTimeout(()=>finish(Error('Worker analysis timed out')),45000);worker.postMessage(bitmap,[bitmap]);});}finally{URL.revokeObjectURL(url);}
}
function poseScore(points){
 const ids=[11,12,23,24,25,26,27,28], ps=ids.map(i=>points[i]).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
 if(ps.length<6)return 0;
 const xs=ps.map(p=>p.x),ys=ps.map(p=>p.y),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
 return (Math.max(...ys)-Math.min(...ys))*Math.max(.15,1-Math.hypot(cx-.5,cy-.5))*ps.reduce((a,p)=>a+(p.visibility??1),0)/ps.length;
}
function fullBody(points){
 const inside=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=-.025&&p.x<=1.025&&p.y>=-.025&&p.y<=1.025;
 const ok=(i,t=.15)=>inside(points[i])&&(points[i].visibility??1)>=t&&(points[i].presence??1)>=t;
 const groups=[[0,2,5,7,8],[11,12],[23,24],[25,26],[27,29,31],[28,30,32]];
 if(!groups.every(g=>g.some(i=>ok(i))))return false;
 // Reject confidently predicted limbs well outside the frame, not low-confidence hidden joints.
 return ![0,11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32].some(i=>{const p=points[i];return p&&(p.visibility??1)>.55&&(p.presence??1)>.55&&!inside(p);});
}
// Rank the dominant person using their own segmentation mask rather than
// preferring a fully visible face. A hand or phone can partially cover the face.
function portraitPoseScore(points,mask){
 let area=0,cx=0;const w=mask?.width,h=mask?.height;
 if(w&&h){const values=mask.getAsFloat32Array(),step=Math.max(1,Math.floor(Math.min(w,h)/72));for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const a=values[y*w+x];if(a>.42){area+=a;cx+=a*x/w;}}}
 const sampledArea=area&&w&&h?area*Math.pow(Math.max(1,Math.floor(Math.min(w,h)/72)),2)/(w*h):0;
 const center=area?cx/area:.5;
 const shoulders=[points[11],points[12]].filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
 const heads=[0,1,2,3,4,5,6,7,8,9,10].map(i=>points[i]).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y));
 const span=shoulders.length&&heads.length?Math.max(0,shoulders.reduce((n,p)=>n+p.y,0)/shoulders.length-heads.reduce((n,p)=>n+p.y,0)/heads.length):0;
 return sampledArea*(1-.40*Math.abs(center-.5))+.18*span;
}
// Accept head-to-waist, head-to-thigh, head-to-knee and below-knee crops.
// Prefer positive image evidence of a crop over guesses about off-frame feet.
function backgroundPortrait(points,values,mw,mh){
 const inFrame=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=-.025&&p.x<=1.025&&p.y>=-.025&&p.y<=1.025;
 const confident=(p,min)=>inFrame(p)&&(p.visibility??1)>=min&&(p.presence??1)>=min;
 const supported=(p,threshold=.30,radius=.025)=>{
  if(!inFrame(p))return false;
  const x=Math.max(0,Math.min(mw-1,Math.round(p.x*(mw-1)))),y=Math.max(0,Math.min(mh-1,Math.round(p.y*(mh-1))));
  const r=Math.max(2,Math.round(Math.min(mw,mh)*radius));let best=0;
  for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++)if(x+dx>=0&&x+dx<mw&&y+dy>=0&&y+dy<mh)best=Math.max(best,values[(y+dy)*mw+x+dx]);
  return best>=threshold;
 };
 const usable=p=>inFrame(p)&&(confident(p,.12)||supported(p,.30,.045));
 const head=[0,1,2,3,4,5,6,7,8,9,10].map(i=>points[i]).filter(usable);
 const shoulders=[points[11],points[12]].filter(usable);
 if(!head.length||!shoulders.length)return false;
 const avgY=ps=>ps.reduce((sum,p)=>sum+p.y,0)/ps.length,sy=avgY(shoulders),hy=avgY(head);
 if(sy<=hy||1-sy<Math.max(.105,(sy-hy)*.72))return false;
 const hips=[points[23],points[24]].filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=-.25&&p.x<=1.25&&p.y>sy+.035&&p.y<=1.40);
 if(hips.length&&1-sy<.58*(avgY(hips)-sy))return false;
 if(!hips.length&&1-sy<Math.max(.17,(sy-hy)*1.18))return false;
 // A segmented figure cut off by the bottom edge is strong evidence of a
 // partial-body photo, even if the model hallucinated feet inside the image.
 // Soft/dark lower clothing may fade out slightly before the actual edge.
 let last=-1,lowerRows=0,nearRows=0;
 for(let y=Math.max(0,Math.floor(mh*.86));y<mh;y++){
  let width=0;for(let x=0;x<mw;x++)if(values[y*mw+x]>.26)width++;
  if(width>=Math.max(2,Math.ceil(mw*.012))){last=y;if(y>=mh*.90)lowerRows++;if(y>=mh*.955)nearRows++;}
 }
 const lowerEdge=last/(Math.max(1,mh-1)),reachesEdge=nearRows>=Math.max(1,Math.floor(mh*.012));
 const predictedPastEdge=[27,28,29,30,31,32].some(i=>{const p=points[i];return p&&Number.isFinite(p.y)&&p.y>1.005;});
 const cropEvidence=reachesEdge||(lowerEdge>=.925&&lowerRows>=Math.max(2,Math.floor(mh*.025))&&predictedPastEdge);
 if(!cropEvidence)return false;
 // Only reliable, supported foot landmarks well inside the frame are a veto.
 // Never veto based on one uncertain or extrapolated ankle near the crop line.
 const realFoot=(ankle,heel,toe)=>{
  const a=points[ankle],h=points[heel],t=points[toe];
  if(!confident(a,.52)||!supported(a,.42,.018)||a.y>.955)return false;
  const tips=[h,t].filter(p=>confident(p,.52)&&supported(p,.42,.018)&&p.y<.965);
  if(!tips.length)return false;
  return tips.some(p=>Math.hypot(p.x-a.x,p.y-a.y)>.008&&Math.hypot(p.x-a.x,p.y-a.y)<.20);
 };
 const left=realFoot(27,29,31),right=realFoot(28,30,32);
 if(left&&right)return false;
 // Tight full-body framing: high-confidence paired heels and toes still veto.
 // Preserve real cropped calves by ignoring feet estimated right at the border.
 const definiteFoot=(ankle,heel,toe)=>[ankle,heel,toe].every(i=>confident(points[i],.82)&&supported(points[i],.48,.012))&&points[ankle].y<.91&&Math.max(points[heel].y,points[toe].y)<.99&&Math.hypot(points[toe].x-points[heel].x,points[toe].y-points[heel].y)>.012;
 if(definiteFoot(27,29,31)&&definiteFoot(28,30,32))return false;
 return true;
}
// For background portraits only: limit a longer crop to just above the knees.
// Coordinates remain in the original upload's normalized image space.
function backgroundCropBottom(points,values,mw,mh){
 const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
 const inX=p=>finite(p)&&p.x>=-.025&&p.x<=1.025;
 const confidence=p=>Math.min(p.visibility??1,p.presence??1);
 const reliable=(p,min=.20)=>inX(p)&&confidence(p)>=min;
 const avgY=ps=>ps.reduce((n,p)=>n+p.y,0)/ps.length;
 const shoulders=[points[11],points[12]].filter(p=>reliable(p,.15)&&p.y>=0&&p.y<=1.05);
 const hips=[points[23],points[24]].filter(p=>reliable(p,.15)&&p.y>=0&&p.y<=1.10);
 const sy=shoulders.length?avgY(shoulders):null,hy=hips.length?avgY(hips):null;
 if(hy!==null&&hy>=.94)return 1; // A waist-length upload is already short enough.
 const torso=sy!==null&&hy!==null&&hy>sy+.06?hy-sy:null;
 const supported=p=>{
  if(!inX(p)||p.y<0||p.y>=1)return false;
  const x=Math.round(Math.max(0,Math.min(1,p.x))*(mw-1)),y=Math.round(p.y*(mh-1)),r=Math.max(2,Math.round(Math.min(mw,mh)*.03));
  let best=0;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++)if(x+dx>=0&&x+dx<mw&&y+dy>=0&&y+dy<mh)best=Math.max(best,values[(y+dy)*mw+x+dx]);
  return best>=.32;
 };
 const knees=[points[25],points[26]].filter(p=>reliable(p,.18)&&p.y>=0&&p.y<1&&supported(p)&&(!torso||hy===null||p.y>hy+torso*.15));
 if(knees.length){
  // Use the higher knee to avoid leaving a visible knee in a staggered running pose.
  const knee=Math.min(...knees.map(p=>p.y));
  const gap=hy===null?0.12:Math.max(.05,knee-hy);
  const margin=Math.max(.012,Math.min(.035,gap*.10));
  return Math.max(hy===null?.20:Math.min(.98,hy+.02),Math.min(1,knee-margin));
 }
 // If knees really are outside the image, preserve the existing shorter crop.
 const predicted=[points[25],points[26]].filter(p=>inX(p)&&p.y>=1.005);
 if(predicted.length&&predicted.length===[points[25],points[26]].filter(inX).length)return 1;
 // A low-confidence landmark may be hidden by dark sportswear. Use a conservative
 // above-knee estimate only when both torso and a substantial lower body are visible.
 if(torso&&hy!==null&&1-hy>torso*.67&&hips.some(p=>confidence(p)>=.35)){
  const estimate=hy+torso*.59;
  const plausible=[points[25],points[26]].filter(p=>inX(p)&&p.y>hy+torso*.30&&p.y<1&&supported(p));
  const guessed=plausible.length?Math.min(...plausible.map(p=>p.y))-Math.max(.012,Math.min(.035,torso*.065)):estimate;
  return Math.max(hy+.02,Math.min(1,estimate,guessed));
 }
 return 1;
}
async function cutout(image,strict,job){
let model,source,mc,c,preview,res,accepted=false;
function releaseAnalysis(){
  if(res){try{if(res.close)res.close();else for(const m of res.segmentationMasks||[])m.close?.();}catch{}res=null;}
  if(model){try{model.close?.();}catch{}model=null;}
  releaseCanvas(source);source=null;releaseCanvas(mc);mc=null;
}
try{
  const w=image.naturalWidth,h=image.naturalHeight,ratio=Math.min(1,960/Math.max(w,h));
  source=document.createElement('canvas');source.width=Math.max(1,Math.round(w*ratio));source.height=Math.max(1,Math.round(h*ratio));
  const sctx=source.getContext('2d');sctx.drawImage(image,0,0,source.width,source.height);
  try{res=await detectInWorker(source,job);}catch(e){if(job.cancelled)throw e;try{model=await getModel();}catch{throw Error('Photo analysis could not load. Check your connection and try again.');}await yieldUI();if(job.cancelled)throw Error('Cancelled');res=model.detect(source);}await yieldUI();if(job.cancelled)throw Error('Cancelled');const poses=res.landmarks||[],masks=res.segmentationMasks||[];const ranked=poses.map((p,i)=>({i,score:job.slot==='background'?(masks[i]?portraitPoseScore(p,masks[i]):-1):poseScore(p)})).filter(p=>masks[p.i]).sort((a,b)=>b.score-a.score),chosen=ranked[0]?.i;if(chosen==null)throw Error(strict?'Full-body photo required. Use a clear finish line photo with one runner and all body parts visible.':'Use another photo with one clearly visible runner.');if(strict&&!fullBody(poses[chosen]))throw Error('Full-body photo required. A body part may be cropped or obscured. Please choose another finish line photo.');const mask=masks[chosen], mw=mask.width,mh=mask.height;let values=mask.getAsFloat32Array();if(!mw||!mh||values.length!==mw*mh)throw Error('Could not remove the background. Please choose another photo.');
if(strict){const joints=[11,12,23,24,25,26,27,28];const radius=Math.max(3,Math.round(Math.min(mw,mh)*.012));let misses=0;for(const j of joints){const p=poses[chosen][j],x=Math.round(p.x*(mw-1)),y=Math.round(p.y*(mh-1));let best=0;for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++)if(x+dx>=0&&x+dx<mw&&y+dy>=0&&y+dy<mh)best=Math.max(best,values[(y+dy)*mw+x+dx]);if(best<.35)misses++;}if(misses>4)throw Error('Could not isolate the complete runner. Please choose a clearer finish line photo.');}
if(job.slot==='background'&&!backgroundPortrait(poses[chosen],values,mw,mh))throw Error('Please use a half-body or three-quarter-body photo, cropped anywhere from the waist to below the knees, without showing the entire body.');
// Validate the entire original image first; a full-body image cannot bypass
// validation by having its legs automatically cropped.
const cropBottom=job.slot==='background'?backgroundCropBottom(poses[chosen],values,mw,mh):1;
const maskBottom=Math.min(mh,Math.max(1,Math.ceil(cropBottom*mh)));
// Use only the human segmentation mask. Never add finish ribbons or other objects.
let x0=mw,y0=mh,x1=-1,y1=-1,count=0;mc=document.createElement('canvas');mc.width=mw;mc.height=mh;const mctx=mc.getContext('2d'), pixels=mctx.createImageData(mw,mh);for(let y=0;y<maskBottom;y++)for(let x=0;x<mw;x++){const i=y*mw+x,v=values[i];if(v>.55){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);count++;}pixels.data[i*4+3]=Math.round(255*Math.max(0,Math.min(1,(v-.28)/.48)));}if(count<mw*mh*.015||count>mw*mh*.94||x1<=x0||y1<=y0)throw Error('Could not remove the background cleanly. Please choose another photo.');
mctx.putImageData(pixels,0,0);
await yieldUI();if(job.cancelled)throw Error('Cancelled');
const pad=4/ratio,left=Math.max(0,Math.floor(x0/mw*w-pad)),top=Math.max(0,Math.floor(y0/mh*h-pad)),right=Math.min(w,Math.ceil((x1+1)/mw*w+pad)),bottom=Math.min(h,Math.floor(cropBottom*h),Math.ceil((y1+1)/mh*h+pad));
const cw=right-left,ch=bottom-top,detailScale=Math.min(1,4000/Math.max(cw,ch),Math.sqrt(8000000/(cw*ch)));
c=document.createElement('canvas');c.width=Math.max(1,Math.round(cw*detailScale));c.height=Math.max(1,Math.round(ch*detailScale));
const cc=c.getContext('2d');cc.imageSmoothingEnabled=true;cc.imageSmoothingQuality='high';cc.drawImage(image,left,top,cw,ch,0,0,c.width,c.height);
const originalBlob=await canvasBlob(c,'image/png');
cc.globalCompositeOperation='destination-in';cc.drawImage(mc,left/w*mw,top/h*mh,cw/w*mw,ch/h*mh,0,0,c.width,c.height);
cc.globalCompositeOperation='source-over';
const facePoints=poses[chosen].slice(0,11).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.visibility??1)>.25);
const face=facePoints.length?{x:clamp((facePoints.reduce((a,p)=>a+p.x,0)/facePoints.length*w-left)/cw,0,1),y:clamp((facePoints.reduce((a,p)=>a+p.y,0)/facePoints.length*h-top)/ch,0,1),rx:Math.max(.035,Math.min(.45,(Math.max(...facePoints.map(p=>p.x))-Math.min(...facePoints.map(p=>p.x)))*w/cw*.85)),ry:Math.max(.025,Math.min(.35,(Math.max(...facePoints.map(p=>p.y))-Math.min(...facePoints.map(p=>p.y)))*h/ch*1.2))}:null;
releaseAnalysis();image.removeAttribute('src');
const width=c.width,height=c.height,ps=Math.min(1,CUTOUT_PREVIEW_EDGE/Math.max(width,height));
preview=document.createElement('canvas');preview.width=Math.max(1,Math.round(width*ps));preview.height=Math.max(1,Math.round(height*ps));
const pc=preview.getContext('2d');pc.imageSmoothingEnabled=true;pc.imageSmoothingQuality='high';pc.drawImage(c,0,0,preview.width,preview.height);
await yieldUI();if(job.cancelled)throw Error('Cancelled');const blob=await canvasBlob(c,'image/png');if(job.cancelled)throw Error('Cancelled');accepted=true;return {width,height,preview,blob,face,originalBlob,initialBlob:blob};
}finally{releaseAnalysis();releaseCanvas(c);if(!accepted)releaseCanvas(preview);}}

for(const k of slots){
 const f=q('[data-file="'+k+'"]'),card=q('[data-shot="'+k+'"]'),err=card.querySelector('[data-error]'),msg=card.querySelector('[data-status]');
 card.querySelector('[data-choose]').onclick=()=>{cancelUpload();sync();f.value='';f.click();};
 f.onchange=async()=>{const file=f.files?.[0];if(!file)return;f.value='';cancelUpload();const tick=session,job={slot:k,cancelled:false,stop:null};uploadJob=job;busy=true;err.textContent='';msg.textContent='Checking photo and removing background…';sync();const current=()=>tick===session&&uploadJob===job&&!job.cancelled;
 try{if(file.size>30*1024*1024)throw Error('Choose an image smaller than 30 MB.');const cut=await queueHeavyTask(async()=>{if(!current())return null;const url=URL.createObjectURL(file);let image;try{image=await loadImage(url);if(!current())return null;return await cutout(image,k==='main',job);}finally{image?.removeAttribute('src');URL.revokeObjectURL(url);}});if(!cut)return;if(!current()){releaseCanvas(cut.preview);cut.blob=null;return;}const before={...layers};layers[k]=layerDefaults(k,cut);releaseUnusedCuts(before,layers);active=k;editing=false;hintDismissed=false;msg.textContent='Photo accepted.';}catch(e){if(current()){err.textContent=e.message||'Could not remove the background. Please choose another photo.';msg.textContent=layers[k]?'Photo accepted.':'';}}finally{if(current()){uploadJob=null;busy=false;if(layers.main&&layers.background)optimizePhotos(true);sync();}}};
 q('[data-remove="'+k+'"]').onclick=()=>{if(uploadJob&&(uploadJob.slot===k||k==='main'||(k==='background'&&uploadJob.slot==='action')))cancelUpload();const before={...layers};delete layers[k];if(k==='main'){for(const t of ['duplicate','background','action'])delete layers[t];for(const t of slots){q('[data-shot="'+t+'"] [data-status]').textContent='';q('[data-shot="'+t+'"] [data-error]').textContent='';}}else if(k==='background'){delete layers.action;q('[data-shot="action"] [data-status]').textContent='';q('[data-shot="action"] [data-error]').textContent='';}releaseUnusedCuts(before,layers);msg.textContent='';err.textContent='';sync();};
}
let resumePositionEditing=false;
q('[data-mode]').onchange=async()=>{
 const mode=q('[data-mode]'),version=session,wasEditing=editing;
 if(mode.value==='standard'){
   resumePositionEditing=wasEditing;editing=false;
   if(pixelDrafts){mode.disabled=true;pixelLock(true);try{await parkPixel();if(version!==session)return;}catch(e){if(version===session){mode.value='personalized';editing=wasEditing;q('[data-pixel-status]').textContent=e.message;pixelLock(false);mode.disabled=false;}return;}}
   sync();
 }else{
   editing=resumePositionEditing;resumePositionEditing=false;
   if(pixelDrafts){editing=false;await openPixel(pixelSelected);return;}
   sync();
 }
};q('[data-opacity]').oninput=()=>{if(selectedLayer()){selectedLayer().opacity=Number(q('[data-opacity]').value)/100;q('[data-opacity-label]').textContent=q('[data-opacity]').value+'%';draw();}};
let layoutVariant=-1;
function optimizePhotos(initial=false){
 const entries=visibleLayers().filter(([,l])=>l);if(entries.length<2)return;
 const g=photoGroupBounds(cfg),W=cfg.width,H=cfg.height,gw=g.right-g.left,gh=g.bottom-g.top;
 const previous=layoutVariant;layoutVariant=(layoutVariant+1+Math.floor(Math.random()*5))%6;if(layoutVariant===previous)layoutVariant=(layoutVariant+1)%6;
 // Keep the chosen creative style; randomize composition only.
 // Six distinct composition targets, mirrored for left-side artwork.
 const styles=[ [.32,.69,.78,.66,.50,.80], [.62,.25,.77,.61,.39,.78], [.40,.76,.66,.58,.56,.88], [.70,.32,.68,.64,.48,.84], [.28,.66,.73,.55,.62,.90], [.55,.18,.70,.57,.28,.82] ];
 const [mx,ax,mh,ah,bx,bh]=styles[layoutVariant],left=(g.left+g.right)/2<.5;
 const targetX=x=>g.left+(left?1-x:x)*gw;
 const mainHeight=Math.min(mh*gh,.76*gh),actionHeight=Math.max(.72*mainHeight,ah*gh),backHeight=Math.max(1.30*mainHeight,1.02*gh);
 const rect=l=>({x:l.x-l.cut.width*l.scale/(2*W),y:l.y-l.cut.height*l.scale/(2*H),w:l.cut.width*l.scale/W,h:l.cut.height*l.scale/H});
 const face=l=>{const r=rect(l),f=l.cut.face||{x:.5,y:.14,rx:.15,ry:.09};return {x:r.x+(f.x-f.rx)*r.w,y:r.y+(f.y-f.ry)*r.h,w:2*f.rx*r.w,h:2*f.ry*r.h};};
 const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
 const targets=entries.map(([k,l])=>{const back=k==='background',main=k==='main',h=back?backHeight:main?mainHeight:actionHeight;return {...l,rotation:0,scale:h*H/l.cut.height,x:targetX(back?bx:main?mx:ax),y:back?g.top+h/2+.025*gh:g.bottom-h/2-(main?0:.025*gh),opacity:back?.5:main?1:.95};});
 const dir=blendDirection(effectVariant),mainIndex=entries.findIndex(([k])=>k==='main'),backIndex=entries.findIndex(([k])=>k==='background'),actionIndex=entries.findIndex(([k])=>k==='action');
 if(dir&&mainIndex>=0&&backIndex>=0){
  const main=targets[mainIndex],back=targets[backIndex];
  const fitX=(l,v)=>{const w=rect(l).w;return w>=gw?(g.left+g.right)/2:clamp(v,g.left+w/2,g.right-w/2);};
  // Right/left are absolute, regardless of which side of the template holds the photos.
  back.x=fitX(back,(g.left+g.right)/2-dir*.10*gw);
  const gap=Math.min(.32*rect(back).w,.39*gw);
  main.x=fitX(main,back.x+dir*gap);
  if(dir*(main.x-back.x)<gap*.65)back.x=fitX(back,main.x-dir*gap);
  if(actionIndex>=0){const a=targets[actionIndex];a.x=fitX(a,main.x-dir*.10*gw);}
 }
 // Measure the actual rendered text, not the entire text container.
 const ctx=canvas.getContext('2d'), textRects=[];
 ctx.save();for(const t of cfg.text){const v=textValue(t);if(!v)continue;ctx.font=(t.weight||400)+' '+t.size+'px '+(t.font||cfg.fontFamily||'Arial');let m=ctx.measureText(v),size=t.size;if(t.maxWidth&&m.width>t.maxWidth){size*=t.maxWidth/m.width;ctx.font=(t.weight||400)+' '+size+'px '+(t.font||cfg.fontFamily||'Arial');m=ctx.measureText(v);}const align=t.align||'center',x=t.x-(align==='center'?m.width/2:['right','end'].includes(align)?m.width:0),pad=size*.12;textRects.push({x:(x-pad)/W,y:(t.y-(m.actualBoundingBoxAscent||size*.8)-pad)/H,w:(m.width+2*pad)/W,h:((m.actualBoundingBoxAscent||size*.8)+(m.actualBoundingBoxDescent||size*.2)+2*pad)/H});}ctx.restore();
 const samples=targets.map((l,i)=>{const out=[];for(const factor of (entries[i][0]==='background'?[1,1.08,1.16]:[1,.92,.84]))for(const dx of [0,-.08,.08,-.16,.16,-.24,.24])for(const dy of [0,-.06,.06,-.12,.12]){const v={...l,scale:l.scale*factor,x:l.x+dx*gw,y:l.y+dy*gh},r=rect(v);v.x=r.w>gw?(g.left+g.right)/2:clamp(v.x,g.left+r.w/2,g.right-r.w/2);v.y=r.h>gh?(g.top+g.bottom)/2:clamp(v.y,g.top+r.h/2,g.bottom-r.h/2);out.push(v);}return out;});
 function score(ls){let cost=0;const main=ls[entries.findIndex(([k])=>k==='main')],back=ls[entries.findIndex(([k])=>k==='background')],action=ls[entries.findIndex(([k])=>k==='action')];if(main&&back&&rect(back).h<1.30*rect(main).h)return 1e6;if(main&&action&&rect(action).h<.72*rect(main).h)return 1e6;
 if(dir&&main&&back){
  const bw=rect(back).w,mw=rect(main).w,delta=dir*(main.x-back.x),desired=Math.min(.32*bw,.39*gw);
  // Prefer the center of the full-body runner inside the faded region. Preserve
  // overlap instead of separating the pair or reversing the selected direction.
  cost+=85*Math.abs(delta-desired)/Math.max(.001,gw);
  if(delta<=0)cost+=900+900*Math.abs(delta)/Math.max(.001,gw);
  const minGap=Math.min(.16*bw,.18*gw);
  if(delta<minGap)cost+=350*(minGap-delta)/Math.max(.001,gw);
  const overlapLimit=(bw+mw)/2;
  if(delta>overlapLimit)cost+=400*(delta-overlapLimit)/Math.max(.001,gw);
 }
 for(let i=0;i<ls.length;i++){const a=ls[i],ar=rect(a),af=face(a),t=targets[i],body={...ar,h:ar.h*.72},legs={...ar,y:ar.y+ar.h*.72,h:ar.h*.28};cost+=2*Math.hypot((a.x-t.x)/gw,(a.y-t.y)/gh)+4*Math.abs(1-a.scale/t.scale);for(const tr of textRects){const area=Math.max(1e-8,tr.w*tr.h);cost+=85*overlap(af,tr)/area+18*overlap(body,tr)/area+1.5*overlap(legs,tr)/area;}for(let j=i+1;j<ls.length;j++){const b=ls[j],br=rect(b),bf=face(b);cost+=80*overlap(af,bf)/Math.max(1e-8,Math.min(af.w*af.h,bf.w*bf.h));cost+=3*overlap(af,br)/Math.max(1e-8,af.w*af.h);const gap=Math.hypot(Math.max(0,ar.x-br.x-br.w,br.x-ar.x-ar.w)/gw,Math.max(0,ar.y-br.y-br.h,br.y-ar.y-ar.h)/gh);cost+=22*gap;}}return cost;}
 let best=samples.map(a=>a[0]),bestScore=score(best);for(let pass=0;pass<3;pass++)for(let i=0;i<best.length;i++)for(const v of samples[i]){const trial=best.slice();trial[i]=v;const c=score(trial);if(c<bestScore){best=trial;bestScore=c;}}
 entries.forEach(([k],i)=>layers[k]=best[i]);if(!initial)sync();
}
function refreshPhotoLayout(){
 const frame=q('[data-frame]');if(frame.hidden)return;
 const bounds=()=>{const dialog=d.getBoundingClientRect(),header=d.querySelector('header').getBoundingClientRect();return {top:Math.max(dialog.top,header.bottom),bottom:dialog.bottom};};
 const before=frame.getBoundingClientRect(),viewport=bounds();
 const visible=Math.max(0,Math.min(before.bottom,viewport.bottom)-Math.max(before.top,viewport.top));
 const available=Math.max(1,viewport.bottom-viewport.top);
 // Preserve the viewer's position if the preview is already substantially visible.
 const keep=visible>=Math.min(before.height,available)*.55,offset=before.top-viewport.top;
 if(ios||window.matchMedia?.('(pointer: coarse)').matches){document.activeElement?.blur?.();}
 optimizePhotos(true);sync();
 const version=session,generation=exportGeneration;
 requestAnimationFrame(()=>{
  if(version!==session||generation!==exportGeneration||!d.open||frame.hidden)return;
  const now=frame.getBoundingClientRect(),v=bounds(),height=v.bottom-v.top;
  // Otherwise reveal the preview without moving focus or scrolling the underlying page.
  const target=keep?v.top+offset:now.height<=height-12?v.bottom-now.height-8:v.top+6;
  d.scrollTop+=now.top-target;
 });
}
q('[data-photo-layout]').onchange=()=>{effectVariant=Number(q('[data-photo-layout]').value);refreshPhotoLayout();};
let previewHold=0,previewRestore=0,previewStart=null,previewQualified=false;
function stopPreviewHold(){clearTimeout(previewHold);previewStart=null;if(!previewQualified)return;previewQualified=false;clearTimeout(previewRestore);previewRestore=setTimeout(()=>{if(d.open&&!editing&&!q('[data-edit]').hidden)q('[data-hint]').hidden=false;},2000);}
function startPreviewHold(x,y){if(editing)return;stopPreviewHold();previewStart=[x,y];previewHold=setTimeout(()=>{if(!editing&&d.open){previewQualified=true;clearTimeout(previewRestore);q('[data-hint]').hidden=true;}},1000);}
function movePreviewHold(x,y){if(previewStart&&!previewQualified&&Math.hypot(x-previewStart[0],y-previewStart[1])>12)stopPreviewHold();}
const previewFrame=q('[data-frame]');
previewFrame.addEventListener('touchstart',e=>{if(e.touches.length===1)startPreviewHold(e.touches[0].clientX,e.touches[0].clientY);else stopPreviewHold();},{passive:true});
previewFrame.addEventListener('touchmove',e=>{if(e.touches.length===1)movePreviewHold(e.touches[0].clientX,e.touches[0].clientY);},{passive:true});
for(const ev of ['touchend','touchcancel'])previewFrame.addEventListener(ev,stopPreviewHold,{passive:true});
previewFrame.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch')startPreviewHold(e.clientX,e.clientY);});
previewFrame.addEventListener('pointermove',e=>{if(e.pointerType!=='touch')movePreviewHold(e.clientX,e.clientY);});
for(const ev of ['pointerup','pointercancel','pointerleave'])previewFrame.addEventListener(ev,e=>{if(e.pointerType!=='touch')stopPreviewHold();});
q('[data-edit]').onclick=()=>{editing=true;hintDismissed=false;sync();};q('[data-apply]').onclick=()=>{editing=false;sync();};q('[data-reset]').onclick=refreshPhotoLayout;
function hideGuides(){q('[data-guide-x]').hidden=true;q('[data-guide-y]').hidden=true;}
function showGuide(axis,value){const el=q('[data-guide-'+axis+']');el.hidden=value==null;if(value!=null)el.style[axis==='x'?'left':'top']=(value*100)+'%';}
function layerHalfExtents(l,W,H){
 const c=Math.abs(Math.cos(l.rotation)),s=Math.abs(Math.sin(l.rotation)),w=l.cut.width*l.scale,h=l.cut.height*l.scale;
 return {x:(w*c+h*s)/(2*W),y:(w*s+h*c)/(2*H)};
}
function snapAxis(center,half,targets,threshold){
  let best=null;
  for(const target of targets){if(target<0||target>1)continue;for(const offset of [-half,0,half]){
    const delta=target-center-offset;
    if(Math.abs(delta)<=threshold&&(!best||Math.abs(delta)<Math.abs(best.delta)))best={delta,line:target};
  }}
  return best?{value:clamp(center+best.delta,0,1),line:best.line}:{value:center,line:null};
}
function snapDraggedLayer(l){
 const rect=canvas.getBoundingClientRect(),g=photoGroupBounds(cfg),h=layerHalfExtents(l,cfg.width,cfg.height);
 const role=active==='duplicate'?'background':active,a=cfg.photos[role]||{x:.5,y:.5};
 const x=[.5,g.left,g.right,(g.left+g.right)/2,a.x],y=[.5,g.top,g.bottom,a.y];
 for(const [k,other] of visibleLayers()){if(k===active||!other)continue;const ext=layerHalfExtents(other,cfg.width,cfg.height);x.push(other.x-ext.x,other.x,other.x+ext.x);y.push(other.y-ext.y,other.y,other.y+ext.y);}
 // 7 screen-pixel capture radius: a subtle snap, easy to drag away from.
 const sx=snapAxis(l.x,h.x,x,7/Math.max(1,rect.width)),sy=snapAxis(l.y,h.y,y,7/Math.max(1,rect.height));
 l.x=sx.value;l.y=sy.value;showGuide('x',sx.line);showGuide('y',sy.line);
}
function framePoint(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width*cfg.width,y:(e.clientY-r.top)/r.height*cfg.height};}
function snapshot(){const p=[...pointers.values()],l=selectedLayer();if(!l||!p.length){gesture=null;return;}const a=p[0],b=p[1];gesture={x:l.x,y:l.y,scale:l.scale,rotation:l.rotation,cx:b?(a.x+b.x)/2:a.x,cy:b?(a.y+b.y)/2:a.y,dist:b?Math.hypot(b.x-a.x,b.y-a.y):0,angle:b?Math.atan2(b.y-a.y,b.x-a.x):0};}
function hitPhoto(p){if(routeLayer&&Math.hypot(p.x-routeLayer.x*cfg.width,p.y-routeLayer.y*cfg.height)<cfg.width*.025)return 'route';let fallback=null;for(const [k,l] of visibleLayers().slice().reverse()){if(!l)continue;const dx=p.x-l.x*cfg.width,dy=p.y-l.y*cfg.height,c=Math.cos(l.rotation),s=Math.sin(l.rotation),x=(dx*c+dy*s)/l.scale+l.cut.width/2,y=(-dx*s+dy*c)/l.scale+l.cut.height/2;if(x<0||y<0||x>=l.cut.width||y>=l.cut.height)continue;fallback=fallback||k;const im=l.cut.preview;try{const sample=document.createElement('canvas');sample.width=sample.height=1;const ctx=sample.getContext('2d');ctx.drawImage(im,x/l.cut.width*im.width,y/l.cut.height*im.height,1,1,0,0,1,1);if(ctx.getImageData(0,0,1,1).data[3]<30)continue;}catch{}return k;}if(routeLayer){const l=routeLayer;if(Math.abs(p.x-l.x*cfg.width)<=l.cut.width*l.scale/2&&Math.abs(p.y-l.y*cfg.height)<=l.cut.height*l.scale/2)return 'route';}return fallback;}

let pixelState=null,pixelEpoch=0,pixelDrafts=null,pixelSelected='main',pixelWorking=false;
const pixelCanvas=q('[data-pixel-canvas]'),pixelPanel=q('[data-pixel-panel]'),pixelScroll=q('[data-pixel-scroll]');
const pixelPointers=new Map();
let pixelPinch=null,pixelGestureBlocked=false,pixelHintTimer=0;
function pixelLock(locked){pixelWorking=locked;for(const sel of ['[data-pixel-select]','[data-pixel-apply]','[data-pixel-cancel]','[data-pixel-erase]','[data-pixel-restore]','[data-brush]','[data-pixel-reset]'])q(sel).disabled=locked;pixelHistoryButtons();}
function pixelHistoryButtons(){const s=pixelState;q('[data-pixel-undo]').disabled=pixelWorking||!s?.undo.length;q('[data-pixel-redo]').disabled=pixelWorking||!s?.redo.length;}
function releasePixelState(){
 pixelEpoch++;clearTimeout(pixelHintTimer);pixelPointers.clear();pixelPinch=null;pixelGestureBlocked=false;
 if(pixelState){releaseCanvas(pixelState.source);releaseCanvas(pixelState.work);pixelState=null;}
 releaseCanvas(pixelCanvas);pixelCanvas.style.width='100%';pixelScroll.scrollLeft=pixelScroll.scrollTop=0;
}
function closePixel(){releasePixelState();pixelDrafts=null;pixelPanel.hidden=true;pixelLock(false);}
async function pixelBitmap(blob){return openCutout({blob});}
async function pixelLoadCanvas(c,blob,width,height){const obj=await pixelBitmap(blob);try{c.width=width;c.height=height;c.getContext('2d').drawImage(obj.image,0,0,width,height);}finally{obj.release();}}
function pixelRender(){if(!pixelState)return;const x=pixelCanvas.getContext('2d');x.clearRect(0,0,pixelCanvas.width,pixelCanvas.height);x.drawImage(pixelState.work,0,0,pixelCanvas.width,pixelCanvas.height);}
function showPixelPanel(){
 q('[data-photos]').hidden=true;q('[data-edit]').hidden=true;q('[data-adjust]').hidden=true;q('[data-optimize]').hidden=true;q('[data-reset]').hidden=true;q('[data-pixel-open]').hidden=true;
 q('[data-frame]').hidden=true;clearExport();status.textContent='';pixelPanel.hidden=false;
}
function pixelView(){return {zoom:pixelState?.zoom||1,left:pixelScroll.scrollLeft,top:pixelScroll.scrollTop};}
// Keep each uncommitted photo as compressed PNG; only the selected photo has full-resolution canvases.
// Histories use alpha bytes, capped to three steps per photo; no duplicate RGBA canvases per slot.
async function stashPixel(){
 const state=pixelState;if(!state||!pixelDrafts)return;
 cancelPixelStroke();const draft=pixelDrafts.get(state.key);
 if(!draft||draft.cut!==state.cut)return;
 if(state.dirty){const blob=await canvasBlob(state.work,'image/png');if(pixelState!==state||!pixelDrafts)throw Error('Photo editor was closed.');draft.blob=blob;}
 draft.undo=state.undo;draft.redo=state.redo;draft.mode=state.mode;draft.view=pixelView();
}
async function parkPixel(){await stashPixel();releasePixelState();pixelPanel.hidden=true;pixelLock(false);}
async function openPixel(key){
 const cut=layers[key]?.cut;if(editing||!cut?.originalBlob||!pixelDrafts)return;
 const version=session, draft=pixelDrafts.get(key)||{cut,blob:null,undo:[],redo:[],mode:'erase',view:null};
 if(!pixelDrafts.has(key))pixelDrafts.set(key,draft);
 const mode=q('[data-mode]');showPixelPanel();pixelLock(true);mode.disabled=true;
 q('[data-pixel-status]').textContent='Opening photo…';
 const previous=pixelState;
 let state=null;
 try{
  await stashPixel();if(version!==session||!pixelDrafts)return;
  releasePixelState();const token=pixelEpoch;
  state={key,cut,source:document.createElement('canvas'),work:document.createElement('canvas'),mode:draft.mode,last:null,undo:draft.undo,redo:draft.redo,dirty:false,zoom:draft.view?.zoom||1};
  await pixelLoadCanvas(state.source,cut.originalBlob,cut.width,cut.height);
  if(version!==session||token!==pixelEpoch||!pixelDrafts)return;
  await pixelLoadCanvas(state.work,draft.blob||cut.blob,cut.width,cut.height);
  if(version!==session||token!==pixelEpoch||!pixelDrafts)return;
  pixelState=state;pixelSelected=key;q('[data-pixel-select]').value=key;
  const r=Math.min(1,1000/Math.max(cut.width,cut.height));pixelCanvas.width=Math.max(1,Math.round(cut.width*r));pixelCanvas.height=Math.max(1,Math.round(cut.height*r));pixelCanvas.style.width=(state.zoom*100)+'%';
  pixelScroll.scrollLeft=draft.view?.left||0;pixelScroll.scrollTop=draft.view?.top||0;
  pixelHint(false);pixelMode(state.mode);pixelRender();q('[data-pixel-status]').textContent='';
 }catch(e){if(version===session&&pixelDrafts){q('[data-pixel-status]').textContent=e.message||'Could not open photo.';q('[data-pixel-select]').value=previous?.key||pixelSelected;}}
 finally{if(state&&state!==pixelState){releaseCanvas(state.source);releaseCanvas(state.work);}if(version===session&&pixelDrafts){mode.disabled=false;pixelLock(false);}}
}
q('[data-pixel-open]').onclick=()=>{
 if(pixelWorking||editing)return;
 const sel=q('[data-pixel-select]');sel.replaceChildren();
 for(const [k,l] of visibleLayers()){if(!l.cut.originalBlob)continue;const o=document.createElement('option');o.value=k;o.textContent=({main:'Finish Line Photo',background:'Background Photo',action:'Action Photo'})[k];sel.append(o);}
 if(!sel.options.length)return;pixelDrafts=new Map();pixelSelected=[...sel.options].some(o=>o.value===active)?active:sel.value;sel.value=pixelSelected;void openPixel(pixelSelected);
};
q('[data-pixel-select]').onchange=()=>{if(!pixelWorking)void openPixel(q('[data-pixel-select]').value);};
function pixelMode(mode){if(pixelState)pixelState.mode=mode;for(const m of ['erase','restore'])q('[data-pixel-'+m+']').setAttribute('aria-pressed',String(m===mode));}
q('[data-pixel-erase]').onclick=()=>pixelMode('erase');q('[data-pixel-restore]').onclick=()=>pixelMode('restore');
q('[data-brush]').oninput=()=>q('[data-brush-value]').textContent=q('[data-brush]').value;
function pixelAlpha(s){const data=s.work.getContext('2d').getImageData(0,0,s.work.width,s.work.height).data,a=new Uint8Array(data.length/4);for(let i=0;i<a.length;i++)a[i]=data[i*4+3];return a;}
function applyPixelAlpha(s,a){const x=s.work.getContext('2d'),im=s.source.getContext('2d').getImageData(0,0,s.work.width,s.work.height);for(let i=0;i<a.length;i++)im.data[i*4+3]=a[i];x.putImageData(im,0,0);pixelRender();}
function pixelPush(history,a){
 history.push(a);if(history.length>3)history.shift();
 // Cap total history across all photos. Draft PNGs remain intact if old history is trimmed.
 const sets=[...new Set([...(pixelDrafts?.values()||[])].flatMap(d=>[d.undo,d.redo]).concat([history]))];
 let total=sets.reduce((n,h)=>n+h.reduce((m,v)=>m+v.byteLength,0),0);
 while(total>32*1024*1024){const other=sets.find(h=>h!==history&&h.length>0)||history;if(other.length<=1&&other===history)break;total-=other.shift().byteLength;}
}
function pixelCommitStroke(){const s=pixelState;if(!s)return;if(s.strokeBefore){pixelPush(s.undo,s.strokeBefore);s.redo.length=0;s.dirty=true;}s.strokeBefore=null;s.pointer=null;s.last=null;s.start=null;pixelHistoryButtons();}
function cancelPixelStroke(){const s=pixelState;if(!s)return;if(s.strokeBefore)applyPixelAlpha(s,s.strokeBefore);s.strokeBefore=null;s.pointer=null;s.last=null;s.start=null;pixelHistoryButtons();}
function pixelPoint(e){const r=pixelCanvas.getBoundingClientRect(),s=pixelState;return {x:(e.clientX-r.left)/r.width*s.work.width,y:(e.clientY-r.top)/r.height*s.work.height};}
function pixelStroke(e){const s=pixelState;if(!s||s.pointer!==e.pointerId||pixelGestureBlocked||pixelWorking)return;if(!s.strokeBefore)s.strokeBefore=pixelAlpha(s);
 const p=pixelPoint(e),a=s.last||p,x=s.work.getContext('2d'),radius=Number(q('[data-brush]').value)*s.work.width/pixelCanvas.getBoundingClientRect().width/2;
 x.save();x.beginPath();const n=Math.max(1,Math.ceil(Math.hypot(p.x-a.x,p.y-a.y)/Math.max(1,radius*.5)));for(let i=0;i<=n;i++){const t=i/n,px=a.x+(p.x-a.x)*t,py=a.y+(p.y-a.y)*t;x.moveTo(px+radius,py);x.arc(px,py,radius,0,Math.PI*2);}
 if(s.mode==='erase'){x.globalCompositeOperation='destination-out';x.fill();}else{x.clip();x.clearRect(0,0,s.work.width,s.work.height);x.drawImage(s.source,0,0);}x.restore();s.last=p;pixelRender();
}
function pixelHint(touching){clearTimeout(pixelHintTimer);q('[data-pixel-hint]').classList.toggle('pixel-hint-dim',touching);if(!touching)q('[data-pixel-hint]').classList.remove('pixel-hint-dim');}
function pinchSnapshot(){const [a,b]=pixelPointers.values();if(!a||!b)return null;const r=pixelCanvas.getBoundingClientRect(),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;return {dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),zoom:pixelState.zoom,u:(cx-r.left)/r.width,v:(cy-r.top)/r.height};}
function pixelZoomAt(zoom,u,v,cx,cy){
 const s=pixelState;if(!s)return;s.zoom=clamp(zoom,1,4);pixelCanvas.style.width=(s.zoom*100)+'%';
 const r=pixelCanvas.getBoundingClientRect();pixelScroll.scrollLeft+=r.left+u*r.width-cx;pixelScroll.scrollTop+=r.top+v*r.height-cy;
}
pixelCanvas.onpointerdown=e=>{
 const s=pixelState;if(!s||pixelWorking||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();try{pixelCanvas.setPointerCapture(e.pointerId);}catch{}pixelPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});pixelHint(true);
 if(pixelPointers.size>=2){cancelPixelStroke();pixelGestureBlocked=true;pixelPinch=pinchSnapshot();return;}
 if(pixelGestureBlocked)return;s.pointer=e.pointerId;s.start={x:e.clientX,y:e.clientY,event:e};s.last=null;s.strokeBefore=null;
 // Defer the first touch until movement or release; if a second finger arrives, nothing is painted.
 if(e.pointerType!=='touch')pixelStroke(e);
};
pixelCanvas.onpointermove=e=>{
 if(!pixelState||!pixelPointers.has(e.pointerId)||pixelWorking)return;e.preventDefault();pixelPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(pixelPointers.size>=2){const [a,b]=pixelPointers.values();if(!pixelPinch)pixelPinch=pinchSnapshot();const p=pixelPinch;if(p)pixelZoomAt(p.zoom*Math.hypot(a.x-b.x,a.y-b.y)/p.dist,p.u,p.v,(a.x+b.x)/2,(a.y+b.y)/2);return;}
 const s=pixelState;if(pixelGestureBlocked||s.pointer!==e.pointerId)return;
 if(!s.strokeBefore&&s.start){if(Math.hypot(e.clientX-s.start.x,e.clientY-s.start.y)<3)return;pixelStroke(s.start.event);}
 pixelStroke(e);
};
function pixelEndPointer(e){if(!pixelPointers.has(e.pointerId))return;const s=pixelState;if(s&&s.pointer===e.pointerId){if(e.type==='pointerup'&&!pixelGestureBlocked&&!pixelWorking){if(!s.strokeBefore)pixelStroke(e);pixelCommitStroke();}else cancelPixelStroke();}
 pixelPointers.delete(e.pointerId);if(pixelPointers.size>=2)pixelPinch=pinchSnapshot();else pixelPinch=null;if(!pixelPointers.size){pixelGestureBlocked=false;pixelHintTimer=setTimeout(()=>pixelHint(false),700);}}
pixelCanvas.onpointerup=pixelCanvas.onpointercancel=pixelCanvas.onlostpointercapture=pixelEndPointer;
pixelCanvas.oncontextmenu=e=>e.preventDefault();
// Desktop trackpad pinch/wheel equivalent; ordinary wheel can scroll the editing zone.
pixelScroll.addEventListener('wheel',e=>{if(!pixelState||pixelWorking)return;e.preventDefault();if(e.ctrlKey||e.metaKey){const r=pixelCanvas.getBoundingClientRect();pixelZoomAt(pixelState.zoom*Math.exp(-e.deltaY*.008),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,e.clientX,e.clientY);}else{pixelScroll.scrollTop+=e.deltaY;pixelScroll.scrollLeft+=e.deltaX;}},{passive:false});
function pixelHistory(from,to){const s=pixelState;if(!s||pixelWorking||!s[from].length)return;cancelPixelStroke();pixelPush(s[to],pixelAlpha(s));applyPixelAlpha(s,s[from].pop());s.dirty=true;pixelHistoryButtons();}
q('[data-pixel-undo]').onclick=()=>pixelHistory('undo','redo');q('[data-pixel-redo]').onclick=()=>pixelHistory('redo','undo');
q('[data-pixel-reset]').onclick=async()=>{const s=pixelState;if(!s||pixelWorking)return;cancelPixelStroke();const version=session;pixelLock(true);q('[data-mode]').disabled=true;try{const before=pixelAlpha(s),obj=await pixelBitmap(s.cut.initialBlob);try{if(pixelState!==s||version!==session)return;const x=s.work.getContext('2d');x.clearRect(0,0,s.work.width,s.work.height);x.drawImage(obj.image,0,0);pixelPush(s.undo,before);s.redo.length=0;s.dirty=true;pixelRender();}finally{obj.release();}}catch(e){if(version===session)q('[data-pixel-status]').textContent=e.message;}finally{if(version===session&&pixelDrafts){pixelLock(false);q('[data-mode]').disabled=false;}}};
q('[data-pixel-cancel]').onclick=()=>{closePixel();sync();};
q('[data-pixel-apply]').onclick=async()=>{
 if(pixelWorking||!pixelDrafts)return;const version=session,drafts=pixelDrafts;pixelLock(true);q('[data-mode]').disabled=true;
 try{
  await stashPixel();if(version!==session||drafts!==pixelDrafts)return;
  // Prepare small previews first, then commit every changed photo together.
  const prepared=[];
  try{
   for(const [key,draft] of drafts){if(!draft.blob||layers[key]?.cut!==draft.cut)continue;const c=draft.cut,p=document.createElement('canvas');prepared.push({c,p,blob:draft.blob});await pixelLoadCanvas(p,draft.blob,c.preview.width,c.preview.height);if(version!==session||drafts!==pixelDrafts)return;}
   for(const {c,p,blob} of prepared){const cached=creativeCache.get(c.preview);if(cached)releaseCanvas(cached.canvas);creativeCache.delete(c.preview);const x=c.preview.getContext('2d');x.clearRect(0,0,c.preview.width,c.preview.height);x.drawImage(p,0,0);c.blob=blob;}
  }finally{for(const {p} of prepared)releaseCanvas(p);}
  closePixel();sync();
 }catch(e){if(version===session&&drafts===pixelDrafts)q('[data-pixel-status]').textContent=e.message||'Could not apply changes.';}
 finally{if(version===session){pixelLock(false);q('[data-mode]').disabled=busy;}}
};
let pendingSelection=null;
canvas.onpointerdown=e=>{if(!editing||pixelState)return;const p=framePoint(e);if(!pointers.size){const selected=selectedLayer(),u=cfg.width/Math.max(1,canvas.getBoundingClientRect().width),handle=selected&&Math.hypot(p.x-selected.x*cfg.width,p.y-selected.y*cfg.height)<=19*u;const k=handle?active:hitPhoto(p);if(!k)return;pendingSelection=k!==active?{k,x:e.clientX,y:e.clientY,time:performance.now()}:null;}else pendingSelection=null;if(!selectedLayer())return;hideGuides();e.preventDefault();try{canvas.setPointerCapture(e.pointerId);}catch{}pointers.set(e.pointerId,p);snapshot();if(pointers.size===1){hintTimer=setTimeout(()=>{hintDismissed=true;q('[data-hint]').hidden=true;},1000);}else clearTimeout(hintTimer);};
canvas.onpointermove=e=>{if(!pointers.has(e.pointerId)||!gesture)return;if(pendingSelection){if(Math.hypot(e.clientX-pendingSelection.x,e.clientY-pendingSelection.y)>8){pendingSelection=null;pointers.set(e.pointerId,framePoint(e));snapshot();}else return;}const prev=pointers.get(e.pointerId),p=framePoint(e);if(Math.hypot(p.x-prev.x,p.y-prev.y)>3)clearTimeout(hintTimer);pointers.set(e.pointerId,p);const a=[...pointers.values()][0],b=[...pointers.values()][1],l=selectedLayer();const cx=b?(a.x+b.x)/2:a.x,cy=b?(a.y+b.y)/2:a.y;l.x=Math.max(0,Math.min(1,gesture.x+(cx-gesture.cx)/cfg.width));l.y=Math.max(0,Math.min(1,gesture.y+(cy-gesture.cy)/cfg.height));if(b&&gesture.dist>1){l.scale=Math.max(active==='route'?0.000001:.08,Math.min(active==='route'?Math.max(8,gesture.scale*10):8,gesture.scale*Math.hypot(b.x-a.x,b.y-a.y)/gesture.dist));l.rotation=gesture.rotation+Math.atan2(b.y-a.y,b.x-a.x)-gesture.angle;hideGuides();}else if(!b){snapDraggedLayer(l);}ensureBackgroundSize();draw();};
function endPointer(e){if(pendingSelection&&e.type==='pointerup'&&performance.now()-pendingSelection.time<450&&Math.hypot(e.clientX-pendingSelection.x,e.clientY-pendingSelection.y)<=8){active=pendingSelection.k;q('[data-pixel-open]').hidden=true;const l=selectedLayer();if(l){q('[data-opacity]').value=Math.round(l.opacity*100);q('[data-opacity-label]').textContent=q('[data-opacity]').value+'%';draw();}}pendingSelection=null;hideGuides();clearTimeout(hintTimer);pointers.delete(e.pointerId);snapshot();if(hintDismissed&&!pointers.size)hintTimer=setTimeout(()=>{hintDismissed=false;if(editing&&!q('[data-frame]').hidden)q('[data-hint]').hidden=false;},2000);}canvas.onpointerup=endPointer;canvas.onpointercancel=endPointer;canvas.onlostpointercapture=endPointer;
canvas.onwheel=e=>{if(!editing||!selectedLayer())return;hideGuides();e.preventDefault();const l=selectedLayer();l.scale=Math.max(active==='route'?0.000001:.08,Math.min(active==='route'?Math.max(8,l.scale*10):8,l.scale*Math.exp(-e.deltaY*.002)));ensureBackgroundSize();draw();};canvas.oncontextmenu=e=>{if(editing)e.preventDefault();};
})();
