const ORIGIN='https://cncreatives.com',PATH='/api/pixhero-export-save';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const layouts=Object.freeze({video_recap:['standard'],photo_recap:['photo_edition','minimalist'],race_expenses:['individual','combined'],summary_poster:['retro','bib','itinerary','editorial']});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function session(request,env){
 const token=/(?:^|;\s*)__Host-pixhero_runner_session=([a-f0-9]{64})(?:;|$)/i.exec(request.headers.get('Cookie')||'')?.[1];
 if(!token)return null;
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(v=>v.toString(16).padStart(2,'0')).join('');
 return env.DB.prepare('SELECT p.profile_id,p.email,p.full_name FROM runner_profile_sessions s JOIN runner_profiles p ON p.profile_id=s.profile_id WHERE s.session_id=? AND s.expires_at>?').bind(hash,Math.floor(Date.now()/1000)).first();
}
async function smallJson(request){
 const reader=request.body?.getReader();if(!reader)throw Error('Missing body');const chunks=[];let bytes=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();throw Error('Request too large')}chunks.push(value)}}
 finally{reader.releaseLock()}
 const data=new Uint8Array(bytes);let cursor=0;for(const chunk of chunks){data.set(chunk,cursor);cursor+=chunk.byteLength}return JSON.parse(new TextDecoder().decode(data));
}
export default {async fetch(request,env){
 if(new URL(request.url).pathname!==PATH)return json({ok:false},404);
 if(request.method!=='POST')return json({ok:false},405);
 if(request.headers.get('Origin')!==ORIGIN)return json({ok:false},403);
 try{
  const profile=await session(request,env);if(!profile)return json({ok:false,error:'Login required'},401);
  const d=await smallJson(request).catch(()=>null);
  if(!d||d.profile_id!==profile.profile_id||typeof d.event_id!=='string'||!uuid.test(d.event_id)||!Object.hasOwn(layouts,d.tool)||!layouts[d.tool].includes(d.layout)||!['ios','android'].includes(d.platform)||!Number.isInteger(d.page_number)||!Number.isInteger(d.page_count)||d.page_number<1||d.page_count<d.page_number||d.page_count>1000||((d.tool==='video_recap'||d.tool==='photo_recap')&&d.page_count!==1)||typeof d.requested_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(d.requested_at)||!Number.isFinite(Date.parse(d.requested_at)))return json({ok:false,error:'Invalid export event'},400);
  await env.DB.prepare('INSERT INTO pixhero_export_events(event_id,email,full_name,profile_id,tool,layout,platform,page_number,page_count,requested_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING').bind(d.event_id,profile.email,profile.full_name,profile.profile_id,d.tool,d.layout,d.platform,d.page_number,d.page_count,d.requested_at).run();
  return json({ok:true});
 }catch{return json({ok:false,error:'Export log unavailable'},503)}
}};
