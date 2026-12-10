
(() => {
 const dialog = document.getElementById('finisher-editor');
 const form = dialog.querySelector('form');
 const fields = form.elements;
 let isFunRun = false;
 const validFunRunCategory=()=>!isFunRun||!!fields.funRunCategory.value;
 // Manual finish times are optional and never presented as official chip times.
 function parseFunRunTime(value){
   const raw=String(value||'').trim();
   if(!raw)return null;
   const match=raw.match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
   if(!match)return null;
   const first=Number(match[1]),second=Number(match[2]),third=match[3]===undefined?null:Number(match[3]);
   if(second>=60||(third!==null&&third>=60))return null;
   const seconds=third===null?first*60+second:first*3600+second*60+third;
   return seconds>0?seconds:null;
 }
 function funRunDistanceKm(value){
   const match=String(value||'').trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:KILOMETERS?|KM|K)(?=$|[^A-Z])/i);
   const km=match?Number(match[1].replace(',','.')):0;
   return Number.isFinite(km)&&km>0?km:null;
 }
 function formatFunRunTime(seconds){
   return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
 }
 function funRunTiming(){
   if(!isFunRun)return null;
   const seconds=parseFunRunTime(fields.funRunTime.value);
   if(seconds===null)return null;
   const km=funRunDistanceKm(fields.distance.value);
   const pace=km?Math.round(seconds/km):null;
   return {time:formatFunRunTime(seconds),pace:pace!==null&&Number.isFinite(pace)?String(Math.floor(pace/60)).padStart(2,'0')+':'+String(pace%60).padStart(2,'0')+'/km':''};
 }
 const validFunRunTime=()=>!isFunRun||!fields.funRunTime.value.trim()||parseFunRunTime(fields.funRunTime.value)!==null;
 function syncFunRunTiming(){
   const valid=validFunRunTime(),timing=funRunTiming();
   fields.funRunPace.value=timing?.pace||'';
   fields.funRunTime.setAttribute('aria-invalid',String(!valid));
   form.querySelector('[data-fun-time-help]').textContent=valid?'HH:MM:SS or MM:SS':'Enter a valid finish time or leave blank.';
 }
 const photoEditor = form.querySelector('[data-photo-editor]');
 const canvas = form.querySelector('canvas');
 const preview = form.querySelector('[data-photo-preview]');
 const gallery=form.querySelector('[data-photo-gallery]');
 const compactOptionsWrap=form.querySelector('[data-compact-options]');
 const compactGradientValue=form.querySelector('[data-compact-gradient-value]');
 const MAX_PHOTOS=1;
 let selectedPhotos=[], cropPositions=[], previewTimer=0, previewRevision=0, renderRunning=false, pressTimer=0;
 let activeCrop=null, cropFocusIndex=null;
 let previewUrls=[], selectionNote='', watermarkAvailable=false, markCache=null;
 const watermarkImageCache=new Map();
 let availableWatermarkVersions=[];
 let watermarkPositions={portrait:'upper-right',landscape:'upper-right'};
 let watermarkSampleCanvas=null,watermarkSampleContext=null,lastWatermarkSample=null;
 let watermarkToggleEdges={portrait:'left',landscape:'left'};
 let selectedWatermarkVersion=null,watermarkLoadNotice='';
 const watermarkLogoCache=new WeakMap();
 // Only two distinct, successfully loaded color variants need automatic selection
 // or logo-edge detection. A single watermark remains a normal static overlay.
 function hasWatermarkColorPair(){
   const dark=availableWatermarkVersions.find(entry=>entry.version==='dark'&&entry.image);
   const white=availableWatermarkVersions.find(entry=>entry.version==='white'&&entry.image);
   return !!(dark&&white&&dark.url!==white.url);
 }
 function normalizeWatermarkEdge(value){
   const edge=String(value||'').trim().toLowerCase();
   return ['left','right','top','bottom'].includes(edge)?edge:null;
 }
 // Locate the leftmost visible logo in the configured upper corner of the PNG.
 // A transparent gap separates horizontally arranged logos; ignore isolated specks.
 function watermarkLogoBounds(mark,position){
   if(!hasWatermarkColorPair()||!mark?.naturalWidth||!mark.naturalHeight)return null;
   let cached=watermarkLogoCache.get(mark);
   if(!cached){cached=new Map();watermarkLogoCache.set(mark,cached);}
   if(cached.has(position))return cached.get(position);
   let result=null;
   const sample=document.createElement('canvas');sample.width=256;sample.height=256;
   try{
     const ctx=sample.getContext('2d',{willReadFrequently:true});
     ctx.drawImage(mark,0,0,256,256);
     const pixels=ctx.getImageData(0,0,256,256).data;
     const n=256,top=Math.ceil(n*.35),start=position==='upper-left'?0:Math.floor(n*.5),end=position==='upper-left'?Math.ceil(n*.5):n;
     const hits=new Uint16Array(n),lo=new Int16Array(n).fill(n),hi=new Int16Array(n).fill(-1);
     let opaque=0;
     for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(pixels[(y*n+x)*4+3]>=48){
       opaque++;
       if(y<top&&x>=start&&x<end){hits[x]++;lo[x]=Math.min(lo[x],y);hi[x]=Math.max(hi[x],y);}
     }
     // Fully opaque images cannot reveal a logo edge through alpha.
     if(opaque<n*n*.98){
       const groups=[];let group=null;
       for(let x=start;x<end;x++)if(hits[x]>=2){
         if(!group||x-group.right>4){group={left:x,right:x,top:lo[x],bottom:hi[x],mass:0};groups.push(group);}
         group.right=x;group.top=Math.min(group.top,lo[x]);group.bottom=Math.max(group.bottom,hi[x]);group.mass+=hits[x];
       }
       const logo=groups.find(g=>g.right-g.left>=3&&g.bottom-g.top>=3&&g.mass>=16);
       if(logo)result={x:logo.left/n,y:logo.top/n,w:(logo.right-logo.left+1)/n,h:(logo.bottom-logo.top+1)/n};
     }
   }catch{}finally{sample.width=sample.height=1;}
   cached.set(position,result);return result;
 }
 function renderedWatermarkLogo(mark,w,h,position){
   const b=watermarkLogoBounds(mark,position);
   if(!b)return null;
   const factor=Math.min(w/mark.naturalWidth,h/mark.naturalHeight),mw=mark.naturalWidth*factor,mh=mark.naturalHeight*factor;
   return {x:(w-mw)/2+b.x*mw,y:(h-mh)/2+b.y*mh,w:b.w*mw,h:b.h*mh};
 }
 function normalizeWatermarkPosition(value){
   const key=String(value||'').trim().toLowerCase().replace(/[\s_]+/g,'-');
   if(['upper-left','top-left','left'].includes(key))return 'upper-left';
   if(['upper-right','top-right','right'].includes(key))return 'upper-right';
   return null;
 }
 // Inspect the visible, unadorned photo corner, not the results or watermark.
 function chooseWatermarkVersion(picture,crop){
   if(!hasWatermarkColorPair()||!picture?.naturalWidth||!picture.naturalHeight)return 'white';
   if(lastWatermarkSample?.picture===picture)return lastWatermarkSample.version;
   const source=cropSource(picture.naturalWidth,picture.naturalHeight,{x:.5,y:.5,zoom:1});
   const position=watermarkPositions[picture.naturalWidth>picture.naturalHeight?'landscape':'portrait'];
   let version='white';
   try{
     if(!watermarkSampleCanvas){
       watermarkSampleCanvas=document.createElement('canvas');
       watermarkSampleCanvas.width=48;watermarkSampleCanvas.height=48;
       watermarkSampleContext=watermarkSampleCanvas.getContext('2d',{willReadFrequently:true});
     }
     const ctx=watermarkSampleContext,sw=source.width*.30,sh=source.height*.25;
     const sx=source.x+(position==='upper-left'?0:source.width-sw);
     ctx.clearRect(0,0,48,48);
     ctx.drawImage(picture,sx,source.y,sw,sh,0,0,48,48);
     const pixels=ctx.getImageData(0,0,48,48).data;
     let bright=0;
     for(let i=0;i<pixels.length;i+=4){
       const luma=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*(pixels[i+3]/255);
       if(luma>=205)bright++;
     }
     if(bright/(pixels.length/4)>=.60)version='dark';
   }catch{version='white';}
   lastWatermarkSample={picture,version};
   return version;
 }
 function resetWatermarkCache(resetSelection=false){
   watermarkAvailable=false;markCache=null;watermarkImageCache.clear();availableWatermarkVersions=[];
   lastWatermarkSample=null;selectedWatermarkVersion=null;watermarkLoadNotice='';
   if(resetSelection)fields.watermarkVersion.value='auto';
   syncWatermarkOption();
 }
 let photoCache=null, renderKey=null, previewDirty=false;
 let resultTransforms={}, activeResultGesture=null;
 // One automatic placement per uploaded photo, route and results layout.
 const automaticRoutePlacements=new Map();
 function automaticRouteKey(){return JSON.stringify([routeKey,fields.resultsLayout.value]);}
 function lockedRoutePlacement(){return automaticRoutePlacements.get(automaticRouteKey());}
 const isCompactLayout=()=>fields.resultsLayout.value!=='classic';
 const compactPalettes={white:['#FFFFFF','#000000'],black:['#000000','#FFFFFF'],yellow:['#DFFF00','#000000'],cyan:['#4DEBFF','#000000'],pink:['#FF87CA','#000000'],orange:['#FF9F43','#000000'],gold:['#FFD166','#14213D'],mint:['#A7F3D0','#073B32'],lavender:['#D8B4FE','#301548'],red:['#B91C1C','#FFF4E5'],blue:['#2449C6','#EAF2FF']};
 function compactPalette(){return fields.compactTextColor.value==='category'?[categoryColor||DEFAULT_CATEGORY_COLOR,categoryTextColor||DEFAULT_CATEGORY_TEXT_COLOR]:(compactPalettes[fields.compactTextColor.value]||compactPalettes.white);}
 const compactTextColorValue=()=>compactPalette()[0];
 let lastResultsLayout=fields.resultsLayout.value;
 function resetOnLayoutChange(){
   const key=fields.resultsLayout.value;
   if(key===lastResultsLayout)return false;
   lastResultsLayout=key;
   // Reset the result controls as before, but retain the map's own position for each layout.
   for(const list of Object.values(resultTransforms))for(let i=0;i<list.length;i++)if(i!==ROUTE_SECTION)list[i]={x:0,y:0,z:1,angle:0};
   fields.routeColor.value=defaultRouteColor();
   if(activeResultGesture){activeResultGesture._cancelGesture?.();activeResultGesture=null;}
   gallery.querySelectorAll('.finisher-photo-item').forEach(item=>{item.dataset.adjustResults='0';item.dataset.adjustMode='';item._chooseInitialHintSection=false;item._initialHintSection=undefined;item._multiMode=false;item._selectedSections?.clear();hideAlignmentGuides(item);});
   syncCompactUi();render(true);return true;
 }
 const ROUTE_SECTION=5;
 const MAX_RESULT_SECTIONS=16;
 const FIXED_FOOTER=6;
 const statSection=label=>({"CHIP TIME":7,"GUN TIME":8,"OVERALL PACE":9,"OVERALL PLACE":10,"GENDER PLACE":11,"AGE GROUP PLACE":12,"FINISH TIME":13,"AVERAGE PACE":14}[label] ?? 15);
 const ROUTE_BASE='https://raw.githubusercontent.com/cncreativesph/races/main/Routes/';
 const routeOptions=form.querySelector('[data-route-options]'),routeSettings=form.querySelector('[data-route-settings]'),routeStatus=form.querySelector('[data-route-status]');
 const routePalette={white:'#FFFFFF',black:'#000000',orange:'#FC4C02',yellow:'#FFFF00',cyan:'#00D5FF',pink:'#FF0066',gold:'#FFD700',mint:'#98FF98',lavender:'#B794F4',red:'#DC143C',blue:'#4169E1'};
 let routeFiles={},routeColors={},routeColorOverride='',routeKey='',routeGeometry=null,routeLoading=false,routeError=false,routeGeneration=0,routeController=null;
 const routeCache=new Map();
 const photoFaces=new WeakMap(),watermarkMasks=new WeakMap();
 const FACE_VISION='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
 const FACE_MODEL='https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
 let faceDetectorPromise;
 // Preferred anchors and maximum map widths in output photo percentages.
 const ROUTE_DEFAULTS={
   classic:{portrait:{x:53.3,y:58.9,width:30},landscape:{x:33.8,y:66.5,width:36}},
   'compact-stack':{portrait:{x:54.5,y:48.3,width:40},landscape:{x:60.3,y:28.4,width:32}},
   'compact-grid':{portrait:{x:54.5,y:61.3,width:40},landscape:{x:56.5,y:38,width:32}},
   'performance-bar':{portrait:{x:75,y:65,width:25},landscape:{x:78,y:48,width:24}},
   'finisher-card':{portrait:{x:75,y:65,width:25},landscape:{x:78,y:48,width:24}},
   'compact-horizontal':{portrait:{x:48.5,y:62.6,width:28},landscape:{x:38.6,y:64.3,width:32}}
 };
 // Fun-run maps use fixed template anchors: center X/Y as percentages of the
 // output photo (or left/bottom edges) and longest map dimension as a percentage of its shorter side.
 // The route's aspect ratio is preserved; photo contents never change the preset.
 const FUN_RUN_ROUTE_DEFAULTS={
   'fun-bold':{portrait:{left:5.3,bottom:71.2,size:45.4},landscape:{left:5.3,bottom:71.2,size:45.4}},
   'fun-minimal':{portrait:{x:49.25,y:77.38,size:45.86},landscape:{x:49.25,y:77.38,size:45.86}},
   'fun-celebrate':{portrait:{x:51.13,y:66.3,size:37.6},landscape:{x:51.13,y:66.3,size:37.6}}
 };
 const defaultRouteColor=()=>'orange';
 function mapEditing(){return !!gallery.querySelector('[data-adjust-results="1"][data-adjust-mode="map"]');}
 function resetMap(){const t=sectionTransform(ROUTE_SECTION);delete t.baseBounds;Object.assign(t,{x:0,y:0,z:1,angle:0});fields.includeRoute.checked=true;fields.routeColor.value=defaultRouteColor();fields.routeThickness.value='3';fields.routeOpacity.value='100';}
 function routeDistanceKey(value){
   const str=String(value||'').trim().toUpperCase();
   if(isFunRun)return str.replace(/\s+/g,' ');
   const match=str.match(/^(\d+(?:[.,]\d+)?)\s*(?:KILOMETERS?|KM|K)(?=$|[^A-Z]|MARATHON|RUN|DOG)/);
   if(match)return Number(match[1].replace(',','.'))+'KM';
   if(/^\d+(?:[.,]\d+)?$/.test(str))return Number(str.replace(',','.'))+'KM';
   if(/^(?:FULL MARATHON|MARATHON)$/.test(str))return '42KM';
   if(str==='HALF MARATHON')return '21KM';
   return str.replace(/\s+/g,' ');
 }
 function routeMap(value){return value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).map(([k,v])=>[routeDistanceKey(k),v])):{};}
 function routeFile(){const v=routeFiles[routeDistanceKey(fields.distance.value)];return typeof v==='string'&&/^[^/\\]+\.gpx$/i.test(v.trim())?v.trim():'';}
 function validRouteColor(value){return typeof value==='string'&&/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())?value.trim():'';}
 function raceRouteColor(){return validRouteColor(routeColors[routeDistanceKey(fields.distance.value)])||validRouteColor(routeColorOverride)||validRouteColor(categoryColor)||DEFAULT_CATEGORY_COLOR;}
 function cancelRouteLoad(){routeGeneration++;routeController?.abort();routeController=null;routeKey='';routeGeometry=null;routeLoading=false;routeError=false;}
 // Ramer-Douglas-Peucker simplification in projected metres, retaining genuine turns.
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
 function syncRouteControls(){
   const file=routeFile(),included=fields.includeRoute.checked,editing=mapEditing()&&!activeCrop;
   const needsPlacement=gallery.querySelector('.finisher-live-preview')?._routePlacement?.clear===false;
   routeOptions.hidden=!file||!included||(!editing&&!routeLoading&&!routeError&&!needsPlacement);form.querySelector('[data-route-toggle]').hidden=!file;routeSettings.hidden=!file||!editing||!included;
   form.querySelector('[data-route-thickness]').textContent=fields.routeThickness.value;
   form.querySelector('[data-route-opacity]').textContent=fields.routeOpacity.value+'%';
   routeStatus.textContent=!file||!included?'':routeLoading?'Loading race route…':routeError?'Race route unavailable.':needsPlacement?'Map placed in the least obstructed space. You can customize its position.':'';
 }
 function syncRaceRoute(){
   const file=routeFile();const key=file||'';
   if(key===routeKey){syncRouteControls();return;}
   cancelRouteLoad();routeKey=key;
   for(const list of Object.values(resultTransforms))if(list[ROUTE_SECTION])list[ROUTE_SECTION]={x:0,y:0,z:1,angle:0};
   gallery.querySelectorAll('.finisher-photo-item').forEach(item=>item._selectedSections?.delete(ROUTE_SECTION));
   if(!key){if(mapEditing()){gallery.querySelectorAll('[data-adjust-mode="map"]').forEach(item=>{item.dataset.adjustResults='0';item.dataset.adjustMode='';item.querySelectorAll('[data-result-section],[data-map-rotate-handle],[data-result-move-handle]').forEach(el=>el._cancelGesture?.());});activeResultGesture=null;}syncRouteControls();return;}
   if(routeCache.has(key)){routeGeometry=routeCache.get(key);syncRouteControls();return;}
   routeLoading=true;syncRouteControls();const generation=routeGeneration,controller=new AbortController();routeController=controller;
   const timer=setTimeout(()=>controller.abort(),12000);
   fetch(ROUTE_BASE+encodeURIComponent(key),{signal:controller.signal}).then(r=>{if(!r.ok)throw Error('GPX unavailable');return r.text();}).then(text=>{if(text.length>8000000)throw Error('GPX too large');return parseRouteGpx(text);}).then(geometry=>{if(generation!==routeGeneration)return;routeGeometry=geometry;routeCache.set(key,geometry);if(routeCache.size>12)routeCache.delete(routeCache.keys().next().value);}).catch(()=>{if(generation===routeGeneration)routeError=true;}).finally(()=>{clearTimeout(timer);if(generation!==routeGeneration)return;routeLoading=false;routeController=null;syncRouteControls();render(true);});
 }
 function loadFaceDetector(){
   if(!faceDetectorPromise){
     faceDetectorPromise=new Promise(resolve=>{
       let expired=false;
       const timer=setTimeout(()=>{expired=true;resolve(null);},6000);
       import(FACE_VISION+'/vision_bundle.mjs').then(async ({FilesetResolver,FaceDetector})=>{
         if(expired)return null;
         const files=await FilesetResolver.forVisionTasks(FACE_VISION+'/wasm');
         if(expired)return null;
         return FaceDetector.createFromOptions(files,{
           baseOptions:{modelAssetPath:FACE_MODEL,delegate:'CPU'},minDetectionConfidence:.4
         });
       }).then(detector=>{
         if(expired)detector?.close();
         else resolve(detector);
       }).catch(()=>resolve(null)).finally(()=>clearTimeout(timer));
     });
   }
   return faceDetectorPromise;
 }
 function findPhotoFaces(image){
   let entry=photoFaces.get(image);
   if(entry)return entry.promise;
   entry={faces:null};
   entry.promise=loadFaceDetector().then(detector=>{
     if(!detector)return;
     const surface=document.createElement('canvas');
     const scale=Math.min(1,960/Math.max(image.naturalWidth,image.naturalHeight));
     const iw=image.naturalWidth,ih=image.naturalHeight;
     const detect=(x,y,w,h)=>{
       const dw=surface.width=Math.max(1,Math.round(w*scale));
       const dh=surface.height=Math.max(1,Math.round(h*scale));
       surface.getContext('2d').drawImage(image,x,y,w,h,0,0,dw,dh);
       return detector.detect(surface).detections.flatMap(({boundingBox:b})=>b&&b.width>0&&b.height>0?
         [{x:(x+b.originX*w/dw)/iw,y:(y+b.originY*h/dh)/ih,w:b.width*w/dw/iw,h:b.height*h/dh/ih}]:[]);
     };
     try{
       // Analyze only local pixels. Overlapping tiles help find smaller, distant faces.
       entry.faces=detect(0,0,iw,ih);
       if(Math.min(iw,ih)>=320){
         const w=Math.round(iw*.65),h=Math.round(ih*.65);
         for(const x of [0,iw-w])for(const y of [0,ih-h]){
           for(const face of detect(x,y,w,h)){
             if(!entry.faces.some(b=>overlapArea(b,face)>.65*Math.min(b.w*b.h,face.w*face.h))){
               entry.faces.push(face);
             }
           }
         }
       }
     }finally{surface.width=surface.height=1;}
   }).catch(()=>{entry.faces=null;});
   photoFaces.set(image,entry);
   return entry.promise;
 }
 function routeFaceBounds(image,source){
   const faces=photoFaces.get(image)?.faces;
   // Leave typical headroom when no face can be localized.
   if(!faces?.length)return [{x:.32,y:.09,w:.36,h:.42}];
   const iw=image.naturalWidth,ih=image.naturalHeight,pad=.18;
   return faces.flatMap(b=>{
     const left=(b.x*iw-source.x)/source.width,top=(b.y*ih-source.y)/source.height;
     const w=b.w*iw/source.width,h=b.h*ih/source.height;
     if(left+w<=0||top+h<=0||left>=1||top>=1)return [];
     return [{x:left-pad*w,y:top-pad*h,w:w*(1+2*pad),h:h*(1+2*pad)}];
   });
 }
 function watermarkOverlap(mark,w,h){
   if(!mark||!fields.includeWatermark.checked)return ()=>0;
   const size=48,stride=size+1;
   let mask=watermarkMasks.get(mark);
   if(!mask){
     const sample=document.createElement('canvas');sample.width=sample.height=size;
     const ctx=sample.getContext('2d',{willReadFrequently:true});ctx.drawImage(mark,0,0,size,size);
     const pixels=ctx.getImageData(0,0,size,size).data;
     mask=new Uint16Array(stride*stride);
     for(let y=1;y<=size;y++)for(let x=1;x<=size;x++){
       const i=y*stride+x,alpha=pixels[((y-1)*size+x-1)*4+3];
       mask[i]=mask[i-1]+mask[i-stride]-mask[i-stride-1]+(alpha>=48?1:0);
     }
     watermarkMasks.set(mark,mask);
   }
   const scale=Math.min(w/mark.naturalWidth,h/mark.naturalHeight);
   const mw=scale*mark.naturalWidth/w,mh=scale*mark.naturalHeight/h;
   const mx=(1-mw)/2,my=(1-mh)/2,clamp=value=>Math.max(0,Math.min(size,value));
   return box=>{
     const x1=clamp(Math.floor((box.x-mx-.008)/mw*size)),x2=clamp(Math.ceil((box.x+box.w-mx+.008)/mw*size));
     const y1=clamp(Math.floor((box.y-my-.008)/mh*size)),y2=clamp(Math.ceil((box.y+box.h-my+.008)/mh*size));
     return (mask[y2*stride+x2]-mask[y1*stride+x2]-mask[y2*stride+x1]+mask[y1*stride+x1])*mw*mh/(size*size);
   };
 }
 function overlapArea(a,b,pad=0){
   const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w+pad)-Math.max(a.x,b.x-pad));
   const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h+pad)-Math.max(a.y,b.y-pad));
   return w*h;
 }
 function originalRouteBounds(w,h,stroke,preset){
   const g=routeGeometry,pad=stroke/2,x=w*preset.x/100,y=h*preset.y/100;
   // Keep the size that fit the original anchor for this layout and route.
   const scale=Math.max(0,Math.min(w*preset.width/100/g.w,(w-x-pad)/g.w,(h-y-pad)/g.h));
   return {x:(x-pad)/w,y:(y-pad)/h,w:(g.w*scale+stroke)/w,h:(g.h*scale+stroke)/h,aspect:w/h};
 }
 function fixedFunRunRouteBounds(w,h,stroke,preset){
   const g=routeGeometry,extent=Math.min(w,h)*preset.size/100;
   const scale=Math.max(0,extent-stroke)/Math.max(g.w,g.h);
   const bw=g.w*scale+stroke,bh=g.h*scale+stroke;
   // Distance Focus is anchored by the left and bottom edges,
   // keeping the map above the name for both wide and tall route shapes.
   const x=preset.left!=null?preset.left/100:preset.x/100-bw/(2*w);
   const y=preset.bottom!=null?preset.bottom/100-bh/h:preset.y/100-bh/(2*h);
   return {x,y,w:bw/w,h:bh/h,aspect:w/h};
 }
 // Fit each fun-run preset to its reserved text space without detecting
 // the photo or changing the route aspect ratio. 7 px at a 400 px short
 // edge scales proportionally for the full-resolution saved photo.
 function fitFunRunRouteBounds(w,h,stroke,preset,layout,sections,credit){
   const preferred=fixedFunRunRouteBounds(w,h,stroke,preset);
   if(!sections?.[0])return preferred;
   const gap=7*Math.min(w,h)/400/h;
   const identity=sections[0],timing=sections[13],footer=sections[FIXED_FOOTER];
   const cropMargin=gap;
   const boxes=[...sections.filter((b,i)=>b&&i!==ROUTE_SECTION),...(credit?[credit]:[])];
   const heightBottom=b=>b.y+b.h;
   const center=preferred.y+preferred.h/2;
   const make=(lo,hi,align)=>{
     const room=hi-lo;
     if(room*h<=stroke)return null;
     const g=routeGeometry;
     const scale=Math.max(0,Math.min((preferred.w*w-stroke)/g.w,(preferred.h*h-stroke)/g.h,(room*h-stroke)/g.h));
     const bw=(g.w*scale+stroke)/w,bh=(g.h*scale+stroke)/h;
     const x=layout==='fun-bold'&&w>h?identity.x:preset.left!=null?preset.left/100:preset.x/100-bw/2;
     const y=align==='bottom'?hi-bh:align==='top'?lo:Math.min(hi-bh,Math.max(lo,center-bh/2));
     return {x,y,w:bw,h:bh,aspect:w/h};
   };
   if(layout==='fun-minimal'){
     const lo=Math.max(heightBottom(identity),timing?heightBottom(timing):0,sections[14]?heightBottom(sections[14]):0)+gap;
     const hi=(footer?.y??1)-gap;
     const fit=make(lo,hi,'top');
     if(fit)return fit;
   }else{
     // The map ends exactly one gap above the runner identity.
     const fit=make(cropMargin,identity.y-gap,'bottom');
     if(fit)return fit;
   }
   // Exceptional fallback when a template has no usable reserved space.
   // Find its nearest unobstructed vertical slot without face detection.
   const obstacles=boxes.filter(b=>b.x<preferred.x+preferred.w&&b.x+b.w>preferred.x)
     .map(b=>[Math.max(cropMargin,b.y-gap),Math.min(1-cropMargin,heightBottom(b)+gap)])
     .sort((a,b)=>a[0]-b[0]);
   let cursor=cropMargin;
   const candidates=[];
   for(const [lo,hi] of [...obstacles,[1-cropMargin,1-cropMargin]]){
     if(lo>cursor){const fit=make(cursor,lo,'center');if(fit)candidates.push(fit);}
     cursor=Math.max(cursor,hi);
   }
   candidates.sort((a,b)=>Math.abs(b.h-a.h)>1e-9?b.h-a.h:Math.abs(a.y+a.h/2-center)-Math.abs(b.y+b.h/2-center));
   return candidates[0]||preferred;
 }
 function placeRaceRoute(original,faces,sections,overWatermark){
   const {x:preferredX,y:preferredY,w:originalW,h:originalH,aspect}=original,gap=.012;
   const marginX=.025*Math.min(1,1/aspect),marginY=.025*Math.min(1,aspect);
   const edges=[...sections,...faces.slice(0,10)];
   const distanceTo=(a,b)=>Math.hypot(Math.max(0,a.x-b.x-b.w,b.x-a.x-a.w)*aspect,
     Math.max(0,a.y-b.y-b.h,b.y-a.y-a.h));
   let leastOverlap=null;
   // Keep the full size if possible; only shrink if the actual overlays leave no space.
   for(const factor of [1,.85,.7,.55,.4,.28,.18,.1,.05]){
     const bw=originalW*factor,bh=originalH*factor;
     const positions=(axis,length,span,margin,preferred)=>{
       const inset=Math.min(margin,(1-span)/2),limit=1-inset-span;
       const fit=p=>Math.min(limit,Math.max(inset,p));
       return [...new Set([fit(preferred),...Array.from({length:17},(_,i)=>inset+(limit-inset)*i/16),
         ...edges.flatMap(b=>[fit(b[axis]-span-gap),fit(b[axis]+b[length]+gap)])])];
     };
     const xs=positions('x','w',bw,marginX,preferredX),ys=positions('y','h',bh,marginY,preferredY);
     let best=null,nearResults=null;
     for(const y of ys)for(const x of xs){
       const bounds={x,y,w:bw,h:bh,aspect};
       const otherOverlap=sections.reduce((total,box)=>total+overlapArea(bounds,box,gap),0)+overWatermark(bounds);
       const faceOverlap=faces.reduce((total,box)=>total+overlapArea(bounds,box,gap),0)/(bw*bh);
       const distance=Math.hypot((x-preferredX)*aspect,y-preferredY);
       const proximity=sections.length?Math.min(...sections.map(box=>distanceTo(bounds,box))):distance;
       if(otherOverlap<1e-9){
         if(faceOverlap<1e-9&&(!best||distance<best.distance))best={bounds,clear:true,distance};
         // Faces are soft obstacles: favor an empty spot beside the results, even on a face.
         const score=proximity+distance*.08+faceOverlap*.015;
         if(!nearResults||score<nearResults.score)nearResults={bounds,clear:true,score,faceFallback:true};
       }else{
         const score=otherOverlap/(bw*bh)+proximity*.001+distance*.0001;
         if(!leastOverlap||score<leastOverlap.score)leastOverlap={bounds,clear:false,score};
       }
     }
     if(best||nearResults)return best||nearResults;
   }
   // A completely occupied canvas is physically impossible to satisfy without overlap.
   // Never suppress the route; use the least obstructed location in that exceptional case.
   return leastOverlap||{bounds:original,clear:false};
 }
 function drawRaceRoute(ctx,w,h,mark,faces,placement,lockRoute=false){
   if(!fields.includeRoute.checked||!routeGeometry)return;
   const g=routeGeometry,t=sectionTransform(ROUTE_SECTION);
   const orientation=w>h?'landscape':'portrait',layout=fields.resultsLayout.value;
   const preset=ROUTE_DEFAULTS[layout]?.[orientation],funPreset=FUN_RUN_ROUTE_DEFAULTS[layout]?.[orientation];
   const stroke=Math.max(1,Math.min(w,h)*.0022*Number(fields.routeThickness.value)/3),pad=stroke/2;
   if(t.baseBounds)placement={bounds:t.baseBounds,clear:true};
   else if(isFunRun&&funPreset)placement={bounds:fitFunRunRouteBounds(w,h,stroke,funPreset,layout,ctx.canvas._resultBounds,ctx.canvas._creditBounds),clear:true};
   else if(lockedRoutePlacement())placement=lockedRoutePlacement();
   else if(!placement){
     const original=originalRouteBounds(w,h,stroke,preset);
     // Shift the initial route anchor only; preserve manual and cached placements.
     const lift=elementsOffsets[orientation]/100;
     if(lift)original.y=Math.max(0,Math.min(1-original.h,original.y+lift));
     const sections=ctx.canvas._resultBounds.flatMap((b,i)=>b&&i!==ROUTE_SECTION?[transformedBounds(b,sectionTransform(i))]:[]);
     if(ctx.canvas._creditBounds)sections.push(ctx.canvas._creditBounds);
     placement=placeRaceRoute(original,faces,sections,watermarkOverlap(mark,w,h));
   }
   // Cache only the hydrated initial preview, after face and watermark loading.
   if(!isFunRun&&lockRoute&&!lockedRoutePlacement()&&!t.baseBounds)automaticRoutePlacements.set(automaticRouteKey(),placement);
   ctx.canvas._routePlacement=placement;
   const b=placement.bounds,x=b.x*w+pad,y=b.y*h+pad;
   const scale=Math.max(0,Math.min((b.w*w-stroke)/g.w,(b.h*h-stroke)/g.h));
   beginResultSection(ctx,ROUTE_SECTION,w,h,b.x*w,b.y*h,b.w*w,b.h*h);
   ctx.globalAlpha=Number(fields.routeOpacity.value)/100;ctx.strokeStyle=fields.routeColor.value==='race'?raceRouteColor():routePalette[fields.routeColor.value]||raceRouteColor();ctx.lineWidth=stroke;ctx.lineCap='round';ctx.lineJoin='round';
   const hintExtrema=ctx.canvas.classList.contains('finisher-live-preview')?{}:null;
   const hintRoutePoints=hintExtrema?[]:null;
   const hintStride=Math.max(1,Math.ceil(g.segments.reduce((sum,group)=>sum+group.length,0)/160));
   const matrix=hintExtrema?ctx.getTransform():null;
   ctx.beginPath();for(const group of g.segments){group.forEach((p,i)=>{
     const px=x+p.x*scale,py=y+p.y*scale;i?ctx.lineTo(px,py):ctx.moveTo(px,py);
     if(hintExtrema){
       const q={x:(matrix.a*px+matrix.c*py+matrix.e)/w,y:(matrix.b*px+matrix.d*py+matrix.f)/h};
       if(i%hintStride===0||i===group.length-1)hintRoutePoints.push(q);
       if(!hintExtrema.left||q.x<hintExtrema.left.x)hintExtrema.left=q;
       if(!hintExtrema.right||q.x>hintExtrema.right.x)hintExtrema.right=q;
       if(!hintExtrema.top||q.y<hintExtrema.top.y)hintExtrema.top=q;
       if(!hintExtrema.bottom||q.y>hintExtrema.bottom.y)hintExtrema.bottom=q;
     }
   });}ctx.stroke();endResultSection(ctx);
   if(hintExtrema){ctx.canvas._hintRouteExtrema=hintExtrema;ctx.canvas._hintRoutePoints=hintRoutePoints;}
 }

 function layoutSectionCount(key=fields.resultsLayout.value){
   return MAX_RESULT_SECTIONS;
 }
 function currentSectionNames(key=fields.resultsLayout.value){
   switch(key){
     case 'fun-bold': case 'fun-minimal': case 'fun-celebrate': return ['Finisher and runner name','Distance or finisher title','Race name, location and date','Finish time and average pace'];
     case 'performance-bar': case 'finisher-card': return ['Results panel'];
     case 'compact-grid': return ['Category and runner name','Statistics column A','Statistics column B','Race name, location and date'];
     case 'compact-horizontal': return ['Category and runner name','Section 1 statistics','Section 2 statistics','Section 3 statistics','Race name, location and date'];
     default: return ['Category and runner name','Race statistics','Race name, location and date'];
   }
 }
 function ensureTransformsForLayout(key=fields.resultsLayout.value){
   const count=layoutSectionCount(key),existing=resultTransforms[key]||[];
   if(!resultTransforms[key]||existing.length!==count){
     resultTransforms[key]=Array.from({length:count},(_,i)=>({x:Number(existing[i]?.x)||0,y:Number(existing[i]?.y)||0,z:Number(existing[i]?.z)||1,angle:i===ROUTE_SECTION?normalizeMapAngle(Number(existing[i]?.angle)||0):0}));
   }
   return resultTransforms[key];
 }
 function sectionTransform(i){
   return ensureTransformsForLayout()[i];
 }
 function beginResultSection(ctx,i,w,h,x,y,bw,bh){
   const t=i===FIXED_FOOTER?{x:0,y:0,z:1}:sectionTransform(i),b={x:x/w,y:y/h,w:Math.max(1,bw)/w,h:Math.max(1,bh)/h};
   if(i===ROUTE_SECTION)b.aspect=w/h;
   if(ctx.canvas._resultBounds)ctx.canvas._resultBounds[i]=b;
   ctx.save();ctx.translate(x+t.x*w,y+t.y*h);ctx.scale(t.z,t.z);
   if(i===ROUTE_SECTION&&t.angle){ctx.translate(bw/2,bh/2);ctx.rotate(t.angle*Math.PI/180);ctx.translate(-bw/2,-bh/2);}
   ctx.translate(-x,-y);
 }
 function endResultSection(ctx){ctx.restore();}
 // Both regular and fun-run layouts publish actual transformed element bounds
 // to the same hint-placement engine; this also works after drag and resize.
 function resultHintBounds(ctx,w,h,x,y,bw,bh){
   const {a,d,e,f}=ctx.getTransform();
   return {x:(a*x+e)/w,y:(d*y+f)/h,w:a*bw/w,h:d*bh/h};
 }
 function recordResultHint(ctx,w,h,i,stat,x,y,bw,bh){
   if(!ctx.canvas.classList.contains('finisher-live-preview')||!ctx.canvas._hintStats||bw<=0||bh<=0)return;
   ctx.canvas._hintStats.push({i,stat,box:resultHintBounds(ctx,w,h,x,y,bw,bh)});
 }
 function recordCategoryHint(ctx,w,h,x,y,bw,bh){
   if(ctx.canvas.classList.contains('finisher-live-preview'))ctx.canvas._hintCategoryBounds=resultHintBounds(ctx,w,h,x,y,bw,bh);
 }
 // Rotation is clockwise in screen coordinates; preserve the map centre.
 function normalizeMapAngle(a){return ((a%360)+360)%360;}
 function angleDelta(a,b){return normalizeMapAngle(b-a+180)-180;}
 const ANGLE_SNAP_ENTER=5,ANGLE_SNAP_RELEASE=10;
 function snapMapAngle(raw,state){
   const nearest=Math.round(raw/90)*90;
   if(Number.isFinite(state.angleLock)&&Math.abs(raw-state.angleLock)<=ANGLE_SNAP_RELEASE)return normalizeMapAngle(state.angleLock);
   state.angleLock=Math.abs(raw-nearest)<=ANGLE_SNAP_ENTER?nearest:null;
   return normalizeMapAngle(state.angleLock===null?raw:state.angleLock);
 }
 function transformedBounds(b,t){
   const w=b.w*t.z,h=b.h*t.z,a=(t.angle||0)*Math.PI/180;
   if(!b.aspect||!a)return {x:b.x+t.x,y:b.y+t.y,w,h};
   const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),rw=w*c+h*s/b.aspect,rh=h*c+w*s*b.aspect;
   return {x:b.x+t.x+(w-rw)/2,y:b.y+t.y+(h-rh)/2,w:rw,h:rh};
 }
 function constrainResultTransform(b,t){
   const bw=b.w*t.z,bh=b.h*t.z;
   const minX=Math.min(.05,bw),minY=Math.min(.035,bh);
   t.x=Math.max(minX-bw-b.x,Math.min(1-minX-b.x,t.x));
   t.y=Math.max(minY-bh-b.y,Math.min(1-minY-b.y,t.y));
 }
 function sectionMetrics(bounds,t){
   const r=transformedBounds(bounds,t);
   return {left:r.x,centerX:r.x+r.w/2,right:r.x+r.w,top:r.y,centerY:r.y+r.h/2,bottom:r.y+r.h};
 }
 function hideAlignmentGuides(item){
   if(!item?._guides)return;
   [...(item._guides.v||[]),...(item._guides.h||[])].forEach(el=>el.style.display='none');
   if(item._spacingGuides){item._spacingGuides.style.display='none';item._spacingGuides.replaceChildren();}
   if(item._angleHint)item._angleHint.hidden=true;
 }
 function textAlignmentBounds(ctx,text,x,baseline,limit,w,h,fallbackSize){
   const m=ctx.measureText(text),tw=Math.min(m.width,Math.max(1,limit));
   const left=x-(ctx.textAlign==='center'?tw/2:ctx.textAlign==='right'?tw:0);
   const ascent=Number.isFinite(m.actualBoundingBoxAscent)?m.actualBoundingBoxAscent:fallbackSize*.8;
   const descent=Number.isFinite(m.actualBoundingBoxDescent)?m.actualBoundingBoxDescent:fallbackSize*.2;
   return {x:left/w,y:(baseline-ascent)/h,w:tw/w,h:Math.max(1,ascent+descent)/h};
 }
 function matchGuideAnchors(anchors,targets,pixels){
   const tolerance=6/Math.max(1,pixels),out=[];
   for(const value of anchors){
     const nearest=targets.filter(t=>t>=0&&t<=1&&Math.abs(value-t)<=tolerance).sort((a,b)=>Math.abs(value-a)-Math.abs(value-b))[0];
     if(nearest!==undefined&&!out.some(t=>Math.abs(t-nearest)*pixels<2))out.push(nearest);
   }
   return out;
 }
 function alignmentMatches(bounds,activeIndex,frameWidth,frameHeight,excluded=[]){
   const b=bounds[activeIndex];if(!b)return {x:[],y:[]};
   const m=sectionMetrics(b,sectionTransform(activeIndex));
   const ax=[m.left,m.centerX,m.right],ay=[m.top,m.centerY,m.bottom];
   const targetsX=[0,.5,1],targetsY=[0,.5,1];
   bounds.forEach((other,i)=>{if(!other||i===activeIndex||excluded.includes(i))return;const o=sectionMetrics(other,sectionTransform(i));targetsX.push(o.left,o.centerX,o.right);targetsY.push(o.top,o.centerY,o.bottom);});
   return {x:matchGuideAnchors(ax,targetsX,frameWidth),y:matchGuideAnchors(ay,targetsY,frameHeight)};
 }
 function creditGuideMatches(bounds,selected,credit,frameWidth,frameHeight){
   const matches={x:[],y:[]};
   if(!credit)return matches;
   const rects=selected.filter(i=>bounds[i]).map(i=>sectionMetrics(bounds[i],sectionTransform(i)));
   if(!rects.length)return matches;
   const c=sectionMetrics(credit,{x:0,y:0,z:1});
   const tx=[c.left,c.centerX,c.right],ty=[c.top,c.centerY,c.bottom];
   // Also recognize the combined outer bounds and center of a multi-selection.
   if(rects.length>1){
     const left=Math.min(...rects.map(r=>r.left)),right=Math.max(...rects.map(r=>r.right));
     const top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
     rects.unshift({left,right,centerX:(left+right)/2,top,bottom,centerY:(top+bottom)/2});
   }
   for(const r of rects){
     for(const [axis,anchors,targets,pixels] of [['x',[r.left,r.centerX,r.right],tx,frameWidth],['y',[r.top,r.centerY,r.bottom],ty,frameHeight]]){
       for(const n of matchGuideAnchors(anchors,targets,pixels))if(!matches[axis].some(v=>Math.abs(v-n)*pixels<2))matches[axis].push(n);
     }
   }
   return matches;
 }
 // Work in displayed photo pixels so the gap labels and tolerance are device-independent.
 // Only compare facing sections with overlapping perpendicular projections. Keep the
 // nearest visible neighbour in each direction, not gaps across intervening sections.
 function spacingGuidePairs(rects,axis){
   const [start,end,crossStart,crossEnd]=axis==='x'?['left','right','top','bottom']:['top','bottom','left','right'];
   const candidates=[];
   for(const a of rects)for(const b of rects){
     if(a.id===b.id)continue;
     const gap=b[start]-a[end],lo=Math.max(a[crossStart],b[crossStart]),hi=Math.min(a[crossEnd],b[crossEnd]);
     if(gap<1||hi-lo<1)continue;
     // Don't draw through a section that occupies any of the shared corridor.
     // Choose a free slice of the corridor if a third section only partly blocks it.
     let spans=[[lo,hi]];
     for(const c of rects){
       if(c.id===a.id||c.id===b.id||c[end]<=a[end]+.01||c[start]>=b[start]-.01)continue;
       spans=spans.flatMap(([l,r])=>{
         const cl=Math.max(l,c[crossStart]),cr=Math.min(r,c[crossEnd]);
         return cr<=cl?[[l,r]]:[[l,cl],[cr,r]].filter(([u,v])=>v-u>=1);
       });
     }
     if(!spans.length)continue;
     const [l,r]=spans.sort((u,v)=>(v[1]-v[0])-(u[1]-u[0]))[0];
     candidates.push({axis,a:a.id,b:b.id,start:a[end],end:b[start],cross:(l+r)/2,gap});
   }
   return candidates.filter(g=>!candidates.some(other=>other.gap<g.gap-.01&&(other.a===g.a||other.b===g.b)));
 }
 function spacingGuideMeasurements(bounds,selected,credit,frameWidth,frameHeight){
   if(!frameWidth||!frameHeight)return [];
   const rects=[];
   const add=(b,t,id)=>{
     if(!b)return;
     const r=sectionMetrics(b,t),clip=(v,max)=>Math.max(0,Math.min(max,v));
     const out={id,left:clip(r.left*frameWidth,frameWidth),right:clip(r.right*frameWidth,frameWidth),top:clip(r.top*frameHeight,frameHeight),bottom:clip(r.bottom*frameHeight,frameHeight)};
     if(out.right-out.left>=1&&out.bottom-out.top>=1)rects.push(out);
   };
   bounds.forEach((b,i)=>add(b,sectionTransform(i),i));
   add(credit,{x:0,y:0,z:1},'credit');
   const selectedSet=new Set(selected),out=[];
   for(const axis of ['x','y']){
     const pairs=spacingGuidePairs(rects,axis);
     const active=pairs.filter(g=>selectedSet.has(g.a)||selectedSet.has(g.b)).sort((a,b)=>a.gap-b.gap);
     // Show the adjacent gaps plus one or more matching reference gaps elsewhere.
     const chosen=active.slice(0,4);
     for(const g of active){
       for(const other of pairs){
         if(other===g||Math.abs(g.gap-other.gap)>2||chosen.includes(other)||chosen.length>=6)continue;
         chosen.push(other);
       }
     }
     for(const g of chosen)out.push({...g,equal:chosen.some(other=>other!==g&&Math.abs(g.gap-other.gap)<=2)});
   }
   return out;
 }
 function drawSpacingGuides(item,live,selected,width,height){
   const svg=item._spacingGuides;
   if(!svg||!width||!height)return;
   const measurements=spacingGuideMeasurements(live._resultBounds||[],selected,live._creditBounds,width,height);
   if(!measurements.length)return;
   svg.setAttribute('viewBox',`0 0 ${width} ${height}`);
   const ns='http://www.w3.org/2000/svg';
   const append=(tag,attrs)=>{const el=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));svg.append(el);return el;};
   const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   const labelBoxes=[];
   // Draw rulers first so the labels always stay readable above the lines.
   for(const g of measurements){
     const p=g.cross,s=g.start,e=g.end,tick=3;
     const d=g.axis==='x'?`M${s} ${p}H${e} M${s} ${p-tick}V${p+tick} M${e} ${p-tick}V${p+tick}`:`M${p} ${s}V${e} M${p-tick} ${s}H${p+tick} M${p-tick} ${e}H${p+tick}`;
     append('path',{d,class:'gap-line'+(g.equal?' is-equal':'')});
   }
   for(const g of measurements){
     const label=(g.equal?'≈ ':'')+Math.round(g.gap)+' px',bw=Math.min(width-2,label.length*5.7+8),bh=15;
     const middle=(g.start+g.end)/2;
     const possibilities=g.axis==='x'?[[middle,g.cross-12],[middle,g.cross+12]]:[[g.cross+bw/2+6,middle],[g.cross-bw/2-6,middle]];
     const fit=([x,y])=>({x:clamp(x,bw/2+1,width-bw/2-1),y:clamp(y,bh/2+1,height-bh/2-1)});
     const possible=possibilities.map(fit);
     const free=p=>!labelBoxes.some(b=>Math.abs(b.x-p.x)<(b.w+bw)/2+2&&Math.abs(b.y-p.y)<bh+2);
     const point=possible.find(free);
     if(!point)continue;
     const {x,y}=point;labelBoxes.push({x,y,w:bw});
     append('rect',{x:x-bw/2,y:y-bh/2,width:bw,height:bh,rx:3,class:'gap-bg'});
     const text=append('text',{x,y,class:'gap-label'+(g.equal?' is-equal':'')});text.textContent=label;
   }
   svg.style.display='block';
 }
 function updateAlignmentGuides(item,live,activeIndex){
   if(!item?._guides)return;
   hideAlignmentGuides(item);
   const rect=live.parentElement.getBoundingClientRect();
   const selected=item._multiMode&&item._selectedSections?.has(activeIndex)?Array.from(item._selectedSections):[activeIndex];
   const bounds=live._resultBounds||[];
   // Give credit matches priority so nearby section/photo guides cannot mask them.
   const matches=creditGuideMatches(bounds,selected,live._creditBounds,rect.width,rect.height);
   for(const axis of ['x','y'])matches[axis]=matches[axis].slice(0,3);
   for(const i of [activeIndex,...selected.filter(i=>i!==activeIndex)]){
     const m=alignmentMatches(bounds,i,rect.width,rect.height,selected);
     for(const axis of ['x','y'])for(const n of m[axis])if(matches[axis].length<3&&!matches[axis].some(v=>Math.abs(v-n)<.002))matches[axis].push(n);
   }
   matches.x.forEach((val,i)=>{const el=item._guides.v[i];el.style.left=(val*100)+'%';el.style.display='block';});
   matches.y.forEach((val,i)=>{const el=item._guides.h[i];el.style.top=(val*100)+'%';el.style.display='block';});
   drawSpacingGuides(item,live,selected,rect.width,rect.height);
   if(activeIndex===ROUTE_SECTION&&bounds[ROUTE_SECTION]&&item._angleHint){
     const t=sectionTransform(ROUTE_SECTION),r=transformedBounds(bounds[ROUTE_SECTION],t),hint=item._angleHint;
     const angle=normalizeMapAngle(t.angle||0),snapped=Math.abs(angle-Math.round(angle/90)*90)<1e-6;
     hint.textContent=(Math.round(angle)%360)+'°';hint.classList.toggle('is-snapped',snapped);
     const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
     hint.style.left=clamp((r.x+r.w/2)*rect.width,24,Math.max(24,rect.width-24))+'px';
     // Keep the angle label separate from the handles above the map.
     const bottom=(r.y+r.h)*rect.height;
     hint.style.top=clamp(bottom+4<=rect.height-19?bottom+4:bottom-20,2,Math.max(2,rect.height-19))+'px';hint.hidden=false;
   }
 }
 const PREVIEW_HINT_IDLE_DELAY=2000, EDIT_HINT_IDLE_DELAY=2000;
 // Dismissal belongs to the selected photo AND layout, not to the whole editor.
 const photoHintStates=new Map();
 function photoHintState(key=fields.resultsLayout.value){
   if(!photoHintStates.has(key))photoHintStates.set(key,{opened:new Set(),used:new Set(),cropPinch:false});
   return photoHintStates.get(key);
 }
 function markPhotoToolsUsed(sections){
   const {opened,used}=photoHintState();
   for(const section of sections){
     const tool=section===ROUTE_SECTION?'map':'elements';
     opened.add(tool);
     used.add(tool);
   }
 }
 const HINT_LONG_PRESS_DELAY=1000,HINT_LONG_PRESS_SLOP=12;
 let hintTimer=0,hintFrame=0,hintHoldTimer=0,hintHold=null;
 function queuePhotoHints(){
   if(hintFrame||dialog.classList.contains('finisher-hints-paused'))return;
   hintFrame=requestAnimationFrame(()=>{
     hintFrame=0;
     if(dialog.open&&!activeCrop&&!dialog.classList.contains('finisher-hints-paused'))syncPhotoHints();
   });
 }
 function showPhotoHints(){
   if(hintHold?.qualified)return;
   clearTimeout(hintTimer);hintTimer=0;
   dialog.classList.remove('finisher-hints-paused');
   queuePhotoHints();
 }
 function touchesHintArea(target){
   // Only a press on the photo/preview can hide hints; not the logo toggle.
   return !!target?.closest?.('.finisher-preview-frame')&&!target.closest('button,.finisher-watermark-toggle');
 }
 function endHintHold(){
   clearTimeout(hintHoldTimer);hintHoldTimer=0;
   const qualified=hintHold?.qualified;hintHold=null;
   if(qualified){
     clearTimeout(hintTimer);
     hintTimer=setTimeout(showPhotoHints,activeCrop||resultsEditing()?EDIT_HINT_IDLE_DELAY:PREVIEW_HINT_IDLE_DELAY);
   }
 }
 function startHintHold(kind,id,x,y,target){
   if(!touchesHintArea(target))return;
   if(hintHold){endHintHold();return;}
   const hold={kind,id,x,y,qualified:false};hintHold=hold;
   hintHoldTimer=setTimeout(()=>{
     hintHoldTimer=0;
     if(hintHold!==hold||!dialog.open)return;
     hold.qualified=true;
     clearTimeout(hintTimer);hintTimer=0;
     dialog.classList.add('finisher-hints-paused');
   },HINT_LONG_PRESS_DELAY);
 }
 function moveHintHold(kind,id,x,y){
   if(hintHold?.kind===kind&&hintHold.id===id&&!hintHold.qualified&&Math.hypot(x-hintHold.x,y-hintHold.y)>HINT_LONG_PRESS_SLOP)endHintHold();
 }
 // Use native touch events for fingers, and pointer events for mouse/pen.
 // Do not prevent the native photo-saving menu or alter collection timing.
 dialog.addEventListener('pointerdown',e=>{
   if(e.pointerType==='touch'||e.button!==0)return;
   startHintHold('pointer',e.pointerId,e.clientX,e.clientY,e.target);
 },true);
 window.addEventListener('pointermove',e=>moveHintHold('pointer',e.pointerId,e.clientX,e.clientY),true);
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
   if(hintHold?.kind==='pointer'&&hintHold.id===e.pointerId)endHintHold();
 },true);
 dialog.addEventListener('touchstart',e=>{
   if(e.touches.length!==1){endHintHold();return;}
   const t=e.changedTouches[0];if(t)startHintHold('touch',t.identifier,t.clientX,t.clientY,e.target);
 },{capture:true,passive:true});
 window.addEventListener('touchmove',e=>{
   if(e.touches.length!==1){endHintHold();return;}
   const t=e.touches[0];moveHintHold('touch',t.identifier,t.clientX,t.clientY);
 },{capture:true,passive:true});
 for(const type of ['touchend','touchcancel'])window.addEventListener(type,e=>{
   if(hintHold?.kind==='touch'&&Array.from(e.changedTouches).some(t=>t.identifier===hintHold.id))endHintHold();
 },{capture:true,passive:true});
 // A context menu, quick tap, scroll, wheel or keyboard action must not hide hints.
 window.addEventListener('blur',endHintHold);
 dialog.addEventListener('close',()=>{
   endHintHold();clearTimeout(hintTimer);
   cancelAnimationFrame(hintFrame);hintTimer=hintFrame=0;
   dialog.classList.remove('finisher-hints-paused');
 });

 function hintRect(b,width,height){
   const x=Math.max(0,b.x)*width,y=Math.max(0,b.y)*height;
   return {x,y,w:Math.min(1,b.x+b.w)*width-x,h:Math.min(1,b.y+b.h)*height-y};
 }
 // Find the closest free position to the actual visible map or statistic.
 function findHintPlacement(label,targets,width,height,obstacles,overWatermark,{editing=false,handles=null,category=null,faces=[],routePoints=[]}={}){
   const {width:w,height:h}=label.getBoundingClientRect(),margin=6;
   if(w+2*margin>width||h+2*margin>height)return null;
   const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   let best=null,score=Infinity;
   for(const {i,box} of targets){
     const cx=box.x+box.w/2,cy=box.y+box.h/2,locations=new Map();
     const add=(x,y)=>{
       x=clamp(x,margin,width-w-margin);y=clamp(y,margin,height-h-margin);
       const k=Math.round(x)+','+Math.round(y);
       if(!locations.has(k))locations.set(k,{x,y,w,h});
     };
     for(const gap of [6,9,13,18,22]){
       for(const x of [box.x,cx-w/2,box.x+box.w-w,box.x-w*.5,box.x+box.w-w*.5]){
         add(x,box.y-h-gap);add(x,box.y+box.h+gap);
       }
       for(const y of [box.y,cy-h/2,box.y+box.h-h,box.y-h*.5,box.y+box.h-h*.5]){
         add(box.x-w-gap,y);add(box.x+box.w+gap,y);
       }
     }
     // Only search beside the target, including intermediate positions along its edges.
     for(let n=0;n<=12;n++){
       const x=box.x-w+(box.w+w)*n/12,y=box.y-h+(box.h+h)*n/12;
       for(const gap of [6,12,20]){
         add(x,box.y-h-gap);add(x,box.y+box.h+gap);
         add(box.x-w-gap,y);add(box.x+box.w+gap,y);
       }
     }
     const handleOptions=handles?.get(i);
     for(const p of locations.values()){
       if(obstacles.some(b=>overlapArea(p,b,5)>0)||overWatermark({x:p.x/width,y:p.y/height,w:w/width,h:h/height})>0)continue;
       let handle;
       if(handleOptions){
         const clear=handleOptions.filter(({box})=>!overlapArea(p,box,5));
         handle=clear.find(({box})=>!obstacles.some(other=>overlapArea(box,other)>0))||clear[0];
         if(!handle)continue;
       }
       const dx=Math.max(0,box.x-(p.x+w),p.x-(box.x+box.w));
       const dy=Math.max(0,box.y-(p.y+h),p.y-(box.y+box.h));
       const gap=Math.hypot(dx,dy);
       // Keep text within 22 CSS pixels of the relevant element, never across the photo.
       if(gap>22)continue;
       const routeGap=routePoints.length?Math.min(...routePoints.map(q=>Math.hypot(
         Math.max(0,p.x-q.x,q.x-(p.x+w)),Math.max(0,p.y-q.y,q.y-(p.y+h))))):gap;
       if(routePoints.length&&routeGap>26)continue;
       const centerDistance=Math.hypot(p.x+w/2-cx,p.y+h/2-cy);
       const facePenalty=faces.reduce((sum,b)=>sum+overlapArea(p,b,4)/(w*h)*250,0);
       const cost=2*Math.abs(gap-7)+routeGap*.6+.035*centerDistance+facePenalty+
         (category&&overlapArea(p,category,6)>0?30:0);
       if(cost<score){best={i,position:p,handle,cost};score=cost;}
     }
   }
   return best;
 }
 // Search additional nearby free rectangles, never sacrificing element visibility.
 function fallbackHintPlacement(label,targets,width,height,obstacles,overWatermark,{faces=[],routePoints=[],other=null,handles=null,maxGap=22}={}){
   const {width:w,height:h}=label.getBoundingClientRect(),margin=6,clearance=5;
   if(w+2*margin>width||h+2*margin>height)return null;
   const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   const blocked=[...obstacles,...(other?[other.position]:[])];
   const distance=(p,q)=>Math.hypot(Math.max(0,p.x-(q.x+q.w),q.x-(p.x+p.w)),Math.max(0,p.y-(q.y+q.h),q.y-(p.y+p.h)));
   let best=null;
   for(const {i,box} of targets){
     const minX=Math.max(margin,box.x-w-maxGap),maxX=Math.min(width-w-margin,box.x+box.w+maxGap);
     const minY=Math.max(margin,box.y-h-maxGap),maxY=Math.min(height-h-margin,box.y+box.h+maxGap);
     if(minX>maxX||minY>maxY)continue;
     const xs=new Set(),ys=new Set();
     const addX=x=>xs.add(clamp(x,minX,maxX)),addY=y=>ys.add(clamp(y,minY,maxY));
     addX(minX);addX(maxX);addY(minY);addY(maxY);
     addX(box.x+box.w/2-w/2);addY(box.y+box.h/2-h/2);
     // Exact obstacle-edge candidates find slots missed by evenly spaced samples.
     for(const b of [...blocked,...faces,box]){
       addX(b.x-w-clearance);addX(b.x+b.w+clearance);
       addY(b.y-h-clearance);addY(b.y+b.h+clearance);
     }
     for(let n=0;n<=12;n++){
       addX(minX+(maxX-minX)*n/12);addY(minY+(maxY-minY)*n/12);
     }
     for(const x of xs)for(const y of ys){
       const p={x,y,w,h},gap=distance(p,box);
       if(gap>maxGap||blocked.some(b=>overlapArea(p,b,clearance)>0)||
         overWatermark({x:x/width,y:y/height,w:w/width,h:h/height})>0)continue;
       const routeGap=routePoints.length?routePoints.reduce((best,q)=>Math.min(best,Math.hypot(Math.max(0,p.x-q.x,q.x-(p.x+w)),Math.max(0,p.y-q.y,q.y-(p.y+h)))),Infinity):gap;
       if(routePoints.length&&routeGap>maxGap+4)continue;
       let handle;
       const options=handles?.get(i);
       if(options){handle=options.find(({box})=>!overlapArea(p,box,clearance));if(!handle)continue;}
       const facePenalty=faces.reduce((sum,b)=>sum+overlapArea(p,b,4)/(w*h)*250,0);
       const cost=2*Math.abs(gap-7)+routeGap*.6+facePenalty+.035*Math.hypot(x+w/2-box.x-box.w/2,y+h/2-box.y-box.h/2);
       if(!best||cost<best.cost)best={i,position:p,handle,cost};
     }
   }
   return best;
 }
 function resultHandleCenter(box,width,height,pair,placement){
   const clamp=(value,lo,hi)=>Math.max(lo,Math.min(hi,value));
   const half=pair?37:18,top=box.y,bottom=box.y+box.h;
   let x=box.x+box.w/2,y=top>=39?top-21:bottom+39<=height?bottom+21:top+19;
   if(placement==='start')x=box.x;
   if(placement==='end')x=box.x+box.w;
   if(placement==='left'){x=box.x-21;y=top+box.h/2;}
   if(placement==='right'){x=box.x+box.w+21;y=top+box.h/2;}
   if(placement==='below')y=bottom+21;
   return {x:clamp(x,half,Math.max(half,width-half)),y:clamp(y,18,Math.max(18,height-18))};
 }
 function syncPhotoHints(){
   const item=gallery.querySelector('.finisher-photo-item'),live=item?.querySelector('.finisher-live-preview');
   const layer=live?.parentElement.querySelector('.finisher-photo-hints');
   if(!layer)return;
   // Keep animated hint nodes mounted across canvas/PNG refreshes.
   // Removing and reinserting them restarts their CSS animation timeline.
   const existingHints=new Map(Array.from(layer.querySelectorAll('[data-hint-kind]'),label=>[label.dataset.hintKind,label]));
   const hideHint=kind=>{const label=existingHints.get(kind);if(label)label.style.visibility='hidden';};
   const frame=layer.getBoundingClientRect();
   const {width,height}=frame;
   if(!width||!height)return;
   const editing=item.dataset.adjustResults==='1',mapOnly=item.dataset.adjustMode==='map';
   const sections=(live._resultBounds||[]).flatMap((b,i)=>{
     if(!b)return [];
     const box=hintRect(transformedBounds(b,sectionTransform(i)),width,height);
     return box.w>0&&box.h>0?[{i,box}]:[];
   });
   const hintState=photoHintState();
   const dismissed=editing?hintState.used:hintState.opened;
   const visibleMap=sections.find(({i})=>i===ROUTE_SECTION);
   // Even if automatic placement cannot draw a clear map, coach the user
   // near its suggested position so Customize Map remains discoverable.
   const proposedMap=!visibleMap&&live._routePlacement?.bounds;
   const proposedBox=proposedMap?hintRect(proposedMap,width,height):null;
   const map=!dismissed.has('map')&&fields.includeRoute.checked&&
     (visibleMap||(proposedBox&&proposedBox.w>0&&proposedBox.h>0?{i:ROUTE_SECTION,box:proposedBox}:null));
   const showResults=!mapOnly&&isCompactLayout()&&!dismissed.has('elements');
   const resultTargets=showResults?(live._hintStats||[]).flatMap(({i,stat,box})=>{
     const visible=hintRect(box,width,height);
     return visible.w>0&&visible.h>0?[{i,stat,box:visible}]:[];
   }):[];
   if(!map)hideHint('map');
   if(!resultTargets.length)hideHint('elements');
   if(!map&&!resultTargets.length){
     if(item._chooseInitialHintSection){item._chooseInitialHintSection=false;syncResultTargets(item,live);}
     return;
   }
   const fixed=[];
   if(live._creditBounds)fixed.push(hintRect(live._creditBounds,width,height));
   // Both color variants reserve the same combined space, so changing
   // watermark color alone does not change the instructional hint layout.
   const hintMarks=fields.includeWatermark.checked?(hasWatermarkColorPair()?availableWatermarkVersions.filter(entry=>entry.image&&(entry.version==='dark'||entry.version==='white')).map(entry=>entry.image):[markCache?.image]):[];
   const hintMasks=hintMarks.map(mark=>watermarkOverlap(mark,width,height));
   const overWatermark=region=>hintMasks.reduce((sum,check)=>sum+check(region),0);
   const actionButtons=Array.from(item.querySelectorAll('.finisher-element-handle:not([hidden])'),handle=>{
     const rect=handle.getBoundingClientRect();
     return {x:rect.left-frame.left,y:rect.top-frame.top,w:rect.width,h:rect.height};
   });
   fixed.push(...actionButtons);
   if(item._watermarkToggle&&!item._watermarkToggle.hidden){const r=item._watermarkToggle.getBoundingClientRect();fixed.push({x:r.left-frame.left,y:r.top-frame.top,w:r.width,h:r.height});}
   const hint=(kind,text,buttonName)=>{
     let label=existingHints.get(kind);
     if(!label){
       label=document.createElement('span');label.dataset.hintKind=kind;
       const ring=document.createElement('span');ring.className='finisher-hint-ring';ring.setAttribute('aria-hidden','true');
       const content=document.createElement('span');content.className='finisher-hint-content';
       label.append(ring,content);layer.append(label);existingHints.set(kind,label);
     }
     const className=editing?'finisher-photo-hint':'finisher-photo-hint finisher-preview-hint';
     if(label.className!==className)label.className=className;
     const contentKey=JSON.stringify([text,buttonName]);
     if(label._hintContentKey!==contentKey){
       const content=label.querySelector('.finisher-hint-content');
       if(buttonName){
         const bold=document.createElement('strong');bold.textContent='"'+buttonName+'"';
         content.replaceChildren('Tap ',bold,text);
       }else content.textContent=text;
       label._hintContentKey=contentKey;
     }
     // Reset the measurement width, not the animated border element.
     label.style.maxWidth='';
     return label;
   };
   const positionHint=(label,i,{x,y})=>{
     label.dataset.hintSection=String(i);
     label.style.left=x+'px';label.style.top=y+'px';label.style.visibility='';
   };
   const mapLabel=map?hint('map',editing&&item._multiMode&&!item._selectedSections.has(ROUTE_SECTION)?'Tap to select':
     editing?'Drag to move\nPinch to resize\nTwist to rotate':'\nto move, resize, recolor or rotate the map',editing?null:'Customize Map'):null;
   const resultLabel=resultTargets.length?hint('elements',editing?(item._multiMode?'Tap to select or drag':'Drag to move'):'\nto move the results',editing?null:'Adjust Elements Position'):null;
   // Protect every visible overlay for both hints, regardless of the active layout or edit mode.
   const statBounds=(live._hintStats||[]).map(({box})=>hintRect(box,width,height)).filter(b=>b.w>0&&b.h>0);
   const categoryBounds=live._hintCategoryBounds?hintRect(live._hintCategoryBounds,width,height):null;
   const protectedBounds=[...sections.map(({box})=>box),...fixed,...statBounds,
     ...(categoryBounds&&categoryBounds.w>0&&categoryBounds.h>0?[categoryBounds]:[])];
   const statsObstacles=protectedBounds,mapObstacles=protectedBounds;
   const faces=(live._hintFaces||[]).map(b=>hintRect(b,width,height)).filter(b=>b.w>0&&b.h>0);
   const initialHandles=item._chooseInitialHintSection?new Map(sections.map(({i,box})=>{
     const handles=['default','start','end','left','right','below'].map(placement=>{
       const center=resultHandleCenter(box,width,height,false,placement);
       return {placement,box:{x:center.x-16,y:center.y-16,w:32,h:32}};
     });
     return [i,handles];
   })):null;
   const targets=item._initialHintSection==null?resultTargets:resultTargets.filter(({i})=>i===item._initialHintSection);
   const category=editing&&live._hintCategoryBounds?hintRect(live._hintCategoryBounds,width,height):null;
   const reserved=placement=>placement?[placement.position]:[];
   const routePoints=(live._hintRoutePoints||[]).filter(q=>q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1).map(q=>({x:q.x*width,y:q.y*height}));
   const placeClearHint=(label,targets,obstacles,other,options,maxGap)=>{
     if(!label||!targets.length)return null;
     const blocked=[...obstacles,...reserved(other)];
     // Retain the fast nearby search, then look at exact obstacle edges.
     return findHintPlacement(label,targets,width,height,blocked,overWatermark,options)||
       fallbackHintPlacement(label,targets,width,height,blocked,overWatermark,{...options,maxGap});
   };
   const placeMap=(other,radius)=>placeClearHint(mapLabel,map?[map]:[],mapObstacles,other,{editing,faces,routePoints},radius);
   const placeStats=(other,radius)=>placeClearHint(resultLabel,targets,statsObstacles,other,{editing,handles:initialHandles,category,faces},radius);
   const labels=[mapLabel,resultLabel];
   const setWidths=widths=>labels.forEach((label,i)=>{if(label)label.style.maxWidth=widths[i];});
   const normalWidths=labels.map(label=>label?.style.maxWidth||'');
   const compactWidth=Math.min(126,Math.max(94,width*.38),width-12)+'px';
   const narrowWidth=Math.min(102,Math.max(90,width*.30),width-12)+'px';
   const widthOptions=[normalWidths,[compactWidth,compactWidth],[narrowWidth,narrowWidth]];
   // Also try narrowing only one hint: different gaps suit wide and tall boxes.
   if(mapLabel&&resultLabel)widthOptions.push([normalWidths[0],compactWidth],[compactWidth,normalWidths[1]],
     [normalWidths[0],narrowWidth],[narrowWidth,normalWidths[1]]);
   const required=Number(!!mapLabel)+Number(!!resultLabel);
   const pairCount=(m,r)=>Number(!!m)+Number(!!r);
   const pairCost=(m,r)=>(m?.cost||0)+(r?.cost||0);
   let best=null;
   // Keep the smallest radius possible, progressively extending only when necessary.
   search: for(const radius of [22,40,60,80]){
     for(const widths of widthOptions){
       setWidths(widths);
       let m=placeMap(null,radius),r=placeStats(m,radius);
       if(mapLabel&&resultLabel&&(!m||!r)){
         const rr=placeStats(null,radius),mm=placeMap(rr,radius);
         if(pairCount(mm,rr)>pairCount(m,r)||
            (pairCount(mm,rr)===pairCount(m,r)&&pairCost(mm,rr)<pairCost(m,r))){m=mm;r=rr;}
       }
       const count=pairCount(m,r);
       if(!best||count>best.count)best={m,r,widths:[...widths],count};
       if(count===required)break search;
     }
   }
   setWidths(best?.widths||normalWidths);
   const mapPlacement=best?.m||null,result=best?.r||null;
   // No overlapping fallback: if no nearby clear slot exists, omit the hint
   // for this frame only. Its per-layout dismissal state is not modified.
   if(item._chooseInitialHintSection){
     item._chooseInitialHintSection=false;
     item._initialHintSection=result?.i;
     item._initialHandlePlacement=result?.handle?.placement;
     item._activeHandleSection=result?.i;
     syncResultTargets(item,live);
     hideHint('map');hideHint('elements');
     return;
   }
   if(mapLabel){
     if(mapPlacement){positionHint(mapLabel,ROUTE_SECTION,mapPlacement.position);}
     else hideHint('map');
   }
   if(resultLabel){
     if(result){positionHint(resultLabel,result.i,result.position);}
     else hideHint('elements');
   }

 }

 function syncResultTargets(item,live){
   const bounds=live._resultBounds||[],names=currentSectionNames();
   const adjusting=item.dataset.adjustResults==='1',mapOnly=item.dataset.adjustMode==='map';
   const movableIndices=adjusting?bounds.map((b,i)=>b&&i!==FIXED_FOOTER&&(!mapOnly||i===ROUTE_SECTION)&& (i!==ROUTE_SECTION||fields.includeRoute.checked)?i:null).filter(i=>i!==null):[];
   if(mapOnly)item._activeHandleSection=ROUTE_SECTION;
   else if(!item._chooseInitialHintSection&&!movableIndices.includes(item._activeHandleSection))item._activeHandleSection=movableIndices[0];
   const rect=live.parentElement.getBoundingClientRect();
   item.querySelectorAll('[data-result-section]').forEach(el=>{
     const i=Number(el.dataset.resultSection),b=bounds[i],name=i===ROUTE_SECTION?'Race map':(live._hintStats||[]).find(x=>x.i===i)?.stat||({0:'Runner name',1:'Category / finisher',4:'Dog name'}[i])||names[i]||('Element '+(i+1));
     const selected=adjusting&&item._multiMode&&item._selectedSections.has(i);el.classList.toggle('is-selected',selected);el.setAttribute('aria-label',name+(i===ROUTE_SECTION?': drag, pinch or twist to rotate':': drag or pinch')+(selected?' (selected)':''));
     const movable=movableIndices.includes(i),active=movable&&i===item._activeHandleSection;el.hidden=!movable;el.classList.toggle('is-handle-active',active);
     const move=item._moveHandles?.[i],rotate=i===ROUTE_SECTION?item._mapRotateHandle:null;
     for(const handle of [move,rotate].filter(Boolean)){
       if(!active&&!handle.hidden)handle._cancelGesture?.();
       handle.hidden=!active;
     }
     if(!movable)return;
     const r=transformedBounds(b,sectionTransform(i));
     const x=Math.max(0,r.x),y=Math.max(0,r.y),right=Math.min(1,r.x+r.w),bottom=Math.min(1,r.y+r.h);
     el.style.left=(100*x)+'%';el.style.top=(100*y)+'%';
     el.style.width=(100*Math.max(0,right-x))+'%';el.style.height=(100*Math.max(0,bottom-y))+'%';
     if(!active||!rect.width||!rect.height)return;
     // Keep the controls close to the selected section, above it whenever possible.
     // Fall back below (or just inside the edge) when there is no room above.
     const pair=!!rotate;
     const placement=item._initialHintSection===i?item._initialHandlePlacement:undefined;
     const {x:cx,y:cy}=resultHandleCenter({x:x*rect.width,y:y*rect.height,w:(right-x)*rect.width,
       h:(bottom-y)*rect.height},rect.width,rect.height,pair,placement);
     if(move){move.style.left=(cx+(pair?19:0))+'px';move.style.top=cy+'px';}
     if(rotate){rotate.style.left=(cx-19)+'px';rotate.style.top=cy+'px';}
   });
   if(!adjusting)hideAlignmentGuides(item);
   positionWatermarkToggle(item,live);
   queuePhotoHints();
 }
 // Move all selected sections with a common translation; pinch scales around the finger midpoint.
 function moveResultGroup(bounds,indices,before,after,factor){
   const groups=indices.filter(i=>bounds[i]).map(i=>({b:bounds[i],t:sectionTransform(i)}));
   if(!groups.length)return;
   const onlyRoute=indices.length===1&&indices[0]===ROUTE_SECTION;
   if(indices.includes(ROUTE_SECTION)&&bounds[ROUTE_SECTION]){
     sectionTransform(ROUTE_SECTION).baseBounds??=bounds[ROUTE_SECTION];
   }
   const lo=Math.max(...groups.map(({t})=>.35/t.z)),hi=Math.min(...groups.map(({b,t})=>{
     const unit=transformedBounds(b,{x:0,y:0,z:1,angle:t.angle});
     return Math.min(3/t.z,onlyRoute?Math.min(1/unit.w,1/unit.h)/t.z:Infinity);
   }));
   const ratio=Math.min(hi,Math.max(lo,factor));
   const next=groups.map(({b,t})=>({b,t,z:t.z*ratio,x:after.x-b.x-(before.x-b.x-t.x)*ratio,y:after.y-b.y-(before.y-b.y-t.y)*ratio}));
   // A common correction keeps the group together while leaving a reachable part on screen.
   let minX=-Infinity,maxX=Infinity,minY=-Infinity,maxY=Infinity;
   for(const n of next){const r=transformedBounds(n.b,{x:n.x,y:n.y,z:n.z,angle:n.t.angle}),bw=r.w,bh=r.h;const mx=onlyRoute?bw:Math.min(.05,bw),my=onlyRoute?bh:Math.min(.035,bh);minX=Math.max(minX,mx-bw-r.x);maxX=Math.min(maxX,1-mx-r.x);minY=Math.max(minY,my-bh-r.y);maxY=Math.min(maxY,1-my-r.y);}
   const correction=(lo,hi)=>lo<=hi?Math.max(lo,Math.min(hi,0)):0;
   const dx=correction(minX,maxX),dy=correction(minY,maxY);
   for(const n of next)Object.assign(n.t,{x:n.x+dx,y:n.y+dy,z:n.z});
 }
 // Magnetic alignment in displayed CSS pixels. The raw drag is kept separate
 // from the displayed snap, so slow movement can still pull away from a guide.
 const MAGNET_ENTER_PX=10,MAGNET_RELEASE_PX=18;
 function magnetResultGroup(bounds,indices,credit,width,height,state){
   const moving=new Set(indices),active=[],fixed=[];
   bounds.forEach((b,i)=>{if(!b)return;(moving.has(i)?active:fixed).push({id:i,...sectionMetrics(b,sectionTransform(i))});});
   if(!active.length||!width||!height)return;
   if(credit)fixed.push({id:'credit',...sectionMetrics(credit,{x:0,y:0,z:1})});
   const anchors=active.slice();
   if(active.length>1){
     const left=Math.min(...active.map(r=>r.left)),right=Math.max(...active.map(r=>r.right));
     const top=Math.min(...active.map(r=>r.top)),bottom=Math.max(...active.map(r=>r.bottom));
     anchors.push({id:'group',left,right,top,bottom,centerX:(left+right)/2,centerY:(top+bottom)/2});
   }
   const onlyRoute=indices.length===1&&indices[0]===ROUTE_SECTION;
   const corrections={x:0,y:0};
   for(const [axis,keys,pixels,crossKeys,crossPixels] of [['x',['left','centerX','right'],width,['top','bottom'],height],['y',['top','centerY','bottom'],height,['left','right'],width]]){
     const [start,mid,end]=keys;
     let lo=-Infinity,hi=Infinity;
     for(const i of indices){const b=bounds[i];if(!b)continue;const t=sectionTransform(i),r=transformedBounds(b,t),length=axis==='x'?r.w:r.h,position=r[axis],reachable=onlyRoute?length:Math.min(axis==='x'?.05:.035,length);lo=Math.max(lo,reachable-length-position);hi=Math.min(hi,1-reachable-position);}
     const candidates=[];
     const add=(key,delta,priority=0)=>{if(Number.isFinite(delta)&&delta>=lo-1e-9&&delta<=hi+1e-9)candidates.push({key,delta,priority});};
     for(const a of anchors){
       for(const k of keys){
         for(const b of fixed)for(const q of keys){if(b[q]>=0&&b[q]<=1)add(`align:${a.id}:${k}:${b.id}:${q}`,b[q]-a[k],k===q?0:1);}
         for(const [j,target] of [0,.5,1].entries())add(`frame:${a.id}:${k}:${j}`,target-a[k],2);
       }
     }
     // Equal-gap snapping: center a moving section between two facing neighbours,
     // or match its adjacent gap to an existing visible stationary gap.
     const crossOverlap=(a,b)=>Math.min(a[crossKeys[1]],b[crossKeys[1]])-Math.max(a[crossKeys[0]],b[crossKeys[0]])>=1/crossPixels;
     const pxRect=r=>({id:r.id,left:r.left*width,right:r.right*width,top:r.top*height,bottom:r.bottom*height});
     const fixedGaps=spacingGuidePairs(fixed.map(pxRect),axis);
     for(const a of active){
       const near=fixed.filter(b=>crossOverlap(a,b));
       const previous=near.filter(b=>b[end]<=a[start]+MAGNET_ENTER_PX/pixels).sort((a,b)=>b[end]-a[end])[0];
       const following=near.filter(b=>b[start]>=a[end]-MAGNET_ENTER_PX/pixels).sort((a,b)=>a[start]-b[start])[0];
       if(previous&&following&&previous.id!==following.id&&following[start]-previous[end]>=a[end]-a[start]){
         add(`balance:${a.id}:${previous.id}:${following.id}`,((previous[end]+following[start])/2)-a[mid],1);
       }
       for(const g of fixedGaps){
         if(previous)add(`gap-before:${a.id}:${previous.id}:${g.a}:${g.b}`,previous[end]+g.gap/pixels-a[start],2);
         if(following)add(`gap-after:${a.id}:${following.id}:${g.a}:${g.b}`,following[start]-g.gap/pixels-a[end],2);
       }
     }
     const lock=state[axis];
     const held=candidates.find(c=>c.key===lock&&Math.abs(c.delta)*pixels<=MAGNET_RELEASE_PX);
     const chosen=held||candidates.filter(c=>Math.abs(c.delta)*pixels<=MAGNET_ENTER_PX).sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta)||a.priority-b.priority)[0];
     state[axis]=chosen?.key||null;corrections[axis]=chosen?.delta||0;
   }
   for(const i of indices){if(!bounds[i])continue;const t=sectionTransform(i);t.x+=corrections.x;t.y+=corrections.y;}
   state.dx=corrections.x;state.dy=corrections.y;
 }
 function setupResultGestures(frame,live,item){
   for(let i=0;i<MAX_RESULT_SECTIONS;i++){
     const zone=document.createElement('div');zone.className='finisher-result-touch';zone.dataset.resultSection=String(i);zone.hidden=true;frame.append(zone);
     const pointers=new Map();let moved=false,wheelGuideTimer=0,initial=null,hadPinch=false,gestureIndices=[i],magnet={},wheelMagnet={};
     const indices=()=>item._multiMode&&item._selectedSections.has(i)?Array.from(item._selectedSections):[i];
     zone._cancelGesture=()=>{magnet={};wheelMagnet={};clearTimeout(wheelGuideTimer);const ids=Array.from(pointers.keys());pointers.clear();for(const id of ids){try{zone.releasePointerCapture(id);}catch{}}zone.classList.remove('is-moving');hideAlignmentGuides(item);};
     const point=e=>{const r=frame.getBoundingClientRect();return {x:(e.clientX-r.left)/Math.max(1,r.width),y:(e.clientY-r.top)/Math.max(1,r.height),px:e.clientX,py:e.clientY};};
     const center=()=>{const [a,b]=Array.from(pointers.values());if(!a)return null;return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.px-b.px,a.py-b.py),angle:Math.atan2(b.py-a.py,b.px-a.px)*180/Math.PI,px:(a.px+b.px)/2,py:(a.py+b.py)/2}:{...a,span:0};};
     const update=(before,after,factor,ids,state=magnet,rotation=null)=>{
       if(!live._resultBounds?.[i])return;
       // Undo only the previous visual correction before applying new raw movement.
       for(const id of ids){if(!live._resultBounds[id])continue;const t=sectionTransform(id);t.x-=state.dx||0;t.y-=state.dy||0;}
       // Keep unsnapped rotation separate from its displayed value so the
       // user can pull away from a right-angle lock without a dead end.
       if(i===ROUTE_SECTION&&ids.length===1&&rotation!==null){
         const t=sectionTransform(i);
         if(!Number.isFinite(state.angleRaw))state.angleRaw=t.angle||0;
         state.angleRaw+=rotation;t.angle=snapMapAngle(state.angleRaw,state);
       }
       moveResultGroup(live._resultBounds,ids,before,after,factor);
       const rect=frame.getBoundingClientRect();
       magnetResultGroup(live._resultBounds,ids,live._creditBounds,rect.width,rect.height,state);
       if(before.x!==after.x||before.y!==after.y||factor!==1||rotation)markPhotoToolsUsed(ids);
       moved=true;render();updateAlignmentGuides(item,live,i);
     };
     const down=e=>{
       if(item.dataset.adjustResults!=='1'||(item.dataset.adjustMode==='map'&&i!==ROUTE_SECTION)||zone.hidden||e.button!==0||pointers.size>=2||(activeResultGesture&&activeResultGesture!==zone))return;
       e.preventDefault();cancelPress();clearTimeout(previewTimer);previewTimer=0;
       if(!pointers.size){item._chooseInitialHintSection=false;if(item._initialHintSection!==i)item._initialHintSection=undefined;item._activeHandleSection=i;magnet={};wheelMagnet={};clearTimeout(wheelGuideTimer);moved=false;hadPinch=false;gestureIndices=indices();initial=point(e);syncResultTargets(item,live);}
       else {hadPinch=true;magnet.angleRaw=sectionTransform(i).angle||0;magnet.angleLock=null;}
       activeResultGesture=zone;pointers.set(e.pointerId,point(e));zone.classList.add('is-moving');
       updateAlignmentGuides(item,live,i);
       try{zone.setPointerCapture(e.pointerId);}catch{}
     };
     zone.addEventListener('pointerdown',down);
     // Allow the second finger anywhere on the preview, not just inside a small text section.
     frame.addEventListener('pointerdown',e=>{if(activeResultGesture===zone&&pointers.size===1&&!pointers.has(e.pointerId))down(e);});
     zone.addEventListener('pointermove',e=>{
       if(!pointers.has(e.pointerId))return;e.preventDefault();
       const before=center();pointers.set(e.pointerId,point(e));const after=center();
       if(!moved&&!hadPinch&&Math.hypot(after.px-initial.px,after.py-initial.py)<4)return;
       const pinch=before.span>1&&after.span>1;
       const rotation=pinch&&i===ROUTE_SECTION?angleDelta(before.angle,after.angle):null;
       update(!moved&&!hadPinch?{...initial,span:0}:before,after,pinch?after.span/before.span:1,gestureIndices,magnet,rotation);
     });
     const finish=e=>{
       if(!pointers.delete(e.pointerId)||pointers.size)return;
       magnet={};zone.classList.remove('is-moving');if(activeResultGesture===zone)activeResultGesture=null;hideAlignmentGuides(item);
       if(e.type==='pointerup'&&!moved&&!hadPinch&&item._multiMode){if(item._selectedSections.has(i))item._selectedSections.delete(i);else item._selectedSections.add(i);item._syncResultControls();}
       if(moved||previewDirty)render(true);
     };
     for(const event of ['pointerup','pointercancel','lostpointercapture'])zone.addEventListener(event,finish);
     zone.addEventListener('wheel',e=>{
       if(item.dataset.adjustResults!=='1'||zone.hidden||(item.dataset.adjustMode==='map'&&i!==ROUTE_SECTION))return;
       e.preventDefault();const p=point(e),rotate=i===ROUTE_SECTION&&e.shiftKey;
       const ids=indices();
       if(rotate&&ids.length===1){const b=live._resultBounds[i],t=sectionTransform(i),c={x:b.x+t.x-(wheelMagnet.dx||0)+b.w*t.z/2,y:b.y+t.y-(wheelMagnet.dy||0)+b.h*t.z/2};update(c,c,1,ids,wheelMagnet,-e.deltaY*.12);}
       else {wheelMagnet={};update(p,p,Math.exp(-e.deltaY*.002),ids,{});}
       clearTimeout(wheelGuideTimer);wheelGuideTimer=setTimeout(()=>{wheelMagnet={};hideAlignmentGuides(item);},650);
     },{passive:false});
     zone.addEventListener('contextmenu',e=>e.preventDefault());
     // Move handle: use the same group movement, magnetic guides and constraints
     // as dragging the element itself. Capture on the handle while it follows the element.
     const moveHandle=document.createElement('button');moveHandle.type='button';moveHandle.className='finisher-element-handle finisher-element-move';moveHandle.dataset.resultMoveHandle=String(i);moveHandle.hidden=true;
     moveHandle.setAttribute('aria-label','Move section. Drag or use arrow keys.');moveHandle.title='Drag to move';
     moveHandle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>';
     frame.append(moveHandle);(item._moveHandles??=[])[i]=moveHandle;
     let movePointer=null,moveLast=null,moveInitial=null,moveChanged=false,moveMagnet={},moveIndices=[i];
     moveHandle._cancelGesture=()=>{
       const id=movePointer;movePointer=null;moveMagnet={};moveChanged=false;
       if(activeResultGesture===moveHandle)activeResultGesture=null;
       if(id!==null){try{moveHandle.releasePointerCapture(id);}catch{}}
       zone.classList.remove('is-moving');hideAlignmentGuides(item);
     };
     moveHandle.addEventListener('pointerdown',e=>{
       e.stopPropagation();if(moveHandle.hidden||movePointer!==null||activeResultGesture||e.button!==0||!live._resultBounds?.[i])return;
       e.preventDefault();cancelPress();clearTimeout(previewTimer);previewTimer=0;
       movePointer=e.pointerId;moveInitial=moveLast=point(e);moveChanged=false;moveMagnet={};moveIndices=indices();activeResultGesture=moveHandle;
       zone.classList.add('is-moving');updateAlignmentGuides(item,live,i);try{moveHandle.setPointerCapture(movePointer);}catch{}
     });
     moveHandle.addEventListener('pointermove',e=>{
       if(e.pointerId!==movePointer)return;e.preventDefault();e.stopPropagation();const next=point(e);
       if(!moveChanged&&Math.hypot(next.px-moveInitial.px,next.py-moveInitial.py)<3)return;
       moveChanged=true;update(moveLast,next,1,moveIndices,moveMagnet);moveLast=next;
     });
     const finishMove=e=>{if(e.pointerId!==movePointer)return;e.stopPropagation();const changed=moveChanged;moveHandle._cancelGesture();if(changed||previewDirty)render(true);};
     for(const event of ['pointerup','pointercancel','lostpointercapture'])moveHandle.addEventListener(event,finishMove);
     moveHandle.addEventListener('contextmenu',e=>e.preventDefault());
     moveHandle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
     moveHandle.addEventListener('keydown',e=>{
       const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
       if(!d||moveHandle.hidden||activeResultGesture)return;e.preventDefault();const r=frame.getBoundingClientRect(),step=e.shiftKey?10:2;
       const ids=indices();
       moveResultGroup(live._resultBounds,ids,{x:0,y:0},{x:d[0]*step/Math.max(1,r.width),y:d[1]*step/Math.max(1,r.height)},1);
       markPhotoToolsUsed(ids);render(true);hideAlignmentGuides(item);
     });
     if(i===ROUTE_SECTION){
       // A separate preview-only handle lets a single finger rotate the map.
       // Follow the map bounds, rather than the top of the photo.
       const handle=document.createElement('button');handle.type='button';handle.className='finisher-element-handle finisher-map-rotate';handle.dataset.mapRotateHandle='';handle.hidden=true;
       handle.setAttribute('aria-label','Rotate race map. Drag around its center, or use arrow keys.');handle.title='Drag to rotate';
       handle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
       frame.append(handle);item._mapRotateHandle=handle;
       let pointer=null,lastAngle=0,startPoint=null,pivot=null,rotating=false,handleMagnet={};
       const pointerAngle=e=>Math.atan2(e.clientY-pivot.y,e.clientX-pivot.x)*180/Math.PI;
       const rotateBy=delta=>{
         const b=live._resultBounds?.[i];if(!b)return;
         const t=sectionTransform(i),c={x:b.x+t.x-(handleMagnet.dx||0)+b.w*t.z/2,y:b.y+t.y-(handleMagnet.dy||0)+b.h*t.z/2};
         update(c,c,1,[i],handleMagnet,delta);
       };
       handle._cancelGesture=()=>{
         const id=pointer;pointer=null;handleMagnet={};rotating=false;
         if(activeResultGesture===handle)activeResultGesture=null;
         if(id!==null){try{handle.releasePointerCapture(id);}catch{}}
         hideAlignmentGuides(item);
       };
       handle.addEventListener('pointerdown',e=>{
         e.stopPropagation();if(handle.hidden||pointer!==null||activeResultGesture||e.button!==0||!live._resultBounds?.[i])return;
         e.preventDefault();cancelPress();clearTimeout(previewTimer);previewTimer=0;
         pointer=e.pointerId;startPoint=point(e);rotating=false;handleMagnet={};activeResultGesture=handle;
         const b=live._resultBounds[i],t=sectionTransform(i),r=frame.getBoundingClientRect();
         pivot={x:r.left+(b.x+t.x+b.w*t.z/2)*r.width,y:r.top+(b.y+t.y+b.h*t.z/2)*r.height};lastAngle=pointerAngle(e);
         updateAlignmentGuides(item,live,i);try{handle.setPointerCapture(pointer);}catch{}
       });
       handle.addEventListener('pointermove',e=>{
         if(e.pointerId!==pointer)return;e.preventDefault();e.stopPropagation();
         if(!rotating&&Math.hypot(e.clientX-startPoint.px,e.clientY-startPoint.py)<3)return;
         rotating=true;const a=pointerAngle(e),delta=angleDelta(lastAngle,a);lastAngle=a;
         rotateBy(delta);
       });
       const finishHandle=e=>{
         if(e.pointerId!==pointer)return;e.stopPropagation();
         const changed=rotating;handle._cancelGesture();if(changed||previewDirty)render(true);
       };
       for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,finishHandle);
       handle.addEventListener('contextmenu',e=>e.preventDefault());
       handle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(e.detail===0&&!handle.hidden&&!activeResultGesture){handleMagnet={};rotateBy(90);handleMagnet={};hideAlignmentGuides(item);render(true);}});
       handle.addEventListener('keydown',e=>{
         if(handle.hidden||activeResultGesture||!['ArrowLeft','ArrowRight'].includes(e.key))return;
         e.preventDefault();handleMagnet={};
         // Use a 15-degree keyboard step so cardinal snap does not swallow it.
         rotateBy(e.key==='ArrowLeft'?-15:15);handleMagnet={};render(true);
       });
       handle.addEventListener('blur',()=>{if(pointer===null)hideAlignmentGuides(item);});
     }
   }
 }

 const EXPORT_DELAY=450;
 function clearPreview(){
   closeCropEditor();
   clearTimeout(previewTimer);previewTimer=0;previewRevision++;
   clearTimeout(pressTimer);pressTimer=0;
   gallery.replaceChildren();preview.hidden=true;canvas.hidden=true;resultTransforms={};automaticRoutePlacements.clear();activeResultGesture=null;
   photoCache=null;renderKey=null;previewDirty=false;syncRouteControls();
   for(const url of previewUrls)URL.revokeObjectURL(url);
   previewUrls=[];
 }
 function currentPng(){
   const url=canvas.toDataURL('image/png');
   if(!url.startsWith('data:image/png;base64,'))throw Error('PNG encoding failed');
   return url;
 }
 function canvasPngBlob(){
   return new Promise((resolve,reject)=>{
     try{canvas.toBlob(blob=>blob&&blob.size&&blob.type==='image/png'?resolve(blob):reject(Error('PNG encoding failed')),'image/png');}
     catch(error){reject(error);}
   });
 }
 async function decodePhoto(file){
   let url;
   try {url=URL.createObjectURL(file);return await loadSelectedImage(url);}
   catch {return await loadSelectedImage(await readSelectedFile(file));}
   finally {if(url)URL.revokeObjectURL(url);}
 }
 function cachedPhoto(file){
   if(photoCache?.file===file)return photoCache.promise;
   const entry={file,image:null,promise:null};photoCache=entry;
   entry.promise=decodePhoto(file).then(image=>{entry.image=image;return image;},error=>{if(photoCache===entry)photoCache=null;throw error;});
   return entry.promise;
 }
 function cachedWatermark(url){
   if(!url)return Promise.resolve(null);
   if(watermarkImageCache.has(url))return watermarkImageCache.get(url).promise;
   const entry={url,image:null,promise:null};watermarkImageCache.set(url,entry);
   entry.promise=loadOptionalWatermark(url).then(image=>{entry.image=image;return image;});
   return entry.promise;
 }
 function selectCachedWatermark(picture=photoCache?.image,crop=cropPositions[0]){
   const mode=fields.watermarkVersion.value;
   const paired=hasWatermarkColorPair();
   const desired=paired?(mode==='auto'?chooseWatermarkVersion(picture,crop):mode):null;
   const selected=(paired&&availableWatermarkVersions.find(entry=>entry.version===desired))||availableWatermarkVersions[0];
   markCache=selected?watermarkImageCache.get(selected.url)||null:null;
   selectedWatermarkVersion=selected?.version||null;
   return markCache?.image||null;
 }
 async function getPhotoWatermark(landscape,revision){
   const candidates=['dark','white','default'].map(version=>({version,url:watermarkUrl(landscape,version)})).filter(entry=>entry.url);
   const loaded=await Promise.all(candidates.map(async entry=>({...entry,image:await cachedWatermark(entry.url)})));
   const explicit=loaded.filter(entry=>entry.version!=='default'&&entry.image);
   const usable=explicit.length?explicit:loaded.filter(entry=>entry.version==='default'&&entry.image);
   if(revision!==previewRevision)return null;
   availableWatermarkVersions=usable;
   watermarkAvailable=usable.length>0;
   const configuredPair=candidates.some(entry=>entry.version==='dark')&&candidates.some(entry=>entry.version==='white');
   const missing=loaded.filter(entry=>entry.version!=='default'&&!entry.image).map(entry=>entry.version==='dark'?'Dark':'White');
   watermarkLoadNotice=configuredPair&&missing.length?'Could not load '+missing.join(' and ')+' race watermark. Check the filename and upload in the Watermarks folder.':'';
   const mark=selectCachedWatermark();
   syncWatermarkOption();
   return mark;
 }
 // Largest exact-ratio crop within the original image, without stretching.
 // Square images use portrait, consistent with the existing orientation rule.
 function cropGeometry(w,h){
   const landscape=w>h, rw=landscape?3:2,rh=landscape?2:3;
   const units=Math.min(w/rw,h/rh), integerUnits=Math.max(1,Math.floor(units));
   const sourceWidth=units*rw,sourceHeight=units*rh;
   return {landscape,rw,rh,outputWidth:integerUnits*rw,outputHeight:integerUnits*rh,
     sourceWidth,sourceHeight,overflowX:Math.max(0,w-sourceWidth),overflowY:Math.max(0,h-sourceHeight)};
 }
 function clampCrop(v){return Math.max(0,Math.min(1,Number.isFinite(v)?v:.5));}
 function clampZoom(v){return Math.max(1,Math.min(4,Number.isFinite(v)?v:1));}
 function cropSource(w,h,position){
   const g=cropGeometry(w,h),p=position||{x:.5,y:.5,zoom:1};
   const zoom=clampZoom(p.zoom),width=g.sourceWidth/zoom,height=g.sourceHeight/zoom;
   return {x:(w-width)*clampCrop(p.x),y:(h-height)*clampCrop(p.y),width,height};
 }
 // Keep the image point under the fingers while zooming or panning.
 function cropGesture(w,h,pos,zoom,from,to){
   const src=cropSource(w,h,pos),g=cropGeometry(w,h),z=clampZoom(zoom);
   const width=g.sourceWidth/z,height=g.sourceHeight/z;
   const x=src.x+from.x*src.width-to.x*width,y=src.y+from.y*src.height-to.y*height;
   return {zoom:z,x:w-width>1e-7?clampCrop(x/(w-width)):.5,y:h-height>1e-7?clampCrop(y/(h-height)):.5};
 }
 function closeCropEditor(){
   if(!activeCrop)return;
   const old=activeCrop;activeCrop=null;
   if(old.previewCanvas){old.previewCanvas.width=1;old.previewCanvas.height=1;}
   old.panel.remove();old.image.parentElement.hidden=false;old.adjust.hidden=false;
   for(const control of old.saveControls||[])control.hidden=false;
   syncCompactUi();
 }
 async function openCropEditor(index,item,image,adjust){
   closeCropEditor();
   if(!selectedPhotos[index]||!item.isConnected||item.dataset.adjustResults==='1')return;
   cancelPress();clearTimeout(previewTimer);previewTimer=0;previewRevision++;setPreviewDirty(true);
   const revision=previewRevision,file=selectedPhotos[index];
   const panel=document.createElement('div');panel.className='finisher-crop-editor';
   image.parentElement.hidden=true;adjust.hidden=true;
   const saveControls=Array.from(item.querySelectorAll('.finisher-photo-download, button')).filter(el=>el!==adjust);
   for(const control of saveControls)control.hidden=true;
   item.insertBefore(panel,adjust);
   const session={panel,image,adjust,saveControls,previewCanvas:null};activeCrop=session;
   syncCompactUi();
   const current=()=>activeCrop===session&&selectedPhotos[index]===file&&item.isConnected;
   try{
     const picture=await cachedPhoto(file);if(!current())return;
     const g=cropGeometry(picture.naturalWidth,picture.naturalHeight);
     // Load the same orientation and version as the main preview.
     await getPhotoWatermark(g.landscape,revision);
     if(!current())return;
     const pc=document.createElement('canvas');session.previewCanvas=pc;
     const units=Math.max(1,Math.min(300,Math.floor(g.outputWidth/g.rw)));
     pc.width=units*g.rw;pc.height=units*g.rh;
     pc.tabIndex=0;
     pc.setAttribute('aria-label','Photo crop preview. Drag or use arrow keys to reposition. Pinch, scroll, or use plus and minus to zoom.');
     const pos={x:.5,y:.5,zoom:1,...cropPositions[index]};
     let paintFrame=0;
     const redraw=()=>{if(paintFrame)return;paintFrame=requestAnimationFrame(()=>{paintFrame=0;if(current())drawPhoto(picture,selectCachedWatermark(),pos,pc);});};
     session.redraw=redraw;
     syncCompactUi();
     const controls=document.createElement('div');controls.className='finisher-crop-controls';
     const reset=document.createElement('button');reset.type='button';reset.setAttribute('data-reset-crop','');reset.textContent='Reset Position';
     const apply=document.createElement('button');apply.type='button';apply.setAttribute('data-apply-crop','');apply.textContent='Apply Position';
     apply.onclick=()=>{if(!current())return;cropPositions[index]={...pos};cropFocusIndex=index;closeCropEditor();render(true);};
     const stage=document.createElement('div');stage.className='finisher-crop-stage';
     const coach=document.createElement('div');coach.className='finisher-crop-coach';
     const cropHintState=photoHintState();
     coach.hidden=cropHintState.cropPinch;
     coach.innerHTML='<div class="finisher-crop-gesture" aria-hidden="true"><span class="finisher-pinch-arrow"></span><span class="finisher-pinch-finger"></span><span class="finisher-pinch-finger"></span><span class="finisher-pinch-arrow"></span></div><strong>Pinch to zoom</strong>';
     stage.append(pc,coach);
     const centerPoint={x:.5,y:.5};
     function dismissCropCoach(){
       cropHintState.cropPinch=true;
       coach.hidden=true;
     }
     function adjustCrop(zoom,from,to){
       const next=cropGesture(picture.naturalWidth,picture.naturalHeight,pos,zoom,from,to);
       if(Math.abs(next.zoom-pos.zoom)>1e-6)dismissCropCoach();
       Object.assign(pos,next);
       redraw();
     }
     const directions={ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1],ArrowRight:[1,0]};
     pc.addEventListener('keydown',e=>{
       const d=directions[e.key];
       if(d){
         e.preventDefault();
         const {width,height}=pc.getBoundingClientRect();
         if(width&&height)adjustCrop(pos.zoom,centerPoint,{x:.5+d[0]*18/width,y:.5+d[1]*18/height});
       }else if(['+','=','-','_'].includes(e.key)){
         e.preventDefault();
         const step=['+','='].includes(e.key)? .2 : -.2;
         adjustCrop(pos.zoom+step,centerPoint,centerPoint);
       }
     });
     reset.onclick=()=>{Object.assign(pos,{x:.5,y:.5,zoom:1});redraw();};
     controls.append(reset,apply);panel.append(controls,stage);
     const pointers=new Map();
     let pinchStartSpan=0;
     const gesture=()=>{
       const pts=Array.from(pointers.values()).slice(0,2);
       if(!pts.length)return null;
       const a=pts[0],b=pts[1];
       return {x:b?(a.x+b.x)/2:a.x,y:b?(a.y+b.y)/2:a.y,span:b?Math.hypot(a.x-b.x,a.y-b.y):0};
     };
     const local=(p,rect)=>({x:(p.x-rect.left)/rect.width,y:(p.y-rect.top)/rect.height});
     pc.addEventListener('pointerdown',e=>{
       if(e.button!==0||pointers.size>=2)return;
       e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
       if(pointers.size===2)pinchStartSpan=gesture().span;
       try{pc.setPointerCapture(e.pointerId);}catch{}
     });
     pc.addEventListener('pointermove',e=>{
       if(!pointers.has(e.pointerId))return;
       e.preventDefault();const before=gesture();
       pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});const after=gesture();
       const rect=pc.getBoundingClientRect();if(!rect.width||!rect.height)return;
       const pinch=before.span>1&&after.span>1;
       if(!cropHintState.cropPinch&&pinch&&Math.abs(after.span-pinchStartSpan)>=5)dismissCropCoach();
       const z=pinch?pos.zoom*after.span/before.span:pos.zoom;
       adjustCrop(z,local(before,rect),local(after,rect));
     });
     for(const event of ['pointerup','pointercancel','lostpointercapture'])pc.addEventListener(event,e=>pointers.delete(e.pointerId));
     // Mouse/trackpad users can zoom directly over the preview without buttons.
     pc.addEventListener('wheel',e=>{
       e.preventDefault();const rect=pc.getBoundingClientRect();if(!rect.width||!rect.height)return;
       const anchor=local({x:e.clientX,y:e.clientY},rect);
       if(e.deltaY)adjustCrop(pos.zoom*Math.exp(-e.deltaY*.002),anchor,anchor);
     },{passive:false});
     pc.addEventListener('contextmenu',e=>e.preventDefault());
     redraw();
   }catch{if(current()){closeCropEditor();render(true);status.textContent='Could not open the position editor. Try again.';}}
 }
 function photoFilename(index,total){return total===1?'PixHero-Finisher.png':'PixHero-Finisher-'+(index+1)+'.png';}
 function previewItem(index,total){
   let item=gallery.querySelector('[data-photo-index="'+index+'"]');
   if(item)return item;
   gallery.replaceChildren();
   item=document.createElement('section');item.className='finisher-photo-item';item.dataset.photoIndex=String(index);item.dataset.adjustResults='0';item.dataset.adjustMode='';item._multiMode=false;item._selectedSections=new Set();
   const frame=document.createElement('div');frame.className='finisher-preview-frame';
   const image=document.createElement('img');image.setAttribute('data-photo-image','');
   image.alt='Personalized finisher photo';image.draggable=false;image.hidden=true;
   const live=document.createElement('canvas');live.className='finisher-live-preview';live.setAttribute('aria-label','Live photo preview');live.hidden=true;
   const guideV=Array.from({length:3},()=>{const el=document.createElement('div');el.className='finisher-guide-line v';return el;});
   const guideH=Array.from({length:3},()=>{const el=document.createElement('div');el.className='finisher-guide-line h';return el;});
   const spacing=document.createElementNS('http://www.w3.org/2000/svg','svg');spacing.setAttribute('class','finisher-spacing-guides');spacing.setAttribute('aria-hidden','true');spacing.setAttribute('focusable','false');
   const angleHint=document.createElement('div');angleHint.className='finisher-angle-hint';angleHint.hidden=true;angleHint.setAttribute('aria-hidden','true');
   const watermarkToggle=document.createElement('button');watermarkToggle.type='button';watermarkToggle.className='finisher-watermark-toggle';watermarkToggle.hidden=true;
   watermarkToggle.innerHTML='<span class="finisher-hint-ring" aria-hidden="true"></span><span class="finisher-hint-content">Click Here to Change Logo</span>'; 
   watermarkToggle.addEventListener('click',e=>{e.stopPropagation();if(!canToggleWatermark())return;fields.watermarkVersion.value=selectedWatermarkVersion==='dark'?'white':'dark';render(true);});
   item._watermarkToggle=watermarkToggle;
   frame.append(image,live,...guideV,...guideH,spacing,angleHint);item._guides={v:guideV,h:guideH};item._spacingGuides=spacing;item._angleHint=angleHint;
   setupResultGestures(frame,live,item);
   const hints=document.createElement('div');hints.className='finisher-photo-hints';
   hints.setAttribute('aria-hidden','true');frame.append(hints);
   if(typeof ResizeObserver!=='undefined'){const ro=new ResizeObserver(()=>{if(!item.isConnected){ro.disconnect();return;}syncResultTargets(item,live);});ro.observe(frame);}
   const controls=document.createElement('div');controls.className='finisher-result-controls';
   const adjustResults=document.createElement('button');adjustResults.type='button';adjustResults.className='finisher-results-adjust';adjustResults.textContent='Adjust Elements Position';
   const customizeMap=document.createElement('button');customizeMap.type='button';customizeMap.className='finisher-map-open';customizeMap.textContent='Customize Map';
   const resetResults=document.createElement('button');resetResults.type='button';resetResults.className='finisher-results-reset';resetResults.textContent='Reset Elements';
   const multi=document.createElement('button');multi.type='button';multi.className='finisher-results-multi';multi.textContent='Select Multiple Elements';multi.setAttribute('aria-pressed','false');
   const saveHint=document.createElement('p');saveHint.className='finisher-save-hint';saveHint.textContent='Press and hold the photo to save it';
   multi.onclick=()=>{item._multiMode=!item._multiMode;item._selectedSections.clear();hideAlignmentGuides(item);item._syncResultControls();};
   item._syncResultControls=()=>{
     const compact=isCompactLayout(),adjusting=item.dataset.adjustResults==='1',mapOnly=adjusting&&item.dataset.adjustMode==='map';
     const cropping=activeCrop?.image===image,hasRoute=!!routeFile();
     controls.hidden=cropping||(!compact&&!hasRoute&&!adjusting);
     controls.classList.toggle('is-adjusting',adjusting);controls.classList.toggle('is-map-adjusting',mapOnly);
     customizeMap.hidden=adjusting||cropping||!hasRoute;
     adjust.hidden=adjusting||cropping;
     saveHint.hidden=!iosDevice||cropping||adjusting;
     hints.hidden=cropping;
     adjustResults.hidden=!compact&&!adjusting;
     for(const el of item.querySelectorAll('.finisher-photo-download'))el.hidden=iosDevice||adjusting||cropping;
     if(adjusting){image.hidden=true;live.hidden=false;}
     resetResults.hidden=!adjusting;resetResults.textContent=mapOnly?'Reset Map':'Reset Elements';
     if(!adjusting||mapOnly){item._multiMode=false;item._selectedSections.clear();}
     multi.hidden=!adjusting||mapOnly;multi.setAttribute('aria-pressed',String(item._multiMode));multi.textContent=item._multiMode?'Multi-select: '+item._selectedSections.size+' selected':'Select Multiple Elements';
     frame.classList.toggle('is-adjusting',adjusting);
     adjustResults.classList.toggle('is-active',adjusting);
     adjustResults.textContent=adjusting?'Apply Adjustments':'Adjust Elements Position';
     syncResultTargets(item,live);
   };
   function setAdjustmentMode(mode){
     const hintState=photoHintState();
     if(mode)hintState.opened.add(mode);
     item._initialHintSection=undefined;
     item._chooseInitialHintSection=mode==='elements'&&!hintState.used.has('elements');
     item.querySelectorAll('[data-result-section],[data-map-rotate-handle],[data-result-move-handle]').forEach(el=>el._cancelGesture?.());activeResultGesture=null;hideAlignmentGuides(item);
     item.dataset.adjustMode=mode;item.dataset.adjustResults=mode?'1':'0';item._activeHandleSection=mode==='map'?ROUTE_SECTION:undefined;
     item._multiMode=false;item._selectedSections.clear();
     syncCompactUi();render(true);showPhotoHints();
   }
   item._exitMapMode=()=>{if(item.dataset.adjustMode==='map')setAdjustmentMode('');};
   customizeMap.onclick=()=>{
     if(!routeFile()||activeCrop||resultsEditing())return;
     fields.includeRoute.checked=true;
     if(routeError)cancelRouteLoad();
     setAdjustmentMode('map');
   };
   adjustResults.onclick=()=>{if(activeCrop)return;if(item.dataset.adjustResults==='1')setAdjustmentMode('');else if(isCompactLayout())setAdjustmentMode('elements');};
   resetResults.onclick=()=>{item._selectedSections.clear();if(item.dataset.adjustMode==='map'){resetMap();}else{const key=fields.resultsLayout.value;resultTransforms[key]=Array.from({length:layoutSectionCount(key)},(_,i)=>i===ROUTE_SECTION?sectionTransform(i):({x:0,y:0,z:1,angle:0}));}hideAlignmentGuides(item);syncCompactUi();render(true);};
   controls.append(resetResults,adjustResults,multi,customizeMap);item.append(controls);
   const adjust=document.createElement('button');adjust.type='button';adjust.className='finisher-crop-open';
   adjust.textContent='Adjust Photo Position';adjust.onclick=()=>{void openCropEditor(index,item,image,adjust);};frame.append(watermarkToggle);item.append(adjust);if(iosDevice)item.append(saveHint);item.append(frame);
   if(!iosDevice){
     const link=document.createElement('a');
     link.className='finisher-photo-download';
     link.download=photoFilename(index,total);
     link.textContent='DOWNLOAD';
     link.addEventListener('click',event=>{
       if(activeCrop||resultsEditing()) {event.preventDefault();return;}
       if(androidDevice&&(previewDirty||!link.hasAttribute('href'))){
         // Export the current adjustments synchronously within the download tap.
         // Never download the previous revision while the background export runs.
         const source=photoCache?.image;
         if(!source||!validEmail()||!fields.runner.value.trim()||!validFunRunCategory()||!validFunRunTime()) {event.preventDefault();return;}
         const output=document.createElement('canvas');
         try{
           const g=cropGeometry(source.naturalWidth,source.naturalHeight);
           const enhancedSize=pixHeroExportSize(g);output.width=enhancedSize.outputWidth;output.height=enhancedSize.outputHeight;
           const mark=selectCachedWatermark();
           const placement=item.querySelector('.finisher-live-preview')._routePlacement;
           drawPhoto(source,mark,cropPositions[index],output,placement,false,true);
           const png=output.toDataURL('image/png');
           if(!png.startsWith('data:image/png;base64,'))throw Error('PNG encoding failed');
           link.href=png;
         }catch(error){event.preventDefault();status.textContent='Could not prepare your photo. Please try again.';return;}
         finally{output.width=1;output.height=1;}
       }else if(previewDirty||!link.hasAttribute('href')){event.preventDefault();return;}
       void collectAfterSave();
     });
     item.append(link);
   }
   gallery.append(item);preview.hidden=false;item._syncResultControls();return item;
 }
 function setPreviewDirty(dirty){
   previewDirty=dirty;
   for(const link of gallery.querySelectorAll('.finisher-photo-download'))link.setAttribute('aria-disabled',String(dirty&&!androidDevice));
 }
 function paintLive(image,mark,index=0,lockRoute=false){
   const g=cropGeometry(image.naturalWidth,image.naturalHeight),item=previewItem(index,selectedPhotos.length);
   const live=item.querySelector('.finisher-live-preview');
   const units=Math.max(1,Math.min(400,Math.floor(g.outputWidth/g.rw)));
   if(live.width!==units*g.rw||live.height!==units*g.rh){live.width=units*g.rw;live.height=units*g.rh;}
   drawPhoto(image,mark,cropPositions[index],live,null,lockRoute);syncRouteControls();item._syncResultControls?.();
   live.hidden=false;setPreviewDirty(true);
   return item;
 }
 async function commitPhoto(item,src,blob,stillCurrent){
   const image=item.querySelector('[data-photo-image]');
   const live=item.querySelector('.finisher-live-preview');
   let imageSrc=src;
   try{if((androidDevice||iosDevice)&&blob)imageSrc=await readSelectedFile(blob);}
   catch(error){if(blob)URL.revokeObjectURL(src);throw error;}
   if(!stillCurrent()){if(blob)URL.revokeObjectURL(src);return;}
   const oldUrls=previewUrls;previewUrls=blob?[src]:[];
   // Keep the live canvas visible until the finished PNG is decoded.
   image.src=imageSrc;image.hidden=item.dataset.adjustResults==='1';
   try{if(typeof image.decode==='function')await image.decode();else if(!image.complete)await new Promise((resolve,reject)=>{image.addEventListener('load',resolve,{once:true});image.addEventListener('error',reject,{once:true});});}
   finally{for(const url of oldUrls)URL.revokeObjectURL(url);}
   if(!stillCurrent())return;
   if(!image.naturalWidth)throw Error('PNG preview failed');
   const link=item.querySelector('.finisher-photo-download');if(link)link.href=src;
   const editing=item.dataset.adjustResults==='1';image.hidden=editing;live.hidden=!editing;setPreviewDirty(editing);
   positionWatermarkToggle(item,live);
   queuePhotoHints();
 }
 function appendPhotoError(){
   if(gallery.querySelector('[data-photo-index]'))return;
   const item=document.createElement('section');item.className='finisher-photo-item';
   const message=document.createElement('p');message.className='photo-error';message.textContent='Could not prepare this full-resolution photo. Try a smaller JPEG or PNG.';
   item.append(message);gallery.replaceChildren(item);preview.hidden=false;
 }
 function render(force=false){
   syncRaceRoute();
   if(!selectedPhotos.length||photoEditor.hidden)return;
   const valid=validEmail()&&!!fields.runner.value.trim()&&validFunRunCategory()&&validFunRunTime();
   const key=JSON.stringify([valid,fields.runner.value,fields.dogName.value,fields.dogName.disabled,fields.countryCode.value,fields.aiaGender.value,fields.includeWatermark.checked,fields.watermarkVersion.value,fields.resultsLayout.value,fields.compactTextColor?.value,fields.compactGradientDirection?.value,fields.compactGradientOpacity?.value,routeKey,routeLoading,routeError,fields.includeRoute.checked,fields.routeColor.value,fields.routeThickness.value,fields.routeOpacity.value,cropPositions,resultTransforms,isFunRun?fields.funRunTime.value:'',...Object.values(fieldMap).map(name=>fields[name].value)]);
   if(force!==true&&key===renderKey)return;
   renderKey=key;previewRevision++;clearTimeout(previewTimer);previewTimer=0;cancelPress();
   selectCachedWatermark();
   if(activeCrop){activeCrop.redraw?.();return;}
   // Never tear down the image or reload the original when editing values.
   setPreviewDirty(true);
   if(photoCache?.image&&(isFunRun||!fields.includeRoute.checked||!routeGeometry||lockedRoutePlacement()||sectionTransform(ROUTE_SECTION).baseBounds)){
     const image=photoCache.image;
     paintLive(image,markCache?.image||null);
   }
   if(!valid){status.textContent=!validFunRunCategory()?'Select your race category to personalize the photo.':!validFunRunTime()?'Enter a valid finish time or leave the field blank.':'Enter your full name and valid email address to personalize the photo.';return;}
   status.textContent=photoCache?.image?'':'Preparing your photo…';
   if(!routeLoading&&!activeResultGesture&&!resultsEditing())previewTimer=setTimeout(renderPhotos,EXPORT_DELAY);
 }
 async function renderPhotos(){
   previewTimer=0;
   if(renderRunning||routeLoading||activeCrop||activeResultGesture||resultsEditing()||!selectedPhotos.length||photoEditor.hidden||!validEmail()||!fields.runner.value.trim()||!validFunRunCategory()||!validFunRunTime())return;
   renderRunning=true;
   const revision=previewRevision,file=selectedPhotos[0];
   const stillCurrent=()=>revision===previewRevision&&selectedPhotos[0]===file&&!activeCrop&&!activeResultGesture&&!resultsEditing();
   try{
     const image=await cachedPhoto(file);if(!stillCurrent())return;
     const automaticMap=!isFunRun&&fields.includeRoute.checked&&routeGeometry&&!lockedRoutePlacement()&&!sectionTransform(ROUTE_SECTION).baseBounds;
     if(automaticMap&&!photoFaces.has(image))status.textContent='Positioning race map…';
     const [mark]=await Promise.all([
       getPhotoWatermark(image.naturalWidth>image.naturalHeight,revision),
       automaticMap?findPhotoFaces(image):null
     ]);if(!stillCurrent())return;
     if(mark){watermarkAvailable=true;syncWatermarkOption();}
     const item=paintLive(image,mark,0,true);
     const placement=item.querySelector('.finisher-live-preview')._routePlacement;
     const geometry=cropGeometry(image.naturalWidth,image.naturalHeight);
     const enhancedSize=pixHeroExportSize(geometry);canvas.width=enhancedSize.outputWidth;canvas.height=enhancedSize.outputHeight;
     drawPhoto(image,mark,cropPositions[0],canvas,placement,false,true);
     let src,blob=null;
     // Preserve the full-resolution data PNG for native iOS long-press saving.
     blob=await canvasPngBlob();if(!stillCurrent())return;src=URL.createObjectURL(blob);
     if(!stillCurrent()){if(blob)URL.revokeObjectURL(src);return;}
     // Both the original-resolution data URL and blob are encoded already.
     // Release the large canvas before the browser decodes the preview.
     canvas.width=1;canvas.height=1;
     await commitPhoto(item,src,blob,stillCurrent);
     if(stillCurrent()){
       status.textContent=[selectionNote,watermarkLoadNotice].filter(Boolean).join(' ');
       if(cropFocusIndex!==null){cropFocusIndex=null;item.scrollIntoView({block:'nearest'});}
     }
   }catch{if(stillCurrent()){appendPhotoError();status.textContent='Could not prepare your photo.';renderKey=null;}}
   finally{
     canvas.width=1;canvas.height=1;renderRunning=false;
     if(!stillCurrent()&&!activeCrop&&!activeResultGesture&&!resultsEditing()&&selectedPhotos.length&&!photoEditor.hidden&&validEmail()&&fields.runner.value.trim()&&validFunRunCategory()&&validFunRunTime()){
       clearTimeout(previewTimer);previewTimer=setTimeout(renderPhotos,EXPORT_DELAY);
     }
   }
 }
 const watermarkOption = form.querySelector('[data-watermark-option]');
 function canToggleWatermark(){
   return watermarkAvailable&&fields.includeWatermark.checked&&hasWatermarkColorPair();
 }
 function syncWatermarkOption(){
   watermarkOption.hidden=!watermarkAvailable;
   gallery.querySelectorAll('.finisher-photo-item').forEach(item=>positionWatermarkToggle(item,item.querySelector('.finisher-live-preview')));
 }
 function positionWatermarkToggle(item){
   const button=item._watermarkToggle;
   if(!button)return;
   button.hidden=!canToggleWatermark()||!selectedWatermarkVersion||!!activeCrop;
   if(button.hidden)return;
   const frame=button.parentElement,w=frame.clientWidth,h=frame.clientHeight;
   if(!w||!h)return;
   const orientation=w>h?'landscape':'portrait',position=watermarkPositions[orientation],edge=watermarkToggleEdges[orientation];
   button.dataset.version=selectedWatermarkVersion;
   const mark=availableWatermarkVersions.find(e=>e.version===selectedWatermarkVersion)?.image;
   const logo=renderedWatermarkLogo(mark,w,h,position)||{x:position==='upper-left'?w*.04:w*.76,y:h*.04,w:w*.20,h:h*.09};
   const bw=button.offsetWidth,bh=button.offsetHeight,gap=5;
   let x=logo.x+(logo.w-bw)/2,y=logo.y+(logo.h-bh)/2;
   if(edge==='left')x=logo.x-bw-gap;
   if(edge==='right')x=logo.x+logo.w+gap;
   if(edge==='top')y=logo.y-bh-gap;
   if(edge==='bottom')y=logo.y+logo.h+gap;
   button.style.left=Math.max(4,Math.min(w-bw-4,x))+'px';
   button.style.top=Math.max(4,Math.min(h-bh-4,y))+'px';
 }

 const status = form.querySelector('[data-save-status]');
 const COLLECTION_URL = 'https://pixhero-finishers-api.cncreativesph101.workers.dev/collect';
 let submitting=false, editorSession=0;
 const ua=navigator.userAgent||'';
 const iosDevice=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const androidDevice=/Android/i.test(ua);
 // iOS saves using long press only.
 function resultsEditing(){return !!gallery.querySelector('[data-adjust-results="1"]');}
 function syncCompactUi(){
   const compact=isCompactLayout();
   compactOptionsWrap.hidden=!compact;syncRouteControls();
   if(compactGradientValue)compactGradientValue.textContent=(fields.compactGradientOpacity?.value||'0')+'%';
   gallery.querySelectorAll('.finisher-photo-item').forEach(item=>item._syncResultControls?.());
 }
 syncCompactUi();
 function loadSelectedImage(url){
   return new Promise((resolve,reject)=>{
     const img=new Image();
     const timer=setTimeout(()=>finish(false),15000);
     function finish(ok){clearTimeout(timer);img.onload=img.onerror=null;ok?resolve(img):reject(Error('Cannot open image'));}
     img.onload=()=>finish(!!(img.naturalWidth&&img.naturalHeight));
     img.onerror=()=>finish(false);
     img.src=url;
   });
 }
 function readSelectedFile(file){
   return new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result);
     reader.onerror=reader.onabort=()=>reject(Error('Cannot read photo'));
     reader.readAsDataURL(file);
   });
 }
 function validEmail(){
   const value=fields.email.value.trim();
   return value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && fields.email.validity.valid;
 }
 function updateControls(){
   find.disabled=!!request || !validEmail() || ((!!csvFile || requireInitialName) && !fields.lookupQuery.value.trim());
 }
 // D1 is the authoritative global duplicate check. This session cache only avoids
 // redundant requests for the same name + email + race name, including concurrent requests.
 let collectedRaceEntries=new Map();
 function collectFinisher(data){
   const payload={...data,full_name:data.full_name.trim(),email:data.email.trim().toLowerCase(),race_name:data.race_name.trim()};
   // Match SQLite NOCASE (ASCII case folding) for the name.
   const key=JSON.stringify([payload.full_name.replace(/[A-Z]/g,c=>c.toLowerCase()),payload.email,payload.race_name]);
   const cache=collectedRaceEntries;
   if(cache.has(key)) return cache.get(key);
   const pending=sendFinisher(payload).catch(error=>{
     if(cache.get(key)===pending)cache.delete(key);
     throw error;
   });
   cache.set(key,pending);
   return pending;
 }
 async function sendFinisher(data){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),8000);
   try {
     const response=await fetch(COLLECTION_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:controller.signal,credentials:'omit',cache:'no-store'});
     if(!response.ok || !(await response.json()).success) throw Error('Collection failed');
   } finally {clearTimeout(timer);}
 }
 const DEFAULT_CATEGORY_COLOR = '#127BAE';
 const DEFAULT_CATEGORY_TEXT_COLOR = '#FFFFFF';
 const resolveCategoryTextColor = value => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? value.trim() : DEFAULT_CATEGORY_TEXT_COLOR;
 const WATERMARK_BASE = 'https://raw.githubusercontent.com/cncreativesph/races/main/Watermarks/';
 let raceLabel, raceName = '', raceLocationDate = '', raceLocation = '', raceDate = '', isRunrio;
 let footerOptions=resolveFooterOptions({});
 let panelBadgeColor = '#FF0000';
 let categoryColor = DEFAULT_CATEGORY_COLOR, categoryTextColor = DEFAULT_CATEGORY_TEXT_COLOR, watermarkFiles = {};
 let resultsPositions = {portrait:null, landscape:null};
 let elementsOffsets = {portrait:0, landscape:0};
 let resultsScales = {portrait:100, landscape:100};
 const fieldMap = Object.freeze({distance:'distance',chipTime:'chip',gunTime:'gun',averagePace:'pace',overallRank:'rank',genderPlace:'genderPlace',ageGroupPlace:'agePlace',ageGroup:'ageGroup'});
 const defaultFields = runrio => runrio
   ? ['distance','chipTime','gunTime','genderPlace','ageGroupPlace','ageGroup','overallRank']
   : ['distance','chipTime','gunTime','averagePace','overallRank'];
 let enabledFields = [], customFields = false, isAia2026 = false, isHelloKitty2026 = false;
 const AIA_FIELDS=['distance','chipTime','gunTime','overallRank','genderPlace','ageGroupPlace','ageGroup'];
 const AIA_TOTALS=Object.freeze({'42':{overall:1431,male:1161,female:270},'21':{overall:2761,male:1753,female:1008}});
 function isAiaRace(name,date){
   const key=String(name||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/2026$/,'');
   return key==='aiarocknrollmanila' && /\b2026\b/.test(String(date||''));
 }
 function aiaDistance(value){const m=String(value||'').trim().match(/^(42|21)(?:\.\d+)?\s*(?:k(?:m)?(?:\s+(?:half|full) marathon)?|kilometers?)?$/i);return m?m[1]:'';}
 function aiaRank(value){const m=String(value||'').trim().match(/^(\d[\d,]*)(?:st|nd|rd|th)?(?:\s*(?:of|\/)\s*[\d,]+)?$/i);return m?m[1].replace(/,/g,''):'';}
 function aiaCombined(value){const m=String(value||'').trim().match(/^(.*?)\s*\(\s*([\d,]+)\s*\)\s*$/);return m?{label:m[1].trim(),rank:aiaRank(m[2])}:{label:'',rank:aiaRank(value)};}
 function aiaStats(values,gender){
   const totals=AIA_TOTALS[aiaDistance(values.distance)], sex=String(gender||'').trim().toLowerCase();
   const withTotal=(value,total)=>{const rank=aiaRank(value);return rank?(total?rank+' OF '+total:rank):'';};
   return [ ['GUN TIME',rawRaceTime(values.gunTime),''],
     ['OVERALL PLACE',withTotal(values.overallRank,totals?.overall),''],
     ['GENDER PLACE',withTotal(values.genderPlace,sex==='male'||sex==='female'?totals?.[sex]:undefined),String(gender||'').trim().toUpperCase()],
     ['AGE GROUP PLACE',aiaRank(values.ageGroupPlace),String(values.ageGroup||'').trim().toUpperCase()]
   ].filter(([,value])=>String(value||'').trim());
 }
 const AIA_COUNTRIES=Object.freeze({"ABW":"aw","AFG":"af","AGO":"ao","AIA":"ai","ALA":"ax","ALB":"al","AND":"ad","ARE":"ae","ARG":"ar","ARM":"am","ASM":"as","ATA":"aq","ATF":"tf","ATG":"ag","AUS":"au","AUT":"at","AZE":"az","BDI":"bi","BEL":"be","BEN":"bj","BES":"bq","BFA":"bf","BGD":"bd","BGR":"bg","BHR":"bh","BHS":"bs","BIH":"ba","BLM":"bl","BLR":"by","BLZ":"bz","BMU":"bm","BOL":"bo","BRA":"br","BRB":"bb","BRN":"bn","BTN":"bt","BVT":"bv","BWA":"bw","CAF":"cf","CAN":"ca","CCK":"cc","CHE":"ch","CHL":"cl","CHN":"cn","CIV":"ci","CMR":"cm","COD":"cd","COG":"cg","COK":"ck","COL":"co","COM":"km","CPV":"cv","CRI":"cr","CUB":"cu","CUW":"cw","CXR":"cx","CYM":"ky","CYP":"cy","CZE":"cz","DEU":"de","DJI":"dj","DMA":"dm","DNK":"dk","DOM":"do","DZA":"dz","ECU":"ec","EGY":"eg","ERI":"er","ESH":"eh","ESP":"es","EST":"ee","ETH":"et","FIN":"fi","FJI":"fj","FLK":"fk","FRA":"fr","FRO":"fo","FSM":"fm","GAB":"ga","GBR":"gb","GEO":"ge","GGY":"gg","GHA":"gh","GIB":"gi","GIN":"gn","GLP":"gp","GMB":"gm","GNB":"gw","GNQ":"gq","GRC":"gr","GRD":"gd","GRL":"gl","GTM":"gt","GUF":"gf","GUM":"gu","GUY":"gy","HKG":"hk","HMD":"hm","HND":"hn","HRV":"hr","HTI":"ht","HUN":"hu","IDN":"id","IMN":"im","IND":"in","IOT":"io","IRL":"ie","IRN":"ir","IRQ":"iq","ISL":"is","ISR":"il","ITA":"it","JAM":"jm","JEY":"je","JOR":"jo","JPN":"jp","KAZ":"kz","KEN":"ke","KGZ":"kg","KHM":"kh","KIR":"ki","KNA":"kn","KOR":"kr","KWT":"kw","LAO":"la","LBN":"lb","LBR":"lr","LBY":"ly","LCA":"lc","LIE":"li","LKA":"lk","LSO":"ls","LTU":"lt","LUX":"lu","LVA":"lv","MAC":"mo","MAF":"mf","MAR":"ma","MCO":"mc","MDA":"md","MDG":"mg","MDV":"mv","MEX":"mx","MHL":"mh","MKD":"mk","MLI":"ml","MLT":"mt","MMR":"mm","MNE":"me","MNG":"mn","MNP":"mp","MOZ":"mz","MRT":"mr","MSR":"ms","MTQ":"mq","MUS":"mu","MWI":"mw","MYS":"my","MYT":"yt","NAM":"na","NCL":"nc","NER":"ne","NFK":"nf","NGA":"ng","NIC":"ni","NIU":"nu","NLD":"nl","NOR":"no","NPL":"np","NRU":"nr","NZL":"nz","OMN":"om","PAK":"pk","PAN":"pa","PCN":"pn","PER":"pe","PHL":"ph","PLW":"pw","PNG":"pg","POL":"pl","PRI":"pr","PRK":"kp","PRT":"pt","PRY":"py","PSE":"ps","PYF":"pf","QAT":"qa","REU":"re","ROU":"ro","RUS":"ru","RWA":"rw","SAU":"sa","SDN":"sd","SEN":"sn","SGP":"sg","SGS":"gs","SHN":"sh","SJM":"sj","SLB":"sb","SLE":"sl","SLV":"sv","SMR":"sm","SOM":"so","SPM":"pm","SRB":"rs","SSD":"ss","STP":"st","SUR":"sr","SVK":"sk","SVN":"si","SWE":"se","SWZ":"sz","SXM":"sx","SYC":"sc","SYR":"sy","TCA":"tc","TCD":"td","TGO":"tg","THA":"th","TJK":"tj","TKL":"tk","TKM":"tm","TLS":"tl","TON":"to","TTO":"tt","TUN":"tn","TUR":"tr","TUV":"tv","TWN":"tw","TZA":"tz","UGA":"ug","UKR":"ua","UMI":"um","URY":"uy","USA":"us","UZB":"uz","VAT":"va","VCT":"vc","VEN":"ve","VGB":"vg","VIR":"vi","VNM":"vn","VUT":"vu","WLF":"wf","WSM":"ws","YEM":"ye","ZAF":"za","ZMB":"zm","ZWE":"zw","PHI":"ph","GER":"de","SUI":"ch","NED":"nl","TPE":"tw","KOS":"xk","KSA":"sa","UAE":"ae","INA":"id","MAS":"my","SIN":"sg","VIE":"vn","CAM":"kh","MYA":"mm","CHI":"cl","RSA":"za","GRE":"gr","CRO":"hr","DEN":"dk","POR":"pt","BUL":"bg","SLO":"si","LAT":"lv","MON":"mc","ROM":"ro","IRI":"ir","ALG":"dz","BAH":"bs","BAR":"bb","BER":"bm","BOT":"bw","SRI":"lk","NEP":"np","BAN":"bd","PAR":"py","URU":"uy","CRC":"cr","ESA":"sv","GUA":"gt","HON":"hn","NCA":"ni","PUR":"pr","ISV":"vi","IVB":"vg","SKN":"kn","VIN":"vc","TAN":"tz","ZIM":"zw","ZAM":"zm","NIG":"ne","NGR":"ng","TOG":"tg","ANG":"ao","MAD":"mg","MRI":"mu","SEY":"sc","SUD":"sd","CHA":"td","CGO":"cg","GAM":"gm","GEQ":"gq","BUR":"bf","MTN":"mr","GUI":"gn","GBS":"gw","BIZ":"bz","HAI":"ht","SAM":"ws","SOL":"sb","VAN":"vu","FIJ":"fj","TGA":"to","PLE":"ps"});
 function aiaCountryCode(value){const m=String(value||'').trim().toUpperCase().match(/^([A-Z]{2,3})(?=\s|\||$)/);return m?m[1]:'';}
 function aiaFlagKey(value){const code=aiaCountryCode(value);return AIA_COUNTRIES[code]||(code.length===2&&Object.values(AIA_COUNTRIES).includes(code.toLowerCase())?code.toLowerCase():'');}
 // Keep flags as actual images rather than platform-dependent flag emoji.
 // The four country flags shown in the supplied results are embedded locally.
 const AIA_FLAG_SVG={
 gb:`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30" viewBox="0 0 60 30"><clipPath id="b"><path d="M0 0h60v30H0z"/></clipPath><g clip-path="url(#b)"><path fill="#012169" d="M0 0h60v30H0z"/><path stroke="#fff" stroke-width="6" d="M0 0l60 30M60 0L0 30"/><path stroke="#C8102E" stroke-width="2" d="M0 0l30 15m30 15L30 15M60 0L30 15M0 30l30-15"/><path stroke="#fff" stroke-width="10" d="M30 0v30M0 15h60"/><path stroke="#C8102E" stroke-width="6" d="M30 0v30M0 15h60"/></g></svg>`,
 jp:`<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" viewBox="0 0 30 20"><path fill="#fff" d="M0 0h30v20H0z"/><circle cx="15" cy="10" r="6" fill="#BC002D"/></svg>`,
 no:`<svg xmlns="http://www.w3.org/2000/svg" width="22" height="16" viewBox="0 0 22 16"><path fill="#BA0C2F" d="M0 0h22v16H0z"/><path stroke="#fff" stroke-width="4" d="M8 0v16M0 8h22"/><path stroke="#00205B" stroke-width="2" d="M8 0v16M0 8h22"/></svg>`,
 ph:`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30" viewBox="0 0 60 30"><path fill="#0038A8" d="M0 0h60v15H0z"/><path fill="#CE1126" d="M0 15h60v15H0z"/><path fill="#fff" d="M0 0l26 15L0 30z"/><g fill="#FCD116"><circle cx="9" cy="15" r="2.8"/>${Array.from({length:8},(_,i)=>'<path d="M8.5 9.5h1L10 12H8z" transform="rotate('+i*45+' 9 15)"/>').join('')}${[[2.8,4.7],[2.8,25.3],[21,15]].map(([x,y])=>'<path d="M0 -2l.59 1.2 1.33.2-.96.94.23 1.33L0 1.04l-1.19.63.23-1.33-.96-.94 1.33-.2z" transform="translate('+x+' '+y+')"/>').join('')}</g></svg>`};
 const aiaFlagCache=new Map();
 function aiaFlag(value){
   const key=aiaFlagKey(value);if(!key)return null;
   if(!aiaFlagCache.has(key)){
     const entry={image:null};aiaFlagCache.set(key,entry);
     const url=AIA_FLAG_SVG[key]?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(AIA_FLAG_SVG[key]):'https://flagcdn.com/w160/'+key+'.png';
     loadOptionalWatermark(url).then(img=>{entry.image=img;if(img&&isAia2026&&aiaFlagKey(fields.countryCode.value)===key)render(true);});
   }
   return aiaFlagCache.get(key).image;
 }

 let selectedDogCategory='', selectedDistance='';
 const isDogCategory = value => /dog|fur/i.test(String(value||''));
 function syncDogField(){
   const distance=fields.distance.value.trim();
   const visible=isDogCategory(distance) || (distance===selectedDistance && isDogCategory(selectedDogCategory));
   fields.dogName.closest('label').hidden=!visible;
   fields.dogName.disabled=!visible;
   if(!visible)fields.dogName.value='';
 }
 function drawPaw(ctx,x,y,u,color='#fff'){
   ctx.save();ctx.translate(x,y);ctx.scale(u,u);ctx.fillStyle=color;
   for(const [cx,cy,rx,ry,angle] of [[2.7,5.4,2.1,3,-.46],[7.1,2.8,2.1,3,-.13],[12,2.8,2.1,3,.13],[16.4,5.4,2.1,3,.46]]){
     ctx.beginPath();ctx.ellipse(cx,cy,rx,ry,angle,0,Math.PI*2);ctx.fill();
   }
   ctx.beginPath();ctx.moveTo(3.9,13);ctx.bezierCurveTo(4.6,10.6,7.4,7.3,9.5,7.3);ctx.bezierCurveTo(11.7,7.3,14.3,10.6,15.1,13);ctx.bezierCurveTo(16.4,17.1,12.5,17.5,9.5,16);ctx.bezierCurveTo(6.5,17.5,2.6,17.1,3.9,13);ctx.fill();ctx.restore();
 }
 function resolveFinisherFields(config,runrio){
   if(!Array.isArray(config))return defaultFields(runrio);
   return [...new Set(config.filter(key=>typeof key==='string' && Object.prototype.hasOwnProperty.call(fieldMap,key)))];
 }
 const fieldEnabled = key => enabledFields.includes(key);
 function configureFinisherFields(config){
   customFields=Array.isArray(config);
   enabledFields=resolveFinisherFields(config,isRunrio);
   for(const [key,inputName] of Object.entries(fieldMap)){
     const input=fields[inputName], label=input.closest('label');
     const visible=fieldEnabled(key);
     label.hidden=!visible; input.disabled=!visible;
     label.style.order=visible?String(enabledFields.indexOf(key)):'';
     if(!visible)input.value='';
   }
   form.querySelector('.finisher-fields').hidden=enabledFields.length===0;
 }
 // Preserve race times as text: never append seconds, pad, or parse as a clock time.
 function rawRaceTime(value){return typeof value==='string'?value:'';}
 function visiblePhotoStats(values,active,custom){
   const order=custom?active:['gunTime','averagePace','overallRank','genderPlace','ageGroupPlace'];
   const labels={gunTime:'GUN TIME',averagePace:'OVERALL PACE',overallRank:'OVERALL PLACE',genderPlace:'GENDER PLACE',ageGroupPlace:'AGE GROUP PLACE'};
   return order.filter(key=>active.includes(key) && Object.prototype.hasOwnProperty.call(labels,key) && String(values[key]||'').trim())
     .map(key=>[labels[key],key==='gunTime'?rawRaceTime(values[key]):String(values[key]).trim(),key==='ageGroupPlace' && active.includes('ageGroup')?String(values.ageGroup||'').trim():'']);
 }
 function watermarkUrl(landscape,version='default') {
   const orientation = landscape ? 'Landscape' : 'Portrait';
   const suffix=version==='dark'?'Dark':version==='white'?'White':'';
   const filename = watermarkFiles['watermark'+orientation+suffix];
   if (typeof filename === 'string' && filename.trim()) {
     const clean = filename.trim();
     // Custom watermarks must be filenames in the fixed Watermarks folder.
     if (/[\\/]/.test(clean) || clean === '.' || clean === '..') return null;
     // Existing watermark filenames without an extension are assumed to be PNG.
     const resolved=/\.[a-z0-9]{2,5}$/i.test(clean)?clean:clean+'.png';
     return WATERMARK_BASE + encodeURIComponent(resolved);
   }
   // Without an explicit orientation-specific filename, do not load a watermark.
   return null;
 }
 function loadOptionalWatermark(url) {
   if (!url) return Promise.resolve(null);
   return new Promise(resolve => {
     const mark = new Image();
     let settled = false;
     const finish = value => {
       if (settled) return;
       settled = true;
       clearTimeout(timer);
       mark.onload = mark.onerror = null;
       resolve(value);
     };
     const timer = setTimeout(() => finish(null), 5000);
     mark.crossOrigin = 'anonymous';
     mark.onload = () => finish(mark.naturalWidth && mark.naturalHeight ? mark : null);
     mark.onerror = () => finish(null);
     try { mark.src = url; } catch { finish(null); }
   });
 }
 function rankBadge(value) {
   const text=String(value||'').normalize('NFKC').trim().toLowerCase();
   const match=text.match(/^(\d+)(?:st|nd|rd|th)?(?:\s*(?:\/|of)\s*[\d,]+)?$/i);
   const rank=match?Number(match[1]):0;
   return rank===1?'CHAMPION':rank===2?'1ST RUNNER-UP':rank===3?'2ND RUNNER-UP':'FINISHER';
 }
 function normalizeNumericCategory(value){
   const text=String(value??'').trim();
   const match=text.match(/^(\d+(?:[.,]\d+)?)\s*(?:K(?:MS?)?)?$/i);
   if(!match)return text;
   const km=Number(match[1].replace(',','.'));
   if(!Number.isFinite(km)||km<=0)return text;
   if(km===21)return '21KM Half Marathon';
   if(km===42)return '42KM Full Marathon';
   return km+' Kilometer'+(km===1?'':'s');
 }
 function formatBadgeDistance(value) {
   const text=normalizeNumericCategory(value).toUpperCase();
   if (!text) return '';
   return text;
 }
 function isHelloKittyRace2026(name,date){
   const key=String(name||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/2026$/,'');
   return (key==='hellokittyrun'||key==='hellokittyrunphilippines'||key==='hellokittyrunph') && /\b2026\b/.test(String(date||''));
 }
 function helloKittyResultsBottom(w,h,landscape,baseBottom,mark,enabled){
   if(!enabled||!mark) return baseBottom;
   // Shift only the results overlay, preserving all font sizes and spacing.
   // Move the Hello Kitty 2026 results slightly lower than the previous version
   // while still keeping safe clearance from the bottom watermark artwork.
   const defaultLift=h*(landscape?.05:0);
   const factor=Math.min(w/mark.naturalWidth,h/mark.naturalHeight);
   const mh=mark.naturalHeight*factor;
   // The supplied landscape/portrait frames have bottom artwork starting
   // at ~90% / ~93.5% of their respective heights. Allow a small safe gap
   // for the fixed centered watermark.
   const borderTop=(h-mh)/2+mh*(landscape?.90:.93);
   return Math.min(baseBottom-defaultLift,borderTop-h*.01);
 }
 // Optional JSON offsets are percentages of the output photo height.
 // A missing/invalid value keeps the existing race default; explicit zero overrides it.
 function parseResultsPosition(value){
   if(typeof value==='string' && value.trim()!=='') value=Number(value);
   return typeof value==='number' && Number.isFinite(value)?value:null;
 }
 function resultsOverlayBottom(w,h,landscape,baseBottom,mark,enabled,positions,helloKitty){
   const offset=positions[landscape?'landscape':'portrait'];
   if(offset!==null) return baseBottom+h*(offset/100);
   return helloKitty?helloKittyResultsBottom(w,h,landscape,baseBottom,mark,enabled):baseBottom;
 }
 // Optional JSON scales are percentages of the original overlay sizes.
 // Missing or invalid values retain the original size; bound the range for mobile layouts.
 function parseResultsScale(value){
   if(typeof value==='string' && value.trim()!=='') value=Number(value);
   return typeof value==='number' && Number.isFinite(value) && value>0?Math.max(50,Math.min(150,value)):100;
 }
 function resultsOverlayUnits(w,h,landscape,scales){
   const baseU=Math.min(w/540,h/(landscape?430:640))*(landscape?.94:1.25);
   const u=baseU*scales[landscape?'landscape':'portrait']/100;
   return {baseU,u};
 }
 // Per-race footer configuration; omitted settings preserve the original layout.
 function resolveFooterOptions(appearance){
   const position=value=>typeof value==='string' && /^(top|middle|bottom)-(left|center|right)$/.test(value.trim().toLowerCase())?value.trim().toLowerCase():'bottom-right';
   const offset=value=>parseResultsPosition(value)??0;
   return {showRaceName:appearance.showRaceName!==false,showDate:appearance.showDate!==false,
     showLocation:appearance.showLocation!==false,showDivider:appearance.showDivider!==false,
     portrait:{textAlign:'left',alignRaceNameTop:appearance.poweredByAlignRaceNameTopPortrait===true,position:position(appearance.poweredByPositionPortrait),x:offset(appearance.poweredByOffsetXPortrait),y:offset(appearance.poweredByOffsetYPortrait)},
     landscape:{textAlign:appearance.footerTextAlignLandscape==='center'?'center':'left',alignRaceNameTop:false,position:position(appearance.poweredByPositionLandscape),x:offset(appearance.poweredByOffsetXLandscape),y:offset(appearance.poweredByOffsetYLandscape)}};
 }
 function footerLayout(bottom,u,options,creditPosition,hasLocationDate,hasRaceName,alignRaceNameTop=false){
   const baseY=bottom-11*u;
   const inFooter=creditPosition.startsWith('bottom-');
   const inlineCredit=inFooter && creditPosition==='bottom-right' && hasLocationDate && !alignRaceNameTop;
   const separateCredit=inFooter && hasLocationDate && !inlineCredit && !alignRaceNameTop;
   const eventY=baseY-(separateCredit?13*u:0);
   const hasSmallRow=hasLocationDate || inFooter;
   const raceNameY=hasSmallRow?eventY-13*u:baseY;
   const firstRow=hasRaceName?raceNameY:hasSmallRow?eventY:null;
   const ruleY=firstRow===null?baseY+(options.showDivider?-7:7)*u:firstRow-(hasRaceName?19:12)*u+(options.showDivider?0:5*u);
   return {eventY,raceNameY,ruleY,creditY:baseY,inlineCredit};
 }
 // Align visible glyph tops rather than the baselines of different font sizes.
 function footerCreditTopBaseline(ctx,name,nameFont,credit,creditFont,raceNameY,nameSize,creditSize){
   ctx.save();ctx.textBaseline='alphabetic';ctx.font=nameFont;
   const nameAscent=ctx.measureText(name).actualBoundingBoxAscent;
   ctx.font=creditFont;
   const creditAscent=ctx.measureText(credit).actualBoundingBoxAscent;
   ctx.restore();
   return raceNameY-(Number.isFinite(nameAscent)?nameAscent:nameSize*.75)+(Number.isFinite(creditAscent)?creditAscent:creditSize*.75);
 }
 // Lucide icon paths (24x24), rendered directly into the canvas without a CDN.
 // Copyright (c) 2026 Lucide Icons and Contributors. ISC License.
 // Permission to use, copy, modify, and/or distribute this software for any purpose
 // with or without fee is hereby granted, provided that the above copyright notice
 // and this permission notice appear in all copies.
 // THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
 // REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
 // AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
 // INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
 // OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
 // TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 // Clock, user and users also derive from Feather (MIT), copyright (c) 2013-2022 Cole Bemis.
 // Permission is hereby granted, free of charge, to any person obtaining a copy of
 // this software and associated documentation files (the "Software"), to deal in
 // the Software without restriction, including without limitation the rights to
 // use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 // the Software, and to permit persons to whom the Software is furnished to do so,
 // subject to the following conditions: The above copyright notice and this
 // permission notice shall be included in all copies or substantial portions of the Software.
 // THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
 // INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 // PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 // HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 // CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE
 // OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 const compactIcons={
   route:'M6 18H17.5A3.5 3.5 0 0 0 17.5 11H6.5A3.5 3.5 0 0 1 6.5 4H18 M6 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M22 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
   timer:'M10 2h4 M12 14l3-3 M12 6a8 8 0 1 0 .001 16A8 8 0 0 0 12 6Z',
   clock:'M12 2a10 10 0 1 0 .001 20A10 10 0 0 0 12 2Z M12 6v6l4 2',
   gauge:'M12 15l3.5-3.5 M20.38 18a10 10 0 1 0-16.76 0 M12 8v1 M6.3 11l.7.7 M17.7 11l-.7.7 M12 14a1 1 0 1 0 .001 2A1 1 0 0 0 12 14Z',
   trophy:'M8 21h8 M12 17v4 M7 4h10v6a5 5 0 0 1-10 0V4Z M7 6H3v2a4 4 0 0 0 4 4 M17 6h4v2a4 4 0 0 1-4 4',
   user:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 3a4 4 0 1 0 .001 8A4 4 0 0 0 12 3Z',
   users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 .001 8A4 4 0 0 0 9 3Z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
   pin:'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z M12 7a3 3 0 1 0 .001 6A3 3 0 0 0 12 7Z',
   calendar:'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M8 14h.01 M12 14h.01 M16 14h.01 M8 18h.01 M12 18h.01'
 };
 function compactIcon(ctx,key,x,y,size,color='#DFFF00'){
   if(!compactIcons[key])return;
   ctx.save();ctx.translate(x,y);ctx.scale(size/24,size/24);ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke(new Path2D(compactIcons[key]));ctx.restore();
 }
 function scoreDistance(value){
   const text=String(value||'').trim();
   const m=text.match(/^(\d+(?:[.,]\d+)?)\s*(?:k(?:ms?)?|kilometers?)?(?:\s+(?:half|full) marathon)?$/i);
   return m?Number(m[1].replace(',','.'))+' km':text;
 }
 function drawScorePanel(ctx,w,h,left,ruleY,values,shown,layout,landscape){
   const card=layout==='finisher-card', pw=w*(card?.35:.65)*(landscape?.90:(card?1.15:1)), scale=pw/(card?260:340);
   const distance=fieldEnabled('distance')?scoreDistance(values.distance):'';
   const chip=fieldEnabled('chipTime')?rawRaceTime(values.chipTime):'';
   const pace=fieldEnabled('averagePace')?String(values.averagePace||'').trim():'';
   const rank=fieldEnabled('overallRank')?String(values.overallRank||'').trim():'';
   const cells=(card?[["DISTANCE",distance],["AVG PACE",pace],["OVERALL",rank]]:[["DISTANCE",distance],["OFFICIAL TIME",chip],["PACE",pace]]).filter(a=>a[1]);
   const ph=(card?163:65)*scale, x=left,y=ruleY-ph-10*scale;
   beginResultSection(ctx,0,w,h,x,y,pw,ph);
   recordResultHint(ctx,w,h,0,'RESULTS PANEL',x,y,pw,ph);
   ctx.translate(x,y);ctx.scale(scale,scale);
   const W=card?260:340,H=card?163:65;
   ctx.beginPath();if(ctx.roundRect)ctx.roundRect(0,0,W,H,8);else ctx.rect(0,0,W,H);ctx.clip();ctx.fillStyle='rgba(0,0,0,0.70)';ctx.fillRect(0,0,W,H);
   const text=(value,x,y,size,max,color='#fff',bold=false)=>{if(!value)return;ctx.font=`${bold?700:400} ${size}px monospace`;ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillStyle=color;ctx.fillText(String(value),x,y,Math.max(1,max));};
   if(card){
     ctx.fillStyle=panelBadgeColor;ctx.fillRect(0,0,116,24);
     text(rankBadge(rank).replace(/-/g,' '),58,16,10,108,categoryTextColor,true);
     text('OFFICIAL TIME',188,16,10,136);
     text(chip,130,66,40,244,'#fff',true);
     ctx.fillStyle='#fff';ctx.fillRect(0,81,W,29);
     text(fields.runner.value.trim().toUpperCase(),130,100,15,248,'#000',true);
   }
   const cw=W/Math.max(1,cells.length);
   cells.forEach(([label,value],i)=>{const cx=(i+.5)*cw; text(label,cx,card?128:23,9,cw-10);text(value,cx,card?148:44,card?13:16,cw-10,'#fff',true);if(i){ctx.fillStyle='#555';ctx.fillRect(i*cw,card?118:13,.7,card?35:39);}});
   endResultSection(ctx);
 }
 function drawCompactResults(ctx,w,h,landscape,baseU,u,left,width,bottom,watermark,values,shown,layout,drawManualRoute){
   const name=fields.runner.value.trim().toUpperCase(), dog=fields.dogName.disabled?'':fields.dogName.value.trim().toUpperCase();
   const chip=fieldEnabled('chipTime')?rawRaceTime(values.chipTime):'';
   const badge=[rankBadge(fieldEnabled('overallRank')?values.overallRank:''),fieldEnabled('distance')?formatBadgeDistance(values.distance):''].filter(Boolean).join(' · ');
   const iconNames={'CHIP TIME':'timer','GUN TIME':'clock','OVERALL PACE':'gauge','OVERALL PLACE':'trophy','GENDER PLACE':'user','AGE GROUP PLACE':'users'};
   const all=[...(chip?[['CHIP TIME',chip,'']]:[]),...shown];
   const stats=all.map(([label,value,sub])=>({raw:label,label:label.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()),value,sub,icon:iconNames[label]}));
   const creditOptions=footerOptions[landscape?'landscape':'portrait'],hasRaceName=footerOptions.showRaceName&&!!raceName,hasLocationDate=!!raceLocationDate;
   const alignRaceNameTop=creditOptions.alignRaceNameTop&&hasRaceName&&creditOptions.position==='bottom-right';
   const centerFooter=creditOptions.textAlign==='center';
   const {eventY,raceNameY,ruleY,creditY,inlineCredit}=footerLayout(bottom,u,footerOptions,creditOptions.position,hasLocationDate,hasRaceName,alignRaceNameTop);
   const compactTextColor=compactTextColorValue();
   const dividerColor=compactTextColor;
   let v=u;
   const font=(size,weight=400)=>`${weight} ${size*v}px "Inter", Arial, sans-serif`;
   const measure=(value,size,weight=400)=>{ctx.font=font(size,weight);return ctx.measureText(String(value)).width;};
   const line=(value,x,y,size,weight=400,limit=width,color=compactTextColor)=>{if(!value)return;ctx.font=font(size,weight);ctx.fillStyle=color;ctx.fillText(String(value),x,y,Math.max(1,limit));};
   const rowUnitsForStat=stat=>stat.sub?68:56;
   const blockHeightUnits=list=>list.reduce((sum,stat)=>sum+rowUnitsForStat(stat),0)+(list.length?6:0);
   const statWidth=stat=>Math.max(15,measure(stat.label,10),measure(stat.value,16,800),measure(stat.sub||'',9));
   const listWidthUnits=list=>Math.max(...list.map(statWidth),0);
   const fitGroups=(groups,gapUnits=24)=>{
     const gap=gapUnits*v;const maxFactor=layout==='compact-horizontal'?.92:.82;
     let widths=groups.map(g=>Math.max(34*v,listWidthUnits(g)+6*v));
     let total=widths.reduce((a,b)=>a+b,0)+gap*(groups.length-1);
     if(total>width*maxFactor&&total>0){const scale=(width*maxFactor-gap*(groups.length-1))/Math.max(1,widths.reduce((a,b)=>a+b,0));widths=widths.map(w=>w*Math.max(.45,scale));}
     return {gap,widths};
   };
   const identityUnits=26+(name?30:0)+(dog?23:0);
   const statsUnits = layout==='compact-grid' ? Math.max(blockHeightUnits(stats.filter(s=>(isAia2026?['CHIP TIME','GUN TIME','OVERALL PLACE']:['CHIP TIME','OVERALL PACE','GENDER PLACE']).includes(s.raw))), blockHeightUnits(stats.filter(s=>(isAia2026?['GENDER PLACE','AGE GROUP PLACE']:['GUN TIME','OVERALL PLACE','AGE GROUP PLACE']).includes(s.raw))))
                     : layout==='compact-horizontal' ? Math.max(blockHeightUnits(stats.filter(s=>['CHIP TIME','GUN TIME'].includes(s.raw))), blockHeightUnits(stats.filter(s=>['OVERALL PLACE','OVERALL PACE'].includes(s.raw))), blockHeightUnits(stats.filter(s=>['GENDER PLACE','AGE GROUP PLACE'].includes(s.raw))))
                     : blockHeightUnits(stats);
   const totalUnits=identityUnits+statsUnits+8;
   const fit=Math.min(1,Math.max(.1,(ruleY-left)/Math.max(1,totalUnits*u)));
   v=u*fit;
   const top=ruleY-totalUnits*v;
   const gradientDirection=fields.compactGradientDirection?.value||'bottom-top';
   const gradientOpacity=Math.max(0,Math.min(100,Number(fields.compactGradientOpacity?.value)||0))/100;
   if(gradientDirection!=='none'&&gradientOpacity>0){
     let x0=0,y0=0,x1=0,y1=0;
     if(gradientDirection==='top-bottom'){x0=0;y0=0;x1=0;y1=h;}
     else if(gradientDirection==='bottom-top'){x0=0;y0=h;x1=0;y1=0;}
     else if(gradientDirection==='left-right'){x0=0;y0=0;x1=w;y1=0;}
     else if(gradientDirection==='right-left'){x0=w;y0=0;x1=0;y1=0;}
     const grad=ctx.createLinearGradient(x0,y0,x1,y1);
     const color=compactPalette()[1];
     const hex=color.length===4?'#'+Array.from(color.slice(1),c=>c+c).join(''):color;
     const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(',');
     grad.addColorStop(0,`rgba(${rgb},${gradientOpacity})`);
     grad.addColorStop(1,`rgba(${rgb},0)`);
     ctx.save();ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);ctx.restore();
   }
   if(watermark&&fields.includeWatermark.checked){const factor=Math.min(w/watermark.naturalWidth,h/watermark.naturalHeight),mw=watermark.naturalWidth*factor,mh=watermark.naturalHeight*factor;ctx.drawImage(watermark,(w-mw)/2,(h-mh)/2,mw,mh);}
   drawManualRoute?.();
   const hintStats=ctx.canvas.classList.contains('finisher-live-preview')?ctx.canvas._hintStats:null;
   const drawStatList=(sectionIndex,list,x,y,maxWidth)=>{
     if(!list.length)return {width:0,height:0};
     const sectionHeight=blockHeightUnits(list)*v;
     const sectionWidth=Math.min(maxWidth||width,Math.max(listWidthUnits(list),26*v));

     let yy=y;
     for(const stat of list){
       const id=statSection(stat.raw),rowWidth=Math.max(13*v,Math.min(maxWidth||width,statWidth(stat)));
       beginResultSection(ctx,id,w,h,x,yy,rowWidth,(stat.sub?56:43)*v);
       compactIcon(ctx,stat.icon,x,yy,13*v,compactTextColor);
       line(stat.label,x,yy+23*v,10,400,maxWidth);
       line(stat.value,x,yy+40*v,16,800,maxWidth);
       if(stat.sub)line(stat.sub,x,yy+53*v,9,400,maxWidth);
       if(hintStats){
         const rowWidth=Math.max(13*v,Math.min(maxWidth||width,statWidth(stat)));
         recordResultHint(ctx,w,h,id,stat.raw,x,yy,rowWidth,(stat.sub?56:43)*v);
       }
       endResultSection(ctx);
       yy+=rowUnitsForStat(stat)*v;
     }
     return {width:sectionWidth,height:sectionHeight};
   };
   if(layout==='performance-bar'||layout==='finisher-card'){
     v=u;
     drawScorePanel(ctx,w,h,left,ruleY,values,shown,layout,landscape);
   }else{
   const identityWidth=Math.min(width,Math.max(measure(badge,11,700)+30*v,measure(name,17,800)+(isAia2026?34*v:0),dog?measure(dog,12,700)+17*v:0));

   let y=top;
   const bw=Math.min(width,measure(badge,11,700)+30*v),bh=21*v;
   beginResultSection(ctx,1,w,h,left,y,bw,bh);
   if(hintStats)recordCategoryHint(ctx,w,h,left,y,bw,bh);
   ctx.fillStyle=categoryColor||DEFAULT_CATEGORY_COLOR;ctx.beginPath();ctx.moveTo(left+bh/2,y);ctx.arcTo(left+bw,y,left+bw,y+bh,bh/2);ctx.arcTo(left+bw,y+bh,left,y+bh,bh/2);ctx.arcTo(left,y+bh,left,y,bh/2);ctx.arcTo(left,y,left+bw,y,bh/2);ctx.closePath();ctx.fill();
   compactIcon(ctx,'route',left+6*v,y+4*v,13*v,categoryTextColor);line(badge,left+23*v,y+14.5*v,11,700,bw-29*v,categoryTextColor);
   endResultSection(ctx);
   y+=26*v;
   if(name){beginResultSection(ctx,0,w,h,left,y,Math.min(width,measure(name,17,800)+34*v),23*v);let nx=left;if(isAia2026&&aiaCountryCode(fields.countryCode.value)){const flag=aiaFlag(fields.countryCode.value),fh=14*v;if(flag){const fw=Math.min(28*v,fh*flag.naturalWidth/flag.naturalHeight);ctx.drawImage(flag,left,y+2*v,fw,fh);nx+=fw+5*v;}else{const code=aiaCountryCode(fields.countryCode.value);line(code,left,y+15*v,10,700);nx+=measure(code,10,700)+5*v;}}line(name,nx,y+17*v,17,800,width-(nx-left));endResultSection(ctx);y+=30*v;}
   if(dog){beginResultSection(ctx,4,w,h,left,y,Math.min(width,measure(dog,12,700)+17*v),19*v);drawPaw(ctx,left,y+1*v,.65*v,compactTextColor);line(dog,left+17*v,y+13*v,12,700,width-17*v);endResultSection(ctx);y+=23*v;}
   if(layout==='compact-grid'){
     const groupA=stats.filter(s=>(isAia2026?['CHIP TIME','GUN TIME','OVERALL PLACE']:['CHIP TIME','OVERALL PACE','GENDER PLACE']).includes(s.raw));
     const groupB=stats.filter(s=>(isAia2026?['GENDER PLACE','AGE GROUP PLACE']:['GUN TIME','OVERALL PLACE','AGE GROUP PLACE']).includes(s.raw));
     const {gap,widths}=fitGroups([groupA,groupB],30);
     drawStatList(1,groupA,left,y,widths[0]);
     drawStatList(2,groupB,left+widths[0]+gap,y,widths[1]);
   }else if(layout==='compact-horizontal'){
     const group1=stats.filter(s=>['CHIP TIME','GUN TIME'].includes(s.raw));
     const group2=['OVERALL PLACE','OVERALL PACE'].flatMap(label=>stats.filter(s=>s.raw===label));
     const group3=stats.filter(s=>['GENDER PLACE','AGE GROUP PLACE'].includes(s.raw));
     const {gap,widths}=fitGroups([group1,group2,group3],22);
     drawStatList(1,group1,left,y,widths[0]);
     drawStatList(2,group2,left+widths[0]+gap,y,widths[1]);
     drawStatList(3,group3,left+widths[0]+gap+widths[1]+gap,y,widths[2]);
   }else{
     drawStatList(1,stats,left,y,Math.min(width,Math.max(120*v,listWidthUnits(stats)+10*v)));
   }
   }
   const footerSectionIndex=layout==='compact-grid'?3:layout==='compact-horizontal'?4:2;
   const credit='POWERED BY: PIXHERO APP',creditSize=8,creditWidth=Math.min(measure(credit,creditSize,700),(inlineCredit||alignRaceNameTop)?width*.44:width);
   const raceNameLimit=alignRaceNameTop?Math.max(1,width-creditWidth-12*v):width;
   const eventWidth=inlineCredit?Math.max(1,width-creditWidth-12*v):width;
   const segments=[...(raceLocation?[['pin',raceLocation]]:[]),...(raceDate?[['calendar',raceDate]]:[])];
   const footerTop=footerOptions.showDivider?ruleY:hasRaceName?raceNameY-14*v:eventY-10*v;
   const footerWidth=footerOptions.showDivider||centerFooter||alignRaceNameTop?width:Math.max(hasRaceName?Math.min(width,measure(raceName,13,800)):0,segments.length?Math.min(eventWidth,segments.reduce((sum,[,text])=>sum+measure(text,8,400)+19*v,0)):0);
   const hasFooter=footerOptions.showDivider||hasRaceName||segments.length;
   if(hasFooter)beginResultSection(ctx,FIXED_FOOTER,w,h,left,footerTop,footerWidth,Math.max(1,(hasLocationDate?eventY:hasRaceName?raceNameY:ruleY)+3*v-footerTop));
   if(footerOptions.showDivider){ctx.fillStyle=dividerColor;ctx.fillRect(left,ruleY,width,Math.max(1,.5*v));}
   if(hasRaceName){ctx.save();if(centerFooter)ctx.textAlign='center';line(raceName,centerFooter?w/2:left,raceNameY,13,800,raceNameLimit);ctx.restore();}
   if(segments.length){const fixed=segments.length*13*v+(segments.length-1)*6*v,total=segments.reduce((sum,[,text])=>sum+measure(text,8,400),0),available=Math.max(1,eventWidth-fixed);let x=centerFooter?(w-Math.min(eventWidth,fixed+Math.min(total,available)))/2:left;segments.forEach(([icon,text])=>{const tw=Math.min(measure(text,8,400),available*measure(text,8,400)/Math.max(1,total));compactIcon(ctx,icon,x,eventY-8*v,9*v,compactTextColor);line(text,x+13*v,eventY,8,400,tw);x+=13*v+tw+6*v;});}
   if(hasFooter)endResultSection(ctx);
   const [vertical,align]=creditOptions.position.split('-');let cx=align==='left'?left:align==='center'?w/2:w-left,cy=vertical==='top'?left+creditSize*v:vertical==='middle'?h/2+creditSize*v/2:creditY;
   if(alignRaceNameTop)cy=footerCreditTopBaseline(ctx,raceName,font(13,800),credit,font(creditSize,700),raceNameY,13*v,creditSize*v);
   cx+=w*creditOptions.x/100;cy+=h*creditOptions.y/100;
   if(creditOptions.x!==0){const before=align==='left'?0:align==='center'?creditWidth/2:creditWidth;cx=Math.max(before,Math.min(w-creditWidth+before,cx));}if(creditOptions.y!==0)cy=Math.max(creditSize*v,Math.min(h-2*v,cy));
   ctx.save();ctx.textAlign=align;
   line(credit,cx,cy,creditSize,700,creditWidth);
   if(ctx.canvas._resultBounds)ctx.canvas._creditBounds=textAlignmentBounds(ctx,credit,cx,cy,creditWidth,w,h,creditSize*v);
   ctx.restore();
 }
 function drawFunRunResults(ctx,w,h,landscape,baseU,u,left,width,bottom,watermark,layout,drawManualRoute){
   const name=fields.runner.value.trim().toUpperCase(),category=fields.distance.value.trim().toUpperCase();
   const dog=fields.dogName.disabled?'':fields.dogName.value.trim().toUpperCase();
   const petCategory=isDogCategory(category);
   const bold=layout==='fun-bold',minimal=layout==='fun-minimal',centered=!bold;
   const accent=categoryColor||DEFAULT_CATEGORY_COLOR,ink=categoryTextColor||DEFAULT_CATEGORY_TEXT_COLOR;
   const color=compactTextColorValue(),dir=fields.compactGradientDirection.value,opacity=Number(fields.compactGradientOpacity.value)/100;
   const creditOptions=footerOptions[landscape?'landscape':'portrait'];
   const hasRaceName=footerOptions.showRaceName&&!!raceName,hasLocationDate=!!raceLocationDate;
   const {eventY,raceNameY,ruleY,creditY,inlineCredit}=footerLayout(bottom,u,footerOptions,centered&&creditOptions.position==='bottom-right'?'bottom-center':creditOptions.position,hasLocationDate,hasRaceName);
   const timing=funRunTiming();
   const v=Math.min(u,Math.max(.1,(ruleY-left)/(petCategory?205:185)));
   const font=(size,weight=700,italic=false)=>`${italic?'italic ':''}${weight} ${size*v}px "Inter",Arial,sans-serif`;
   const measure=(str,size,weight=700,italic=false)=>{ctx.font=font(size,weight,italic);return ctx.measureText(str).width;};
   const text=(str,x,y,size,weight=700,limit=width,fill=color,align='left',italic=false)=>{
     if(!str)return;ctx.save();ctx.textAlign=align;ctx.textBaseline='alphabetic';ctx.font=font(size,weight,italic);ctx.fillStyle=fill;ctx.fillText(str,x,y,Math.max(1,limit));ctx.restore();
   };
   if(dir!=='none'&&opacity>0){
     const vectors={'bottom-top':[0,h,0,0],'top-bottom':[0,0,0,h],'left-right':[0,0,w,0],'right-left':[w,0,0,0]};
     const g=ctx.createLinearGradient(...(vectors[dir]||vectors['bottom-top']));
     let hex=compactPalette()[1];if(hex.length===4)hex='#'+[...hex.slice(1)].map(c=>c+c).join('');
     const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(',');
     g.addColorStop(0,`rgba(${rgb},${opacity})`);g.addColorStop(1,`rgba(${rgb},0)`);
     ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
   }
   if(watermark&&fields.includeWatermark.checked){const f=Math.min(w/watermark.naturalWidth,h/watermark.naturalHeight),mw=watermark.naturalWidth*f,mh=watermark.naturalHeight*f;ctx.drawImage(watermark,(w-mw)/2,(h-mh)/2,mw,mh);}
   // Manual map adjustments remain independent of the text layout.
   const manualMap=!!sectionTransform(ROUTE_SECTION).baseBounds;
   if(manualMap)drawManualRoute?.();
   // Use the same target metadata as regular compact statistics, even when
   // optional timing is blank. Coordinates are captured before restoring ctx.
   const hintSection=(i,label)=>{
     const b=ctx.canvas._resultBounds[i];
     if(b)recordResultHint(ctx,w,h,i,label,b.x*w,b.y*h,b.w*w,b.h*h);
   };
   const pill=(label,x,y,max,align='left')=>{
     const bh=22*v,bw=Math.min(max,Math.max(bh,measure(label,11,800)+20*v)),bx=align==='center'?x-bw/2:x;
     ctx.save();ctx.fillStyle=accent;ctx.beginPath();ctx.moveTo(bx+bh/2,y);ctx.arcTo(bx+bw,y,bx+bw,y+bh,bh/2);ctx.arcTo(bx+bw,y+bh,bx,y+bh,bh/2);ctx.arcTo(bx,y+bh,bx,y,bh/2);ctx.arcTo(bx,y,bx+bw,y,bh/2);ctx.closePath();ctx.fill();ctx.restore();
     text(label,bx+bw/2,y+15*v,11,800,bw-10*v,ink,'center');
     recordCategoryHint(ctx,w,h,bx,y,bw,bh);
   };
   const align=centered?'center':'left',x=centered?w/2:left;
   const bigLimit=bold?width*.64:width;
   const baseTop=ruleY-(bold?104:minimal?117:91)*v;
   const dogExtra=dog?19*v:0;
   // Keep the identity at the reference layout position regardless of
   // distance. The map fits the remaining slot, not the other way around.
   const minimalMapTop=h*.78-Math.min(w,h)*.125;
   const minimalTimingY=Math.min(ruleY-35*v,minimalMapTop-40*v);
   const minimalIdentityBottom=(timing?minimalTimingY:minimalMapTop)-8*v;
   const top=minimal?Math.min(baseTop-dogExtra,minimalIdentityBottom-51*v-dogExtra):
     baseTop-(timing?37*v:0)-dogExtra;
   const bodyTop=top+dogExtra;
   const nameLimit=bold?width:width*.9;
   const dogLimit=bold?bigLimit:nameLimit;
   const dogWidth=dog?Math.min(dogLimit,measure(dog,12,600)+15*v):0;
   const dogLine=(baseline)=>{
     if(!dog)return;
     const dx=centered?x-dogWidth/2:left;
     drawPaw(ctx,dx,baseline-10*v,.60*v,color);
     text(dog,dx+15*v,baseline,12,600,Math.max(1,dogWidth-15*v),color,'left');
   };
   if(bold){
     const match=category.match(/^(\d+(?:[.,]\d+)?)\s*K(?:M)?(.*)$/i);
     const distance=match?match[1]+'KM':category,sub=match?match[2].trim():'';
     beginResultSection(ctx,0,w,h,left,top,Math.min(nameLimit,Math.max(measure(name,17,800),dogWidth)),23*v+dogExtra);
     text(name,left,top+18*v,17,800,nameLimit);dogLine(top+35*v);hintSection(0,'RUNNER');endResultSection(ctx);
     beginResultSection(ctx,1,w,h,left,bodyTop+25*v,Math.min(bigLimit,Math.max(measure(distance,39,800),measure(sub?sub+' · FINISHER':'FINISHER',12,700))),70*v);
     text(distance,left,bodyTop+62*v,39,800,bigLimit,accent);
     text(sub?sub+' · FINISHER':'FINISHER',left,bodyTop+82*v,12,700,bigLimit);
     recordCategoryHint(ctx,w,h,left,bodyTop+25*v,Math.min(bigLimit,measure(distance,39,800)),44*v);
     hintSection(1,'DISTANCE');endResultSection(ctx);
   }else if(minimal){
     const label=category+' FINISHER',bw=Math.min(width*.9,Math.max(measure(label,11,800)+20*v,measure(name,19,800),dogWidth));
     beginResultSection(ctx,0,w,h,x-bw/2,top,bw,51*v+dogExtra);
     pill(label,x,top,width*.9,align);text(name,x,top+46*v,19,800,nameLimit,color,align);dogLine(top+63*v);hintSection(0,'FINISHER');endResultSection(ctx);
   }else{
     const nw=Math.min(nameLimit,Math.max(measure(name,17,800),dogWidth));
     beginResultSection(ctx,0,w,h,x-nw/2,top,nw,22*v+dogExtra);
     text(name,x,top+17*v,17,800,nameLimit,color,align);dogLine(top+34*v);hintSection(0,'RUNNER');endResultSection(ctx);
     const label=category,bw=Math.min(width*.9,Math.max(measure('FINISHER',34,800,true),measure(label,11,800)+20*v));
     beginResultSection(ctx,1,w,h,x-bw/2,bodyTop+24*v,bw,63*v);
     text('FINISHER',x,bodyTop+50*v,34,800,width,accent,align,true);pill(label,x,bodyTop+57*v,width*.9,align);hintSection(1,'FINISHER');endResultSection(ctx);
   }
   if(timing){
     const ty=minimal?minimalTimingY:ruleY-35*v,tw=bold?bigLimit:Math.min(width*.9,240*v),tx=centered?x-tw/2:left;
     const gap=12*v,columns=timing.pace?2:1,cell=(tw-gap*(columns-1))/columns;
     beginResultSection(ctx,13,w,h,tx,ty,cell,32*v);
     const timingHint=(label,value,cellStart)=>{
       const bw=Math.min(cell,Math.max(measure(label,9,600),measure(value,17,800)));
       recordResultHint(ctx,w,h,statSection(label),label,centered?cellStart+(cell-bw)/2:cellStart,ty,bw,32*v);
     };
     const timeX=centered?tx+cell/2:tx;
     text('FINISH TIME',timeX,ty+9*v,9,600,cell,color,align);
     text(timing.time,timeX,ty+27*v,17,800,cell,color,align);
     timingHint('FINISH TIME',timing.time,tx);
     endResultSection(ctx);
     if(timing.pace){
       beginResultSection(ctx,14,w,h,tx+cell+gap,ty,cell,32*v);
       const paceX=centered?tx+cell+gap+cell/2:tx+cell+gap;
       text('AVERAGE PACE',paceX,ty+9*v,9,600,cell,color,align);
       text(timing.pace,paceX,ty+27*v,17,800,cell,color,align);
       timingHint('AVERAGE PACE',timing.pace,tx+cell+gap);
       endResultSection(ctx);
     }
   }
   const footerTop=footerOptions.showDivider?ruleY:hasRaceName?raceNameY-14*v:eventY-10*v;
   if(footerOptions.showDivider||hasRaceName||hasLocationDate){
     beginResultSection(ctx,FIXED_FOOTER,w,h,left,footerTop,width,Math.max(1,eventY-footerTop+4*v));
     if(footerOptions.showDivider){ctx.fillStyle=color;ctx.globalAlpha=.75;ctx.fillRect(left,ruleY,width,Math.max(1,.5*v));ctx.globalAlpha=1;}
     if(hasRaceName)text(raceName.toUpperCase(),x,raceNameY,13,800,width,color,align);
     if(hasLocationDate)text(raceLocationDate,x,eventY,8,400,inlineCredit&&!centered?width*.55:width,color,align);
     endResultSection(ctx);
   }
   const credit='POWERED BY: PIXHERO APP',creditSize=7,creditWidth=Math.min(width*.44,measure(credit,creditSize,700));
   const [vertical,alignment]=creditOptions.position.split('-');
   const ca=centered&&creditOptions.position==='bottom-right'?'center':alignment;
   let cx=ca==='left'?left:ca==='center'?w/2:w-left,cy=vertical==='top'?left+creditSize*v:vertical==='middle'?h/2+creditSize*v/2:creditY;
   cx+=w*creditOptions.x/100;cy+=h*creditOptions.y/100;
   ctx.save();ctx.textAlign=ca;text(credit,cx,cy,creditSize,700,creditWidth,color,ca);
   ctx.font=font(creditSize,700);ctx.canvas._creditBounds=textAlignmentBounds(ctx,credit,cx,cy,creditWidth,w,h,creditSize*v);ctx.restore();
   if(!manualMap)drawManualRoute?.();
 }
 function drawPhoto(picture,watermark,crop,target=canvas,placement=null,lockRoute=false,enhance=false) {
   if (!picture) return;
   const w = target.width, h = target.height, ctx = target.getContext('2d');
   const source=cropSource(picture.naturalWidth,picture.naturalHeight,crop);
   // Auto is sampled once per uploaded photo; subsequent renders reuse that choice.
   if(availableWatermarkVersions.length)watermark=selectCachedWatermark(picture,crop);
   target._resultBounds=[];target._creditBounds=null;target._routePlacement=null;target._hintStats=[];target._hintCategoryBounds=null;target._hintRouteExtrema=null;target._hintRoutePoints=[];target._hintFaces=photoFaces.get(picture)?.faces?.length?routeFaceBounds(picture,source):[];
   const hasRoute=fields.includeRoute.checked&&routeGeometry;
   const manualRoute=hasRoute&&(isFunRun||sectionTransform(ROUTE_SECTION).baseBounds||lockedRoutePlacement());
   // Always use the original unzoomed photo for the one-time automatic placement.
   const initialSource=hasRoute&&!manualRoute?cropSource(picture.naturalWidth,picture.naturalHeight,{x:.5,y:.5,zoom:1}):null;
   const drawRoute=hasRoute?()=>drawRaceRoute(ctx,w,h,watermark,initialSource?routeFaceBounds(picture,initialSource):[],placement,lockRoute):null;
   if(enhance){ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';}
   ctx.drawImage(picture,source.x,source.y,source.width,source.height,0,0,w,h);
   if(enhance){try{pixHeroSharpen(ctx,Math.min(source.width,source.height),Math.min(w/source.width,h/source.height));}catch{}}
   const landscape=w>h;
   const {baseU,u}=resultsOverlayUnits(w,h,landscape,resultsScales);
   // Keep the original side margins and footer baseline so scaling and position
   // are independent. Stats reflow within the same width as the original layout.
   const left=24*baseU, baseBottom=h-(landscape?18:32)*baseU, width=w-2*left;
   const positionedBottom=resultsOverlayBottom(w,h,landscape,baseBottom,watermark,fields.includeWatermark.checked,resultsPositions,isHelloKitty2026);
   const bottom=positionedBottom+11*(u-baseU)+h*elementsOffsets[landscape?'landscape':'portrait']/100;
   const values=Object.fromEntries(Object.entries(fieldMap).map(([key,inputName])=>[key,fields[inputName].value]));
   // The race's configuration applies to the export as well as the editor.
   // Age group text is only rendered when an enabled age group place has a value.
   const shown=isAia2026?aiaStats(values,fields.aiaGender.value):visiblePhotoStats(values,enabledFields,customFields);
   if(isFunRun){
     drawFunRunResults(ctx,w,h,landscape,baseU,u,left,width,bottom,watermark,fields.resultsLayout.value,manualRoute?drawRoute:null);
     if(!manualRoute)drawRoute?.();
     return;
   }
   if(fields.resultsLayout.value!=='classic'){
     drawCompactResults(ctx,w,h,landscape,baseU,u,left,width,bottom,watermark,values,shown,fields.resultsLayout.value,manualRoute?drawRoute:null);
     if(!manualRoute)drawRoute?.();
     return;
   }
   const name=fields.runner.value.trim().toUpperCase(), chip=fieldEnabled('chipTime')?rawRaceTime(values.chipTime):'';
   const badge=[rankBadge(fieldEnabled('overallRank')?values.overallRank:''),fieldEnabled('distance')?formatBadgeDistance(values.distance):''].filter(Boolean).join(' · ');
   const creditOptions=footerOptions[landscape?'landscape':'portrait'];
   const hasRaceName=footerOptions.showRaceName && !!raceName;
   const hasLocationDate=!!raceLocationDate;
   const alignRaceNameTop=creditOptions.alignRaceNameTop&&hasRaceName&&creditOptions.position==='bottom-right';
   const centerFooter=creditOptions.textAlign==='center';
   const {eventY,raceNameY,ruleY,creditY,inlineCredit}=footerLayout(bottom,u,footerOptions,creditOptions.position,hasLocationDate,hasRaceName,alignRaceNameTop);
   const groupRow=shown.some(([, ,group])=>group?.trim());
   const statsValueY=ruleY-(groupRow?19:7)*u;
   const statsLabelY=statsValueY-19*u;
   const chipY=shown.length?statsLabelY-16*u:ruleY-8*u;
   const dogName=fields.dogName.disabled?'':fields.dogName.value.trim().toUpperCase();
   const dogY=chip?chipY-54*u:chipY;
   const nameY=dogY-(dogName?23*u:0);
   const badgeY=nameY-(name?49:24)*u;
   const band=bottom-badgeY;
   const shade=ctx.createLinearGradient(0,bottom-band-28*u,0,h);
   shade.addColorStop(0,'rgba(6,23,36,0)'); shade.addColorStop(.48,'rgba(6,23,36,.69)'); shade.addColorStop(1,'rgba(6,23,36,.94)');
   ctx.fillStyle=shade; ctx.fillRect(0,bottom-band-28*u,w,h-(bottom-band-28*u));
   if(watermark && fields.includeWatermark.checked){
     const factor=Math.min(w/watermark.naturalWidth,h/watermark.naturalHeight);
     const mw=watermark.naturalWidth*factor,mh=watermark.naturalHeight*factor;
     ctx.drawImage(watermark,(w-mw)/2,(h-mh)/2,mw,mh);
   }
   if(manualRoute)drawRoute();
   const font=size=>size*u+'px "Bebas Neue","Arial Narrow",Arial,sans-serif';
   const line=(value,x,y,size,limit=width,color='#fff')=>{
     ctx.font=font(size); ctx.fillStyle=color; ctx.fillText(value,x,y,limit);
   };
   const textWidth=(text,size)=>{ctx.font=font(size);return ctx.measureText(text).width;};
   const identityWidth=Math.min(width,Math.max(textWidth(badge,15)+20*u,textWidth(name,26)+(isAia2026?42*u:0),dogName?textWidth(dogName,18)+20*u:0));
   beginResultSection(ctx,0,w,h,left,badgeY,identityWidth,Math.max(23*u,(dogName?dogY:nameY)+3*u-badgeY));
   ctx.font=font(15);
   const bw=Math.min(width,ctx.measureText(badge).width+20*u),bh=23*u;
   ctx.fillStyle=DEFAULT_CATEGORY_COLOR;
   if(categoryColor) ctx.fillStyle=categoryColor;
   ctx.beginPath();
   ctx.arc(left+bh/2,badgeY+bh/2,bh/2,Math.PI/2,3*Math.PI/2);
   ctx.arc(left+bw-bh/2,badgeY+bh/2,bh/2,3*Math.PI/2,Math.PI/2);ctx.closePath();ctx.fill();
   line(badge,left+10*u,badgeY+16.5*u,15,bw-20*u,categoryTextColor);
   if(isAia2026 && name && aiaCountryCode(fields.countryCode.value)){
     const flag=aiaFlag(fields.countryCode.value), flagH=18*u;
     if(flag){
       const flagW=Math.min(36*u,flagH*flag.naturalWidth/flag.naturalHeight);
       ctx.drawImage(flag,left,nameY-flagH,flagW,flagH);
       line(name,left+flagW+6*u,nameY,26,Math.max(1,width-flagW-6*u));
     }else{
       const code=aiaCountryCode(fields.countryCode.value);ctx.font=font(13);
       const codeW=ctx.measureText(code).width;
       line(code,left,nameY-3*u,13);line(name,left+codeW+6*u,nameY,26,Math.max(1,width-codeW-6*u));
     }
   }else line(name,left,nameY,26);
   if(dogName){
     drawPaw(ctx,left,dogY-15*u,.82*u);
     line(dogName,left+20*u,dogY,18,Math.max(1,width-20*u));
   }
   endResultSection(ctx);
   const hasStats=!!chip||shown.length>0;
   const statTop=chip?chipY-44*u:statsLabelY-12*u;
   const statBottom=shown.length?statsValueY+(groupRow?15:3)*u:chipY+3*u;
   const statWidth=shown.length>1?width:Math.min(width,Math.max(chip?textWidth(chip,40):0,...shown.map(([label,value,group])=>Math.max(textWidth(label,11),textWidth(value,21),textWidth(group||'',11)))));
   if(hasStats)beginResultSection(ctx,1,w,h,left,statTop,statWidth,statBottom-statTop);
   if(chip){
     line('CHIP TIME',left,chipY-34*u,11);
     line(chip,left,chipY,40);
   }
   if(landscape && shown.length && !isAia2026){
     // Allocate each statistic by its widest line, then distribute the
     // remaining horizontal space as equal gaps between the stat blocks.
     const measure=(text,size)=>{
       ctx.font=font(size);
       return ctx.measureText(text).width;
     };
     const natural=shown.map(([label,value,group])=>Math.max(1,
       measure(label,11),measure(value,21),group?measure(group,11):0));
     const total=natural.reduce((sum,n)=>sum+n,0);
     const minGap=shown.length>1?Math.min(12*u,width/(shown.length*3)):0;
     const scale=Math.min(1,Math.max(0,(width-minGap*(shown.length-1))/total));
     const columns=natural.map(n=>n*scale);
     const gap=shown.length>1?Math.max(0,(width-columns.reduce((sum,n)=>sum+n,0))/(shown.length-1)):0;
     let x=left;
     shown.forEach(([label,value,group],i)=>{
       const limit=Math.max(1,columns[i]);
       line(label,x,statsLabelY,11,limit);
       line(value,x,statsValueY,21,limit);
       if(group) line(group,x,statsValueY+12*u,11,limit);
       x+=columns[i]+gap;
     });
   }else if(shown.length){
     // Portrait: measure the actual width of each block, including age group.
     // Keep equal clear gaps and shrink only the small statistics if necessary.
     const measure=(text,size)=>{
       ctx.font=font(size);
       return ctx.measureText(text).width;
     };
     const natural=shown.map(([label,value,group])=>Math.max(1,
       measure(label,11),measure(value,21),group?measure(group,11):0));
     const total=natural.reduce((sum,n)=>sum+n,0);
     const minGap=shown.length>1?Math.min(14*u,width/(shown.length*3)):0;
     const scale=Math.min(1,(width-minGap*(shown.length-1))/total);
     const columns=natural.map(n=>n*scale);
     const gap=shown.length>1?Math.max(0,(width-columns.reduce((sum,n)=>sum+n,0))/(shown.length-1)):0;
     let x=left;
     shown.forEach(([label,value,group],i)=>{
       const limit=Math.max(.01,columns[i]);
       line(label,x,statsLabelY,11*scale,limit);
       line(value,x,statsValueY,21*scale,limit);
       if(group) line(group,x,statsValueY+12*u,11*scale,limit);
       x+=columns[i]+gap;
     });
   }
   if(hasStats)endResultSection(ctx);
   const credit='POWERED BY: PIXHERO APP', creditSize=10;
   ctx.font=font(creditSize);
   const creditWidth=Math.min(ctx.measureText(credit).width,(inlineCredit||alignRaceNameTop)?width*.44:width);
   const raceNameLimit=alignRaceNameTop?Math.max(1,width-creditWidth-12*u):width;
   const eventWidth=inlineCredit?Math.max(1,width-creditWidth-12*u):width;
   const footerTop=footerOptions.showDivider?ruleY:hasRaceName?raceNameY-19*u:eventY-11*u;
   const footerWidth=footerOptions.showDivider||centerFooter||alignRaceNameTop?width:Math.max(hasRaceName?Math.min(width,textWidth(raceName,19)):0,hasLocationDate?Math.min(eventWidth,textWidth(raceLocationDate,10)):0);
   const hasFooter=footerOptions.showDivider||hasRaceName||hasLocationDate;
   if(hasFooter)beginResultSection(ctx,FIXED_FOOTER,w,h,left,footerTop,footerWidth,Math.max(1,(hasLocationDate?eventY:hasRaceName?raceNameY:ruleY)+3*u-footerTop));
   if(footerOptions.showDivider){ctx.fillStyle='rgba(255,255,255,.8)';ctx.fillRect(left,ruleY,width,Math.max(1,u));}
   ctx.save();
   if(centerFooter)ctx.textAlign='center';
   if(hasRaceName) line(raceName,centerFooter?w/2:left,raceNameY,19,raceNameLimit);
   if(hasLocationDate) line(raceLocationDate,centerFooter?w/2:left,eventY,10,eventWidth);
   ctx.restore();
   if(hasFooter)endResultSection(ctx);
   const [vertical,align]=creditOptions.position.split('-');
   let creditX=align==='left'?left:align==='center'?w/2:w-left;
   let creditBaseline=vertical==='top'?left+creditSize*u:vertical==='middle'?h/2+creditSize*u/2:creditY;
   if(alignRaceNameTop)creditBaseline=footerCreditTopBaseline(ctx,raceName,font(19),credit,font(creditSize),raceNameY,19*u,creditSize*u);
   // Optional fine positioning, relative to the chosen anchor, in photo percentages.
   creditX+=w*creditOptions.x/100;
   creditBaseline+=h*creditOptions.y/100;
   // Keep a manually offset credit within the output image.
   if(creditOptions.x!==0){const before=align==='left'?0:align==='center'?creditWidth/2:creditWidth;creditX=Math.max(before,Math.min(w-creditWidth+before,creditX));}
   if(creditOptions.y!==0) creditBaseline=Math.max(creditSize*u,Math.min(h-2*u,creditBaseline));
   ctx.save();
   ctx.textAlign=align;
   line(credit,creditX,creditBaseline,creditSize,creditWidth);
   if(ctx.canvas._resultBounds)ctx.canvas._creditBounds=textAlignmentBounds(ctx,credit,creditX,creditBaseline,creditWidth,w,h,creditSize*u);
   ctx.restore();
   if(!manualRoute)drawRoute?.();
 }
 function normalizedKey(text) {
  return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .trim().toLowerCase().replace(/\s+/g,' ');
}
function resultPath(value) {
  let path=value.trim();
  if (/^https?:\/\//i.test(path)) {
    const link=new URL(path);
    if (!['raw.githubusercontent.com','github.com'].includes(link.hostname)) throw Error('Use the CSV filename or a GitHub file link from cncreativesph/races.');
    path=link.pathname;
  }
  try {path=decodeURIComponent(path);} catch {}
  path=path.replace(/^\/+/,'').replace(/^(?:cncreativesph\/)?races\/(?:(?:blob|tree|raw)\/)?(?:refs\/heads\/)?main\//i,'').replace(/^Results\//i,'');
  if(!/\.csv$/i.test(path)||path.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('Check resultsCsv in photogs.json. It must point to a CSV file inside Results.');
  return 'Results/'+path.split('/').map(encodeURIComponent).join('/');
}
async function fetchResults(value,signal,aia=isAia2026) {
  const path=resultPath(value);
  const sources=['https://raw.githubusercontent.com/cncreativesph/races/main/','https://cdn.jsdelivr.net/gh/cncreativesph/races@main/'];
  const failures=[];
  for(const base of sources){
    let response,buffer;
    try{
      response=await fetch(base+path,{signal});
      if(response.ok)buffer=await response.arrayBuffer();
    }catch(error){
      if(signal.aborted)throw error;
      failures.push('network');continue;
    }
    if(!response.ok){failures.push(String(response.status));continue;}
    const bytes=new Uint8Array(buffer);
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    const data=new TextDecoder(encoding).decode(bytes);
    if(/^\s*(?:<!doctype html|<html)/i.test(data)){failures.push('HTML');continue;}
    return parseRaceCsv(data,aia);
  }
  if(failures.every(x=>x==='404'))throw Error('File not found: '+decodeURIComponent(path)+'. Check the exact filename and capitalization in GitHub.');
  throw Error('Could not download '+decodeURIComponent(path)+' (GitHub: '+failures[0]+', backup: '+failures[1]+').');
}
function parseRaceCsv(text,aia=false) {
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
  const aliases={
    runner:'name|full name|runner|runner name|athlete|athlete name|participant|participant name|competitor name',
    first:'first|first name|given name|forename',last:'last|last name|family name|surname',
    bib:'bib|bib no|bib number|race bib|race number|race no|runner number|start number|dorsal',
    distance:'distance|race distance|category|race category|event distance|distance category',
    rank:'overall place|overall rank|overall position|overall|rank overall|place overall|position overall|place|rank|position|pos',
    chip:'chip time|net time|chip|net|net finish time|chip finish time|time net|time chip',
    gun:'gun time|gun|gross time|clock time|official gun time|time gun|gross finish time',
    genderPlace:'gender place|gender rank|gender position|sex rank|sex place|place gender|rank gender|gender pos|gender pl',
    ageGroup:'age group|age category|age division|age bracket|age grp|ag',
    agePlace:'age group place|age group rank|age group position|division rank|division place|ag place|ag rank|ag pos|age rank|age place',
    pace:'overall pace|average pace|avg pace|pace|pace per km|pace min km',
    dogName:'dog name|name of dog|dogs name|name of the dog|pet name|name of pet|pets name|dog|dog full name|dog participant name'};
  function key(value){return normalizedKey(value).replace(/\([^)]*\)|\[[^\]]*\]/g,'').replace(/[^a-z0-9]/g,'');}
  if(aia)aliases.representing='representing|country|country code|nationality|nation';
  const names=new Map();
  for(const [field,list] of Object.entries(aliases))for(const label of list.split('|'))names.set(key(label),field);
  function splitRecord(line,sep){
    let cell='',quoted=false,closed=false;
    const cells=[];
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(quoted){
        if(c!=='"'){cell+=c;continue;}
        if(line[i+1]==='"'){cell+='"';i++;continue;}
        if(/^\s*$/.test(line.slice(i+1).split(sep,1)[0])){quoted=false;closed=true;continue;}
        cell+=c;
      }else if(c===sep){cells.push(cell.trim());cell='';closed=false;}
      else if(c==='"'&&!cell.trim()&&!closed){cell='';quoted=true;}
      else cell+=c;
    }
    cells.push(cell.trim());
    return {cells,quoted};
  }
  const directive=lines.find(l=>/^sep=[,;\t|]$/i.test(l));
  const separators=directive?[directive.slice(4)]:[',',';','\t','|'];
  let best;
  for(let i=0;i<Math.min(lines.length,80);i++){
    for(const sep of separators){
      const {cells,quoted}=splitRecord(lines[i],sep);
      if(quoted||cells.length<2)continue;
      const map={};
      cells.forEach((v,j)=>{const k=key(v),field=aia && /^age\s*group\s*\(\s*place\s*\)$/i.test(v.trim())?'agePlace':aia && /^gender\s*\(\s*place\s*\)$/i.test(v.trim())?'genderPlace':names.get(k);if(field && map[field]===undefined)map[field]=j;if(['category','racecategory','distancecategory','eventcategory','resultcategory'].includes(k)&&map.resultCategory===undefined)map.resultCategory=j;});
      if(map.runner===undefined && (map.first===undefined||map.last===undefined))continue;
      const score=Object.keys(map).length;
      if(!best||score>best.score)best={map,sep,i,width:cells.length,score};
    }
  }
  if(!best)throw Error('CSV downloaded. Could not identify a full name or first and last name in the header.');
  const {map,sep,width}=best, rows=[];
  rows.skipped=0;
  function usable(cells){return cells.length===width && Boolean(cells[map.bib]||cells[map.runner]||cells[map.first]||cells[map.last]);}
  for(let i=best.i+1;i<lines.length;i++){
    if(!lines[i].trim())continue;
    let record=lines[i], parsed=splitRecord(record,sep),end=i;
    if(parsed.quoted){
      for(let j=i+1;j<Math.min(lines.length,i+12);j++){
        const next=splitRecord(lines[j],sep);
        if(!next.quoted && usable(next.cells))break;
        record+='\n'+lines[j];
        parsed=splitRecord(record,sep);
        if(!parsed.quoted){end=j;break;}
      }
    }
    if(parsed.quoted||!usable(parsed.cells)){rows.skipped++;continue;}
    i=end;
    const row={};
    for(const field of Object.keys(aliases))row[field]=parsed.cells[map[field]]||'';
    row.resultCategory=parsed.cells[map.resultCategory]||'';
    // Correct extreme imported timing discrepancies before displaying results.
    const gunSeconds=parseFunRunTime(row.gun), chipSeconds=parseFunRunTime(row.chip);
    if(gunSeconds!==null&&chipSeconds!==null){
      const higher=Math.max(gunSeconds,chipSeconds), lower=Math.min(gunSeconds,chipSeconds);
      if(lower<300&&lower<higher*0.1){
        const corrected=gunSeconds>=chipSeconds?row.gun:row.chip;
        row.gun=row.chip=corrected;
        row.pace=''; // Recalculate pace from the corrected timing.
      }
    }
    if(!row.runner)row.runner=[row.first,row.last].filter(Boolean).join(' ');
    if(aia){
      const bibMatch=row.runner.match(/\s*\(\s*#\s*(\d+)\s*\)\s*$/);
      if(bibMatch){row.bib=row.bib||bibMatch[1];row.runner=row.runner.slice(0,bibMatch.index).trim();}
      const gender=aiaCombined(row.genderPlace), age=aiaCombined(row.agePlace);
      row.genderPlace=gender.rank;row.aiaGender=gender.label;
      row.agePlace=age.rank;row.ageGroup=age.label||row.ageGroup;
      row.representing=aiaCountryCode(row.representing);
    }
    if((row.bib&&names.get(key(row.bib))==='bib')||(row.runner&&names.get(key(row.runner))==='runner'))continue;
    rows.push(row);
  }
  if(!rows.length)throw Error('CSV header found, but no usable runner rows followed it.');
  return rows;
}
function nameKey(value) {
  const parts=value.split(',');
  return normalizedKey(parts.length===2?parts[1]+' '+parts[0]:value);
}
function matchingRows(rows,query){
  const name=nameKey(query);
  return name ? rows.filter(r=>r.runner && nameKey(r.runner)===name) : [];
}
function placement(value){
  return /^\d[\d,]*(?:st|nd|rd|th)?(?:\s*\/\s*[\d,]+)?$/i.test(value)?value:'';
}
 const lookup=form.querySelector('[data-lookup]'), find=lookup.querySelector('[data-find]');
 const feedback=lookup.querySelector('[data-feedback]'), matches=lookup.querySelector('[data-matches]');
 let csvFile='', requireInitialName=false, loadedRows=null, lookupVersion=0, request, matchedCollection=null;
 // Record the search field's name, not the CSV's spelling or the editable name below.
 // Shared read-only official result lookup for E-Certificates.
 window.pixheroCertificateResults=Object.freeze({
   lookup:async (csv,query,signal)=>matchingRows(await fetchResults(csv,signal,false),query),
   validTime:value=>parseFunRunTime(value)!==null,
   collect: data=>sendFinisher({...data,email:data.email.trim().toLowerCase()})
 });
 function startMatchedCollection(query,email,found){
   const categories=[...new Set(found.map(row=>row.distance||''))];
   const data={full_name:query,email,race_name:raceLabel,category:categories.length===1?categories[0].trim():''};
   const entry={data,promise:null};
   matchedCollection=entry;
   entry.promise=collectFinisher(data).then(()=>true,()=>false);
   return entry;
 }
 function stopLookup(){
   lookupVersion++;request?.abort();request=null;matchedCollection=null;updateControls();
   matches.replaceChildren();feedback.textContent='';
 }
 // Regular race pace fallback; keep supplied CSV pace and manual edits intact.
 function regularRaceDistanceKm(value){
   const raw=normalizeNumericCategory(value);
   const match=raw.match(/^(\d+(?:[.,]\d+)?)\s*(?:KILOMETERS?|KM|K)(?=$|[^A-Z])/i);
   if(match){const km=Number(match[1].replace(',','.'));return km===21?21.0975:km===42?42.195:km>0?km:null;}
   // MyRunTime Pinoy Fitness wave labels omit the distance.
   if(/\bPinoy Fitness\b/i.test(raceName)&&/^(?:SUB1\s+(?:Elite|Competitor)|SUB2(?::30)?|Open Wave)$/i.test(raw)){
     if(/\b10K(?:M)?\b/i.test(raceName))return 10;
     if(/\b21K(?:M)?\b/i.test(raceName))return 21.0975;
   }
   return null;
 }
 function calculatedRacePace(distance,chip,gun){
   const km=regularRaceDistanceKm(distance);
   const seconds=parseFunRunTime(chip)??parseFunRunTime(gun);
   if(!km||seconds===null)return '';
   const pace=Math.round(seconds/km);
   return pace>0&&Number.isFinite(pace)?String(Math.floor(pace/60)).padStart(2,'0')+':'+String(pace%60).padStart(2,'0')+'/km':'';
 }
 let autoRacePace=true;
 function syncRegularRacePace(){
   if(!isFunRun&&fieldEnabled('averagePace')&&autoRacePace){
     fields.pace.value=calculatedRacePace(fields.distance.value,fields.chip.value,fields.gun.value);
   }
 }
 function fillResult(row){
   fields.runner.value=row.runner||'';
   if(isAia2026){fields.countryCode.value=row.representing||'';fields.aiaGender.value=row.aiaGender||'';aiaFlag(fields.countryCode.value);}
   for(const key of enabledFields){
     const inputName=fieldMap[key];
     fields[inputName].value=['chip','gun'].includes(inputName)?rawRaceTime(row[inputName]):['rank','genderPlace','agePlace'].includes(inputName)?placement(row[inputName]):(row[inputName]||'');
   }
   if(!isFunRun)fields.distance.value=normalizeNumericCategory(fields.distance.value);
   autoRacePace=!String(row.pace||'').trim();
   if(autoRacePace&&!isFunRun&&fieldEnabled('averagePace'))fields.pace.value=calculatedRacePace(row.distance,row.chip,row.gun);
   selectedDogCategory=row.resultCategory||row.distance||'';
   selectedDistance=fields.distance.value.trim();
   syncDogField();
   fields.dogName.value=fields.dogName.disabled?'':(row.dogName||'');
   matches.replaceChildren();
   const invalid=['rank','genderPlace','agePlace'].some(k=>!fields[k].disabled&&row[k]&&!placement(row[k]));
   feedback.textContent=invalid?'Result added. Check the blank placement field before saving.':'Result added. You can edit the fields below.';
   render(); updateControls();
 }
 async function searchResults(){
   stopLookup();
   if(!validEmail()){fields.email.reportValidity();return;}
   const query=fields.lookupQuery.value.trim();
   if((csvFile || requireInitialName) && !query){feedback.textContent='Enter a full name.';fields.lookupQuery.focus();return;}
   if(!csvFile){
     if(requireInitialName) fields.runner.value=query;
     photoEditor.hidden=false;
     syncCompactUi();
     render();
     updateControls();
     return;
   }
   const email=fields.email.value.trim();
   const version=lookupVersion;
   find.disabled=true;feedback.textContent='Finding your result…';
   try{
     if(!loadedRows){
       request=new AbortController();
       const rows=await fetchResults(csvFile,request.signal);
       if(version!==lookupVersion)return;
       loadedRows=rows;
     }
     const found=matchingRows(loadedRows,query);
     if(found.length) startMatchedCollection(query,email,found);
     if(found.length===1){fillResult(found[0]);return;}
     feedback.textContent=found.length?'Multiple matches. Select your result below.':('No match found. Check your full name or enter your result manually.'+(loadedRows.skipped?' Skipped '+loadedRows.skipped+' incomplete or differently sized row(s).':''));
     found.forEach(row=>{
       const btn=document.createElement('button');btn.type='button';
       btn.textContent=[row.runner,row.bib?'Bib '+row.bib:'',row.distance,row.chip].filter(Boolean).join(' · ');
       btn.onclick=()=>fillResult(row);matches.appendChild(btn);
     });
   }catch(error){if(version===lookupVersion)feedback.textContent='Unable to load results. Please try again or enter your results manually.';}
   finally{if(version===lookupVersion){request=null;photoEditor.hidden=false;updateControls();}}
 }
 // One device-local identity history for every race and every PixHero lookup popup.
 const RECENT_KEY='pixhero.finisher.recent.v1',RECENT_LIMIT=4;
 let recentCache={names:[],emails:[]}, recentStorageUnavailable=false;
 function normalizeRecent(key,values){
   const unique=new Set(),list=[];
   for(const raw of Array.isArray(values)?values:[]){
     if(typeof raw!=='string')continue;
     const value=raw.trim(),fold=value.toLowerCase();
     const valid=key==='emails'?value.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value):value.length<=90&&/\p{L}/u.test(value);
     if(!valid||unique.has(fold))continue;
     unique.add(fold);list.push(value);if(list.length===RECENT_LIMIT)break;
   }
   return list;
 }
 function refreshRecent(){
   if(recentStorageUnavailable)return;
   try{
     const data=JSON.parse(localStorage.getItem(RECENT_KEY)||'{}')||{};
     recentCache={names:normalizeRecent('names',data.names),emails:normalizeRecent('emails',data.emails)};
   }catch{recentStorageUnavailable=true;}
 }
 function getRecent(key){refreshRecent();return [...(recentCache[key]||[])];}
 function rememberRecent(input,key){
   if(!input||!['names','emails'].includes(key))return;
   const value=String(input.value||'').trim();
   if(!normalizeRecent(key,[value]).length||(key==='emails'&&input.validity&&!input.validity.valid))return;
   refreshRecent();
   recentCache[key]=normalizeRecent(key,[value,...recentCache[key]]);
   if(!recentStorageUnavailable){try{localStorage.setItem(RECENT_KEY,JSON.stringify(recentCache));}catch{recentStorageUnavailable=true;}}
 }
 const recentPanels=[];
 function hideRecentSuggestions(){recentPanels.forEach(panel=>panel.hidden=true);}
 function attachRecent(input,key){
   if(!input||input.dataset.pixheroRecentAttached)return;
   input.dataset.pixheroRecentAttached='1';
   const panel=document.createElement('div');panel.className='finisher-recent';panel.hidden=true;panel.setAttribute('role','group');panel.setAttribute('aria-label',key==='names'?'Saved name suggestions':'Saved email suggestions');input.insertAdjacentElement('afterend',panel);recentPanels.push(panel);
   function show(){
     hideRecentSuggestions();panel.replaceChildren();
     if(document.activeElement!==input||input.disabled)return;
     const query=input.value.trim().toLowerCase();
     const matches=getRecent(key).filter(v=>v.toLowerCase()!==query&&(!query||v.toLowerCase().includes(query))).sort((a,b)=>Number(b.toLowerCase().startsWith(query))-Number(a.toLowerCase().startsWith(query))).slice(0,RECENT_LIMIT);
     if(!matches.length)return;
     for(const value of matches){const btn=document.createElement('button');btn.type='button';btn.textContent=value;btn.addEventListener('pointerdown',e=>e.preventDefault());btn.onclick=()=>{input.value=value;rememberRecent(input,key);hideRecentSuggestions();input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));hideRecentSuggestions();};panel.append(btn);}
     panel.hidden=false;
   }
   input.addEventListener('focus',show);input.addEventListener('input',show);
   input.addEventListener('change',()=>rememberRecent(input,key));
   input.addEventListener('blur',()=>{rememberRecent(input,key);setTimeout(()=>{if(!panel.contains(document.activeElement)&&document.activeElement!==input)panel.hidden=true;},120);});
   panel.addEventListener('focusout',()=>{setTimeout(()=>{if(!panel.contains(document.activeElement)&&document.activeElement!==input)panel.hidden=true;},120);});
   const dismiss=e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();e.stopPropagation();panel.hidden=true;input.focus({preventScroll:true});panel.hidden=true;}};
   input.addEventListener('keydown',dismiss);panel.addEventListener('keydown',dismiss);
   input.closest('dialog')?.addEventListener('close',()=>{panel.hidden=true;panel.replaceChildren();});
 }
 window.pixheroIdentityHistory=Object.freeze({get:getRecent,remember:rememberRecent,attach:attachRecent,hide:hideRecentSuggestions});
 attachRecent(fields.lookupQuery,'names');attachRecent(fields.runner,'names');attachRecent(fields.email,'emails');
 find.onclick=()=>{rememberRecent(fields.email,'emails');if(!fields.lookupQuery.closest('label').hidden)rememberRecent(fields.lookupQuery,'names');hideRecentSuggestions();return searchResults();};
 fields.lookupQuery.addEventListener('input',stopLookup);
 fields.email.addEventListener('input',stopLookup);
 fields.lookupQuery.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();find.click();}});
 dialog.addEventListener('close',()=>{stopLookup();loadedRows=null;csvFile='';requireInitialName=false;fields.lookupQuery.required=false;});
 // Temporary browser test access (desktop and mobile). Set to false to restore the download prompt.
 const ALLOW_BROWSER_PERSONALIZATION_TEST = false;
 window.canAccessFinisherPersonalization = () => {
    const root = document.documentElement;
    return !isAndroidPersonalizationRestricted() &&
      (root.classList.contains('pixhero-app-mode') || ALLOW_BROWSER_PERSONALIZATION_TEST);
 };
 window.openFinisherEditor = (name,date,organizer,resultsCsv,appearance={}) => {
    if (!window.canAccessFinisherPersonalization()) {
      window.openFinisherAppPrompt();
      return;
    }
   stopLookup();loadedRows=null;autoRacePace=true;
   isFunRun=String(appearance.personalizationMode||'').trim().toLowerCase()==='fun-run';
   csvFile=!isFunRun&&typeof resultsCsv==='string'?resultsCsv.trim():'';
   requireInitialName=true;
   editorSession++; submitting=false; collectedRaceEntries=new Map();
   lookup.hidden=false;
   lookup.querySelector('[data-query-label]').hidden=!csvFile&&!requireInitialName;
   fields.lookupQuery.required=!!csvFile||requireInitialName;
   find.hidden=false;
   find.textContent=csvFile?'Find my result':'Continue';
   photoEditor.hidden=true;
   updateControls();
   isRunrio=typeof organizer==='string' && organizer.trim().toUpperCase()==='RUNRIO';
   fields.includeWatermark.checked=true;
   resetWatermarkCache(true);
   categoryColor=typeof appearance.categoryColor==='string' && appearance.categoryColor.trim() ? appearance.categoryColor.trim() : DEFAULT_CATEGORY_COLOR;
   categoryTextColor=resolveCategoryTextColor(appearance.categoryTextColor);
   panelBadgeColor=validRouteColor(appearance.categoryColor)||'#FF0000';
   cancelRouteLoad();routeFiles=routeMap(appearance.routeGpx);routeColors=routeMap(appearance.routeColors);routeColorOverride=appearance.routeColor;
   fields.includeRoute.checked=true;fields.routeColor.value=defaultRouteColor();fields.routeThickness.value='3';fields.routeOpacity.value='100';
   watermarkFiles={watermarkPortrait:appearance.watermarkPortrait,watermarkLandscape:appearance.watermarkLandscape,watermarkPortraitDark:appearance.watermarkPortraitDark,watermarkLandscapeDark:appearance.watermarkLandscapeDark,watermarkPortraitWhite:appearance.watermarkPortraitWhite,watermarkLandscapeWhite:appearance.watermarkLandscapeWhite};
   const sharedWatermarkPosition=normalizeWatermarkPosition(appearance.watermarkPosition)||'upper-right';
   watermarkPositions={portrait:normalizeWatermarkPosition(appearance.watermarkPositionPortrait)||sharedWatermarkPosition,landscape:normalizeWatermarkPosition(appearance.watermarkPositionLandscape)||sharedWatermarkPosition};
   const sharedWatermarkEdge=normalizeWatermarkEdge(appearance.watermarkToggleEdge)||'left';
   watermarkToggleEdges={portrait:normalizeWatermarkEdge(appearance.watermarkToggleEdgePortrait)||sharedWatermarkEdge,landscape:normalizeWatermarkEdge(appearance.watermarkToggleEdgeLandscape)||sharedWatermarkEdge};
   isAia2026=isAiaRace(name,date);
   const layoutChoices=isFunRun
     ? [['Distance Focus','fun-bold'],['Minimalist','fun-minimal'],['Finisher Focus','fun-celebrate']]
     : [['Classic','classic'],['Vertical Stack','compact-stack'],['Two Columns','compact-grid'],...(!isAia2026 && resolveFinisherFields(appearance.finisherFields,isRunrio).filter(key=>key!=='distance' && key!=='ageGroup').length>=5?[['Three Columns','compact-horizontal']]:[]),...(!isAia2026?[['Finisher Card','finisher-card'],['Performance Bar','performance-bar']]:[])];
   fields.resultsLayout.replaceChildren(...layoutChoices.map(([label,value])=>new Option(label,value)));

   isHelloKitty2026=isHelloKittyRace2026(name,date);
   resultsPositions={portrait:parseResultsPosition(appearance.resultsPositionPortrait),landscape:parseResultsPosition(appearance.resultsPositionLandscape)};
   resultsScales={portrait:parseResultsScale(appearance.resultsScalePortrait),landscape:parseResultsScale(appearance.resultsScaleLandscape)};
   elementsOffsets={portrait:parseResultsPosition(appearance.elementsOffsetYPortrait)??0,landscape:parseResultsPosition(appearance.elementsOffsetYLandscape)??0};
   footerOptions=resolveFooterOptions(appearance);
   if(fields.compactTextColor)fields.compactTextColor.value='white';
   if(fields.compactGradientDirection)fields.compactGradientDirection.value='bottom-top';
   if(fields.compactGradientOpacity)fields.compactGradientOpacity.value='35';
   for(const input of [fields.countryCode,fields.aiaGender]){input.value='';input.disabled=!isAia2026;input.closest('label').hidden=!isAia2026;}
   fields.aiaGender.closest('label').style.order=isAia2026?'4':'';
   const queryLabel=lookup.querySelector('[data-query-label]');
   queryLabel.firstChild.textContent='Full name *';
   fields.lookupQuery.placeholder='Enter the full name you used upon registration';
   configureFinisherFields(isFunRun?['distance']:isAia2026?AIA_FIELDS:appearance.finisherFields);
   const funCategory=fields.funRunCategory;
   funCategory.closest('label').hidden=!isFunRun;
   funCategory.disabled=!isFunRun;funCategory.required=isFunRun;
   fields.distance.closest('label').hidden=isFunRun||!fieldEnabled('distance');
   const categories=Array.isArray(appearance.funRunCategories)?appearance.funRunCategories:Object.keys(appearance.routeGpx||{});
   funCategory.replaceChildren(new Option('Select your race category',''),...Array.from(new Set(categories.filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim()))).map(v=>new Option(v,v)));
   funCategory.value='';if(isFunRun)fields.distance.value='';
   for(const input of [fields.funRunTime,fields.funRunPace]){
     input.value='';input.disabled=!isFunRun||input===fields.funRunPace;input.closest('label').hidden=!isFunRun;
   }
   syncFunRunTiming();
   selectedDogCategory=selectedDistance=''; fields.dogName.value=''; syncDogField();
   fields.resultsLayout.value=isFunRun?'fun-bold':'classic';lastResultsLayout=fields.resultsLayout.value;resultTransforms={};syncCompactUi();
   if(document.fonts){
     document.fonts.load('20px "Bebas Neue"').then(()=>{if(dialog.open)render(true);}).catch(()=>{});
     Promise.all([400,700,800].map(weight=>document.fonts.load(weight+' 20px "Inter"'))).then(()=>{if(dialog.open&&fields.resultsLayout.value!=='classic')render(true);}).catch(()=>{});
   }
   raceLabel=[name,date].filter(Boolean).join('  ·  ');
   raceName=String(name||'Race').trim();
   raceLocation=footerOptions.showLocation?String(appearance.location||'').trim():'';
   raceDate=footerOptions.showDate?String(date||'').trim():'';
   raceLocationDate=[raceLocation,raceDate].filter(Boolean).join(' - ');
   form.querySelector('[data-event]').textContent=raceLabel;
   dialog.showModal(); dialog.scrollTop=0;
 };
 form.querySelector('[data-close]').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{
   editorSession++; submitting=false; collectedRaceEntries=new Map(); selectedPhotos=[]; cropPositions=[]; cropFocusIndex=null; selectionNote='';
   cancelRouteLoad();routeFiles={};routeColors={};routeColorOverride='';
   isFunRun=false;form.reset();lastResultsLayout=fields.resultsLayout.value;photoEditor.hidden=true;syncCompactUi();hideRecentSuggestions();
   selectedDogCategory=selectedDistance=''; syncDogField();
   resetWatermarkCache();
   status.textContent='';clearPreview();canvas.width=1;canvas.height=1;
 });
 fields.photo.onchange=()=>{
   const files=Array.from(fields.photo.files||[]);
   clearPreview();
   selectedPhotos=files.slice(0,MAX_PHOTOS);
   photoHintStates.clear();
   cropPositions=selectedPhotos.map(()=>({x:.5,y:.5,zoom:1}));cropFocusIndex=null;
   selectionNote=files.length>MAX_PHOTOS?'Only the first photo was selected.':'';
   resetWatermarkCache(true);
   status.textContent='';render();updateControls();
 };
 form.addEventListener('input',e=>{
   if(e.target===fields.photo)return;
   if(e.target===fields.includeWatermark)syncWatermarkOption();
   if(e.target===fields.resultsLayout){resetOnLayoutChange();return;}
   if(e.target===fields.funRunCategory&&isFunRun){fields.distance.value=fields.funRunCategory.value;selectedDogCategory=selectedDistance='';syncDogField();syncFunRunTiming();}
   if(e.target===fields.funRunTime&&isFunRun)syncFunRunTiming();
   if(!isFunRun&&e.target===fields.pace)autoRacePace=false;
   if(!isFunRun&&[fields.distance,fields.chip,fields.gun].includes(e.target))syncRegularRacePace();
   if(e.target===fields.distance){selectedDogCategory=selectedDistance='';syncDogField();}
   render();updateControls();
 });
 fields.funRunCategory.addEventListener('change',()=>{if(isFunRun){fields.distance.value=fields.funRunCategory.value;syncDogField();syncFunRunTiming();render();}});
 fields.distance.addEventListener('change',()=>{if(!isFunRun){fields.distance.value=normalizeNumericCategory(fields.distance.value);syncRegularRacePace();}syncDogField();render();});
 fields.rank.addEventListener('change',()=>render());
 fields.resultsLayout.addEventListener('change',resetOnLayoutChange);
 fields.compactTextColor?.addEventListener('change',()=>{syncCompactUi();render();});
 fields.compactGradientDirection?.addEventListener('change',()=>{syncCompactUi();render();});
 fields.compactGradientOpacity?.addEventListener('input',()=>{syncCompactUi();render();});
 fields.includeWatermark.addEventListener('change',()=>{syncWatermarkOption();render();});
 fields.includeRoute.addEventListener('change',()=>{
   if(!fields.includeRoute.checked){gallery.querySelectorAll('.finisher-photo-item').forEach(item=>{item._exitMapMode?.();item._selectedSections?.delete(ROUTE_SECTION);});}
   syncCompactUi();render(true);
 });
 fields.routeColor.addEventListener('change',()=>render());
 async function collectAfterSave(){
   if(submitting)return;
   rememberRecent(fields.runner,'names');rememberRecent(fields.email,'emails');
   const session=editorSession,matched=matchedCollection;
   const data=matched?{...matched.data,category:matched.data.category||fields.distance.value.trim()}:{full_name:fields.runner.value.trim(),email:fields.email.value.trim(),race_name:raceLabel,category:fields.distance.value.trim()};
   submitting=true;
   try {
     if(matched){
       if(!(await matched.promise)){
         matched.promise=collectFinisher(data).then(()=>true,()=>false);
         if(!(await matched.promise))throw Error('Collection failed');
       }
     }else await collectFinisher(data);
   }catch { /* A network error must not prevent local saving. A later tap retries. */ }
   finally {if(session===editorSession)submitting=false;}
 }
 form.onsubmit=e=>{e.preventDefault();};
 // Delegate long-press collection to every generated preview, without
 // cancelling the native iOS context menu. Existing D1 deduplication applies.
 let pressX=0,pressY=0;
 function cancelPress(){clearTimeout(pressTimer);pressTimer=0;}
 function recordPress(){if((iosDevice||androidDevice)&&!previewDirty&&!activeCrop&&!resultsEditing()&&!preview.hidden&&validEmail()&&fields.runner.value.trim())void collectAfterSave();}
 gallery.addEventListener('touchstart',e=>{
   if(!(iosDevice||androidDevice)||!e.target.closest('[data-photo-image]')||e.touches.length!==1)return;
   cancelPress();pressX=e.touches[0].clientX;pressY=e.touches[0].clientY;
   pressTimer=setTimeout(recordPress,550);
 },{passive:true});
 gallery.addEventListener('touchmove',e=>{
   if(e.touches.length!==1||Math.hypot(e.touches[0].clientX-pressX,e.touches[0].clientY-pressY)>12)cancelPress();
 },{passive:true});
 for(const event of ['touchend','touchcancel'])gallery.addEventListener(event,cancelPress,{passive:true});
 gallery.addEventListener('contextmenu',e=>{if(activeCrop||resultsEditing()){e.preventDefault();return;}if(e.target.closest('[data-photo-image]'))recordPress();});


})();
