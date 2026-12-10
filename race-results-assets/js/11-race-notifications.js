
(function(){
  'use strict';
  const endpoint='https://pixhero-finishers-api.cncreativesph101.workers.dev/notifications';
  const dialog=document.getElementById('race-notification-editor');
  const form=dialog.querySelector('form');
  const name=form.elements.lookupQuery, email=form.elements.email;
  window.pixheroIdentityHistory.attach(name,'names');window.pixheroIdentityHistory.attach(email,'emails');
  const find=form.querySelector('[data-find]'), feedback=form.querySelector('[data-feedback]');
  let current=null, busy=false, completed=false, session=0;
  function safeUrl(value){
    if(typeof value!=='string'||!value.trim())return '';
    try{const u=new URL(value.trim());return /^(https?:)$/.test(u.protocol)?u.href:'';}catch{return '';}
  }
  function photoDestination(photo){
    const names=Array.isArray(photo.listOfPhotogs)?photo.listOfPhotogs:[];
    const urls=Array.isArray(photo.photogsURL)?photo.photogsURL:[];
    const list=names.map((n,i)=>({name:String(n||'').trim().toLowerCase().replace(/\s+/g,' '),url:safeUrl(urls[i])}));
    return list.find(p=>p.name==='official photographers'&&p.url)?.url ||
      list.find(p=>p.name.replace(/\s/g,'')==='humblerunner'&&p.url)?.url || '';
  }
  function update(){find.disabled=busy||completed||!name.value.trim()||!email.validity.valid||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.value.trim());}
  function createNoticeCard(title,copy,kind='results'){
      const card=dialog.querySelector('[data-notification-success-template]').content.cloneNode(true);
      card.querySelector('.notification-runner').src=kind==='photos'?
        'race-results-assets/media/notification-photos-runner.gif':
        'race-results-assets/media/notification-results-runner.gif';
      card.querySelector('.notification-title').textContent=title;
      card.querySelector('.notification-copy').textContent=copy;
      return card;
  }
  window.pixheroCreateResultsNotice=(title,copy)=>createNoticeCard(title,copy,'results');
  function message(value,state=''){
    feedback.dataset.state=state;
    if(state==='pending-success'){
      const divider=value.indexOf('!')+1;
      feedback.replaceChildren(createNoticeCard(value.slice(0,divider),value.slice(divider).trim(),current?.kind));
    }else{feedback.textContent=value;}
  }
  function clearInputFeedback(){if(busy)return;completed=false;message('');update();}
  name.addEventListener('input',clearInputFeedback);email.addEventListener('input',clearInputFeedback);
  form.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(dialog.open)return;session++;current=null;busy=false;completed=false;form.reset();message('');update();});
  window.openRaceNotification=(photo,kind,status,selectedPhotoUrl)=>{
    // Pending personalization uses the same app-only access rule as the editor.
    if(kind==='results' && !window.canAccessFinisherPersonalization()){
      window.openFinisherAppPrompt();
      return;
    }
    dialog.dataset.kind=kind;
    session++;busy=false;completed=false;name.disabled=email.disabled=false;form.reset();message('');
    const raceName=String(photo.nameP||'Race').trim();
    const raceDate=String(photo.dateP||'').trim();
    const displayDate=raceDate?formatDate(raceDate):'';
    const label=[raceName,displayDate].filter(Boolean).join('  ·  ');
    current={raceName:label,raceId:String(photo.raceId||[raceName,raceDate].join('|')).trim().toLowerCase(),kind,status,url:kind==='photos'?(selectedPhotoUrl === undefined ? photoDestination(photo) : safeUrl(selectedPhotoUrl)):''};
    dialog.querySelector('h2').textContent=kind==='photos'?'RACE PHOTOS':'PERSONALIZE MY PHOTO';
    form.querySelector('[data-event]').textContent=label;
    find.textContent=kind==='photos'?'Find my race photos':'Find my result';
    update();if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
  };
  form.addEventListener('submit',async e=>{
    e.preventDefault();update();if(find.disabled||!current)return;
    window.pixheroIdentityHistory.remember(name,'names');window.pixheroIdentityHistory.remember(email,'emails');window.pixheroIdentityHistory.hide();
    const entry=current, version=session;
    if(entry.kind==='photos'&&entry.status==='available'&&!entry.url){message('The race photo link is not available yet. Please try again later.','error');return;}
    // Notifications are recorded in race_notifications by the Worker.
    // D1 deduplicates name + email + race name + notification type.
    const payload={full_name:name.value.trim(),email:email.value.trim().toLowerCase(),race_name:entry.raceName,type:entry.kind==='results'?'RESULTS':'PHOTOS',status:entry.status==='available'?'AVAILABLE':'IN PROGRESS'};
    busy=true;name.disabled=email.disabled=true;update();message('Submitting…');
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),credentials:'omit',cache:'no-store',signal:controller.signal});
      if(!response.ok||!(await response.json()).success)throw Error('Registration failed');
      if(version!==session||!dialog.open)return;
      completed=true;
      if(entry.status==='available'){
        message('Race photos are now available! Redirecting you to your race photos…','success');
        // Same-tab navigation avoids popup blockers after the asynchronous save.
        try{sessionStorage.setItem('scrollY',String(window.scrollY));}catch{}
        window.location.assign(entry.url);
      }else{
        message(entry.kind==='results'?"Results are coming soon! We'll update you once the results are available so you can personalize your race photo.":"Race photos are coming soon! We're still processing the race photos. We'll update you once they're available.",'pending-success');
      }
    }catch(error){if(version===session&&dialog.open)message('We could not save your details. Please try again.','error');}
    finally{clearTimeout(timer);if(version===session){busy=false;name.disabled=email.disabled=false;update();}}
  });
  // Ensure a previous in-flight request never leaves fields disabled in a new popup.
  dialog.addEventListener('close',()=>{if(!dialog.open)name.disabled=email.disabled=false;});
})();
