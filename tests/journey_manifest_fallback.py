"""Mobile Chromium regression for My Journey on-demand D1 manifest recovery. Install Playwright and its Chromium browser. Run from the repo root: python tests/journey_manifest_fallback.py [path-to-HTML]. Set PIXHERO_TEST_CHROMIUM if using a custom executable. All networking is mocked; never uses real runner data or Cloudflare writes."""
import json,gzip,os,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
p=Path.cwd()
def test(pw,fn,patched):
 html=(p/fn).read_text()
 # Only observe internal state in the fixture so we can wait for a completed search.
 html=html.replace("resumeJourney();window.addEventListener('pageshow',e=>","window.__manifestTest=()=>({busy:journeySearching||journeyResumePending,known:journeyRefreshKnown,version:journeyRefreshVersion,rows:records.length,name:profile.name,visible:!$('dashboard').hidden});resumeJourney();window.addEventListener('pageshow',e=>",1)
 state={'fail':False,'version':1,'get':0,'save':0,'download':0,'manifest':0,'hit':{},'owner':'a'*64,'name':'RUNNER ONE'}
 def intercept(route):
  req=route.request;url=req.url
  headers={'Access-Control-Allow-Origin':'https://cncreatives.com','Access-Control-Allow-Credentials':'true','Cache-Control':'no-store'}
  def reply(x,status=200):route.fulfill(status=status,headers=headers,content_type='application/json',body=json.dumps(x))
  if req.method=='OPTIONS': route.fulfill(status=204,headers={**headers,'Access-Control-Allow-Headers':'content-type,authorization','Access-Control-Allow-Methods':'GET,POST,OPTIONS'});return
  if url=='https://cncreatives.com/journey':route.fulfill(status=200,content_type='text/html',body=html);return
  if '/api/pixhero-favorites/' in url:
   path=url.split('/api/pixhero-favorites/')[1];d=req.post_data_json if req.method=='POST' else {}
   if path=='profile':
    reply({'ok':True,'profile':{'profile_id':state['owner'],'name':state['name'],'email':'runner@example.invalid','variants':[state['name']]}});return
   if path=='profile-journey':reply({'ok':True,'items':[]});return
   if path=='profile-results-cache':
    owner=d['profile_id']
    if d['action']=='get':
     state['get']+=1;cached=state['hit'].get(owner);reply({'ok':True,'hit':bool(cached and cached['version']==d['version']),'version':d['version'],'rows':(cached or {}).get('rows',[])})
    else:
     state['save']+=1;state['hit'][owner]=d;reply({'ok':True,'saved':True,'version':d['version'],'row_count':len(d['rows'])})
    return
   reply({'ok':True,'favorites':[]});return
  if 'journey-refresh.json' in url:
   state['manifest']+=1
   if state['fail']:reply({'error':'Test manifest unavailable'},503)
   else:reply({'version':state['version'],'csv_ref':'b'*40})
   return
  if 'Philippine%20Race%20Results.csv.gz' in url:
   state['download']+=1;time='01:23:45' if state['version']==1 else '01:23:44'
   data=f'Full Name,Race Name,Race Date,Organizer,Location,Distance,Bib Number,Chip Time,Gun Time,Overall Place,Gender Place,Age Group,Age Group Place,Overall Pace,Source URL,Split 1 Distance,Split 1 Pace,Split 1 Time\n{state["name"]},TEST RUN,December 13 2026,RUNRIO,Manila,10KM,123,{time},01:24:00,5,3,M30-34,1,08:22/km,https://example.invalid/results,5KM,08:22/km,00:41:50\n'
   route.fulfill(status=200,headers=headers,content_type='application/gzip',body=gzip.compress(data.encode()));return
  if 'raw.githubusercontent.com' in url:reply([]);return
  if req.resource_type in ['script','stylesheet','font','image','media']:route.fulfill(status=200,body='');return
  reply({'ok':True})
 browser=pw.chromium.launch(headless=True,args=['--no-sandbox'],**({'executable_path':os.environ['PIXHERO_TEST_CHROMIUM']} if os.environ.get('PIXHERO_TEST_CHROMIUM') else {}))
 context=browser.new_context(viewport={'width':390,'height':844},user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 PixHeroApp',is_mobile=True,has_touch=True)
 context.route('**/*',intercept)
 page=context.new_page();page.clock.install();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def wait_snapshot(version):
  page.wait_for_function(f"JSON.parse(localStorage.getItem('pixhero-journey-result-cache-v1')||'null')?.pendingD1===false && JSON.parse(localStorage.getItem('pixhero-journey-result-cache-v1')||'null')?.refreshVersion==={version}",timeout=25000)
 def wait_done():
  page.wait_for_function("window.__manifestTest?.().visible && !window.__manifestTest().busy && window.__manifestTest().rows===1",timeout=25000)
 def settle():page.wait_for_timeout(300)
 page.goto('https://cncreatives.com/journey',wait_until='domcontentloaded');wait_snapshot(1);wait_done();settle()
 assert state['download']==1 and state['save']==1,state
 page.reload(wait_until='domcontentloaded');wait_done();settle()
 assert state['download']==1 and state['get']>=2,state
 state['fail']=True;before=state['manifest'];oldget=state['get'];oldsave=state['save']
 page.reload(wait_until='domcontentloaded');page.wait_for_function("window.__manifestTest?.().known===false",timeout=10000);wait_done();settle()
 assert state['manifest']>before
 if not patched:
  assert state['download']==2 and state['get']==oldget,state
  print('Reproduced original: manifest failure led to full CSV attempt; warm D1 skipped')
  browser.close();return
 assert state['download']==1 and state['get']==oldget and state['save']==oldsave,state
 local=page.evaluate("JSON.parse(localStorage.getItem('pixhero-journey-result-cache-v1'))")
 assert local['verified'] is True and local['refreshVersion']==1
 # Same version comes back: reconnect must make no extra CSV request.
 state['fail']=False;page.evaluate("window.dispatchEvent(new Event('online'))")
 page.wait_for_function("window.__manifestTest?.().known===true",timeout=25000);settle()
 assert state['download']==1 and state['save']==oldsave,state
 # Simulate a real source version advance while the tiny manifest is down.
 state['fail']=True;state['version']=2
 page.reload(wait_until='domcontentloaded');wait_done();settle()
 assert state['download']==1,state
 assert page.evaluate("JSON.parse(localStorage.getItem('pixhero-journey-result-cache-v1')).refreshVersion")==1
 # Automatic retry, without a user-facing process or manual refresh.
 state['fail']=False
 page.clock.fast_forward(31000)
 wait_snapshot(2);wait_done();settle()
 assert state['download']==2 and state['hit'][state['owner']]['rows'][0]['chip']=='01:23:44',state
 page.reload(wait_until='domcontentloaded');wait_done();settle()
 assert state['download']==2,state
 # An unrelated profile must not be able to restore the old profile's snapshot.
 state['owner']='b'*64;state['name']='RUNNER TWO';state['fail']=True
 page.reload(wait_until='domcontentloaded');page.wait_for_function("window.__manifestTest?.().visible && !window.__manifestTest().busy && window.__manifestTest().name==='RUNNER TWO'",timeout=25000);settle()
 print('Unrelated profile:',page.evaluate('window.__manifestTest()'),state['download'])
 assert page.evaluate("window.__manifestTest().name")=='RUNNER TWO' and page.evaluate("window.__manifestTest().rows")==0,state
 page.locator('#refresh').click();wait_done();settle();assert state['download']==3,state
 assert state['save']==oldsave+1,state
 assert not errors,errors
 print('PASS: patched warm failure loads only matching verified snapshot, same-version recovery skips gzip, changed-version recovery downloads exactly once and saves, unrelated profile still cold-loads.')
 print('Requests:',{k:v for k,v in state.items() if k in ['manifest','get','save','download']})
 browser.close()
with sync_playwright() as pw:
 test(pw,sys.argv[1] if len(sys.argv)>1 else 'My Race Journey.html',True)

