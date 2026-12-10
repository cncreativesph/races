
(()=>{
 const selector='input:not([type]),input[type=text],input[type=search],input[type=email],input[type=tel],input[type=url],input[type=password],input[type=number],textarea';
 const entries=new Map();
 function sync(input,button){button.hidden=!input.value.trim()||input.disabled||input.readOnly||input.hidden;}
 function attach(input){
  if(input.id==='searchInput'||entries.has(input)||input.closest('.pixhero-text-clear-wrap'))return;
  const wrap=document.createElement('span');wrap.className='pixhero-text-clear-wrap';
  const button=document.createElement('button');button.type='button';button.className='clear-search-btn pixhero-text-clear';button.textContent='×';button.setAttribute('aria-label','Clear '+(input.getAttribute('aria-label')||input.name||'text field'));
  input.before(wrap);wrap.append(input,button);entries.set(input,button);sync(input,button);
  button.addEventListener('pointerdown',e=>e.preventDefault());
  button.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(input.disabled||input.readOnly)return;window.pixheroIdentityHistory?.hide();input.value='';input.focus({preventScroll:true});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));sync(input,button);});
  input.addEventListener('input',()=>sync(input,button));input.addEventListener('change',()=>sync(input,button));
 }
 function scan(root){if(root.nodeType!==1&&root.nodeType!==9)return;if(root.matches?.(selector))attach(root);root.querySelectorAll?.(selector).forEach(attach);}
 scan(document);
 new MutationObserver(records=>{for(const r of records){if(r.type==='attributes'){const b=entries.get(r.target);if(b)sync(r.target,b);}else for(const n of r.addedNodes)scan(n);}}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','readonly','hidden','value']});
 // Also reflect programmatically populated race results and form resets.
 setInterval(()=>{if(document.hidden)return;for(const [input,button] of entries){if(!input.isConnected){entries.delete(input);continue;}sync(input,button);}},250);
})();
