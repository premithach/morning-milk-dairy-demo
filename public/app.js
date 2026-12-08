const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(n/100);
const short=d=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
const stat=(a,b)=>`<div class="stat"><small>${esc(a)}</small><strong>${esc(b)}</strong></div>`;
const hero=(label,title,copy)=>`<section class="hero"><div><p class="eyebrow">${esc(label)}</p><h1>${esc(title)}</h1><p>${esc(copy)}</p></div><img src="/mark.svg" alt=""></section>`;
const card=(title,body,full=false)=>`<section class="card ${full?'full':''}"><h2>${title}</h2>${body}</section>`;
const field=(label,name,type,value='',attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const select=(label,name,items,selected)=>`<label>${label}<select name="${name}">${items.map(([v,t])=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const button=(title,attrs='')=>`<button ${attrs}>${title}</button>`;
const submit=title=>button(title,'type="submit"');
const form=(op,body)=>`<form class="stack" data-op="${op}">${body}</form>`;
const checkbox=(label,name,on)=>`<label><input type="checkbox" name="${name}" ${on?'checked':''}>${label}</label>`;
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
const opts=items=>items.map(x=>[x.id,x.name+(x.unit?' · '+x.unit:'')]);
const itemsText=items=>items.map(p=>`${esc(p.name)} ${esc(p.unit)} × ${p.qty}`).join(' · ');
const line=(a,b)=>`<div class="line row spread"><div>${a}</div><strong>${b}</strong></div>`;
let session=JSON.parse(localStorage.getItem('mm.session')||'null'), view, tab, syncRunning=false, paymentProof, quote;
let retryAfter=0;
const queueKey=()=> 'mm.queue.'+session?.user.id;
const queue=()=>JSON.parse(localStorage.getItem(queueKey())||'[]');
const setQueue=rows=>localStorage.setItem(queueKey(),JSON.stringify(rows));
const cacheKey=()=> 'mm.view.'+session?.user.id;
const notify=(msg,error=false)=>{$('notice').innerHTML=msg?`<span class="message ${error?'error':''}">${esc(msg)}</span>`:'';};
async function api(path,data){
  const res=await fetch('/api/'+path,{method:data?'POST':'GET',headers:{
    ...(session?{Authorization:'Bearer '+session.token}:{}),...(data?{'Content-Type':'application/json'}:{})
  },body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(10000)});
  const result=await res.json();
  if(!res.ok)throw Object.assign(new Error(result.error),{status:res.status});
  return result;
}
async function refresh(renderNow=true){
  if(!session)return;
  const current=session;
  try{
    const nextView=await api('view');
    if(session!==current)return;
    view=nextView;
    localStorage.setItem(cacheKey(),JSON.stringify(view));
    if(renderNow)render();
  }catch(error){
    if(session!==current)return;
    if(error.status===401){logout();notify('Session expired. Sign in again.',true);return;}
    view??=JSON.parse(localStorage.getItem(cacheKey())||'null');
    if(renderNow)render();
    if(renderNow)notify(view?'Offline. Showing the last saved view.':'Connect to load your dashboard.',true);
  }
}
function login(){
  return hero('Daily dairy deliveries','Fresh at first light','Manage subscriptions, morning routes and next-day packing in one place.')+
  `<div class="login">`+card('Sign in',
    form('login',select('Role','role',[['consumer','Consumer'],['rider','Rider'],['admin','Admin']],'consumer')+
    field('Demo phone','phone','tel','9000000001','required inputmode="numeric"')+
    field('Demo OTP','otp','text','246810','required inputmode="numeric" autocomplete="one-time-code"')+
    submit('Open dashboard'))+'<small>Test accounts only. The form fills a demo phone when you select a role.</small>')+'</div>';
}
function consumer(){
  const c=view, p=c.sub, tomorrow=c.tomorrowStop, locked=c.next!==c.tomorrow;
  const nav=tabs(['Home','Subscription','Wallet','Calendar']);
  let body='';
  if(tab==='Home'){
    body=card('Next delivery',`<strong>${short(c.tomorrow)}</strong><p>${tomorrow?.items.length?itemsText(tomorrow.items):'No items scheduled'}</p>`+
      (c.deliveryOffer?`<span class="pill">Save ${money(c.deliveryOffer.saving)} · you'll pay ${money(tomorrow.total-c.deliveryOffer.saving)}</span>`:'')+
      button(locked?'Skip '+short(c.next):'Skip tomorrow','data-click="skip"'))+
      card('Wallet and streak',`<div class="stats">${stat('Wallet balance',money(c.balance))}${stat('Delivery streak',c.streak+' deliveries')}</div>`+
      (c.low?'<span class="pill warning">Balance covers less than two delivery days</span>':'')+
      `<small>Rewards at 7, 30 and 90 deliveries. Earned: ${c.rewards.join(', ')||'none yet'}</small>`)+
      card('Delivery instructions',form('instructions',field('Instructions','text','text',c.instructions,'maxlength="240"')+submit('Save instructions')));
  }
  if(tab==='Subscription'){
    const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    body=card('Recurring delivery',form('subscription',select('Product','product',opts(c.products),p?.product)+
      '<div class="form-grid">'+field('Quantity','qty','number',p?.qty||1,'required min="1" max="30"')+
      select('Frequency','freq',[['daily','Daily'],['alternate','Alternate days'],['weekdays','Chosen weekdays']],p?.freq)+
      field('Start date','start','date',p?.start||c.next,'required')+'</div>'+
      `<fieldset><legend>Days for chosen weekdays</legend><div class="checks">${weekdays.map((day,i)=>`<label><input name="weekdays" value="${i}" type="checkbox" ${p?.weekdays.includes(i)?'checked':''}>${day}</label>`).join('')}</div></fieldset>`+
      submit('Save subscription')))+
      card('Vacation pause',form('pause',field('From','start','date',c.next,'required min="'+c.next+'"')+field('Through','end','date',c.next,'required min="'+c.next+'"')+submit('Pause deliveries')))+
      card('Add to tomorrow',locked?'<p>Tomorrow’s order is locked. Add-ons reopen at midnight IST.</p>':
      form('addon',select('Product','product',opts(c.products))+field('Quantity','qty','number',1,'required min="1" max="30"')+submit('Save add-on')))+
      card('Catalogue',c.products.map(x=>line(esc(x.name)+' <small>'+esc(x.unit)+'</small>',money(x.price))).join(''));
  }
  if(tab==='Wallet'){
    body=card('Prepaid wallet',`<div class="amount">${money(c.balance)}</div>`+
      (c.low?'<span class="pill warning">Balance covers less than two delivery days</span>':'')+
      form('quote',field('Recharge amount (₹)','amount','number',quote?.amount/100||2000,'required min="1" max="100000" step=".01"')+submit('Preview recharge'))+
      (quote?`<p>Pay ${money(quote.amount)}. ${quote.offer?esc(quote.offer.name)+' adds '+money(quote.offer.saving)+' in wallet credit.':'No bonus on this recharge.'}</p>`+
      button('Open Razorpay test checkout','data-click="checkout" '+(c.payReady?'':'disabled')):'')+
      (paymentProof?button('Verify payment again','data-click="verify"'):'')+
      (c.payReady?'':'<span class="pill warning">Razorpay test keys have not been configured</span>'))+
      card('Offers',c.offers.map(o=>line('<strong>'+esc(o.name)+'</strong><br><small>'+(o.type==='recharge'?money(o.minimum)+' minimum recharge':'Applied at delivery')+' · '+o.limit+' per customer</small>',money(o.value))).join('')||'<p>No active offers.</p>')+
      card('Wallet statement',c.ledger.map(r=>line(esc(r.label)+'<br><small>'+short(r.day)+'</small>',(r.delta>0?'+':'')+money(r.delta))).join('')||'<p>No entries yet.</p>',true);
  }
  if(tab==='Calendar')body=card('Delivery calendar',`<div class="calendar">${c.calendar.map(d=>`<div class="stat"><small>${short(d.day)}</small><strong>${esc(d.status)}</strong>${d.reason?`<small>${esc(d.reason)}</small>`:''}</div>`).join('')}</div>`,true);
  return hero('Consumer · '+short(c.day),'Your morning delivery',
    locked?'Tomorrow is locked. Subscription changes apply from '+short(c.next)+' IST.':'Changes for tomorrow close at '+c.config.cutoff+' IST.')+nav+`<div class="grid">${body}</div>`;
}
function tabs(names){return `<nav aria-label="Dashboard sections">${names.map(n=>button(n,`data-tab="${n}" class="${n===tab?'':'secondary'}" aria-pressed="${n===tab}"`)).join('')}</nav>`;}
function rider(){
  const r=view, next=tab==='Tomorrow', stops=next?r.nextStops:r.stops, pending=queue();
  return hero('Rider · '+short(r.day),next?'Tomorrow’s route':'Morning route',
    r.locked?'Today’s route is closed. Open stops are marked missed.':'Deliveries close at '+r.config.lockout+' IST.')+
    tabs(['Today','Tomorrow'])+`<div class="grid">`+
    card(next?'Expected load':'Hub pickup',
      `<div class="stats">${(next?Object.values(stops.flatMap(s=>s.items).reduce((a,p)=>{(a[p.id]??={...p,qty:0}).qty+=p.qty;return a;},{})):r.load).map(p=>stat(p.name+' '+p.unit,p.qty+' units')).join('')||'<p>No items.</p>'}</div>`+
      (!next&&pending.length?`<div class="row"><span class="pill warning">${pending.length} queued</span>${button('Sync now','data-click="sync" class="secondary"')}</div>`:''),true)+
    (stops.map((s,i)=>{
      const queued=pending.some(x=>x.customer===s.customer&&x.day===r.day);
      const address='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(s.address);
      const content=`<span class="pill ${queued?'warning':''}">${queued?'Queued offline':esc(s.status)}</span><p>${esc(s.address)}</p>
      <p><strong>${itemsText(s.items)}</strong></p><p>${esc(s.instructions)}</p>${s.reason?`<small>${esc(s.reason)}</small>`:''}
      <a class="button secondary" href="${address}" target="_blank" rel="noopener noreferrer">Open Maps</a>`;
      const actions=!next&&!r.locked&&s.status==='pending'&&!queued?`<div class="delivery-controls">
        ${button('Delivered · capture GPS','data-click="deliver" data-id="'+esc(s.customer)+'"')}
        <details><summary>Not delivered</summary>${form('miss',hidden('customer',s.customer)+select('Reason','reason',r.reasons.map(x=>[x,x]))+submit('Confirm not delivered'))}</details></div>`:'';
      return card((i+1)+'. '+esc(s.name),content+actions);
    }).join('')||card('No stops','<p>This route has no scheduled stops.</p>',true))+'</div>';
}
function editor(title,contents){return `<details class="line"><summary>${esc(title)}</summary>${contents}</details>`;}
function productEditor(p={}){
  return form('product',hidden('id',p.id)+field('Name','name','text',p.name,'required')+field('Unit','unit','text',p.unit,'required')+
    field('Price (₹)','price','number',p.price?p.price/100:'','required min=".01" step=".01"')+'<div class="checks">'+checkbox('Active','active',p.active??true)+'</div>'+submit('Save product'));
}
function offerEditor(o={}){
  return form('offer',hidden('id',o.id)+field('Name','name','text',o.name,'required')+
    select('Offer type','type',[['recharge','Recharge bonus'],['delivery','Delivery saving']],o.type)+
    select('Eligibility','eligibility',[['all','All consumers'],['new','Before first successful delivery']],o.eligibility)+
    '<div class="form-grid">'+field('Value (₹)','value','number',o.value?o.value/100:'','required min=".01" step=".01"')+
    field('Minimum spend (₹)','minimum','number',(o.minimum||0)/100,'required min="0" step=".01"')+
    field('Uses per customer','limit','number',o.limit||1,'required min="1" max="100"')+
    field('Starts','start','date',o.start||view.day,'required')+field('Ends','end','date',o.end||view.day,'required')+'</div>'+
    '<div class="checks">'+checkbox('Active','active',o.active??true)+'</div>'+submit('Save offer'));
}
function admin(){
  const a=view;
  let content='';
  if(tab==='Operations'){
    content=card('Tomorrow’s demand',`<div class="row"><span class="pill ${a.frozen?'':'warning'}">${a.frozen?'Locked':'Forecast'}</span><small>${short(a.tomorrow)} · cutoff ${a.config.cutoff} IST</small></div>`+
      (a.demand.map(p=>line(esc(p.name)+' <small>'+esc(p.unit)+'</small>',p.qty+' units')).join('')||'<p>No units ordered.</p>')+
      button('Export CSV','data-click="csv" class="secondary"'))+
      card('Today’s routes',a.routes.map(r=>`<div class="stack line"><h3>${esc(r.name)}</h3><div class="stats">${Object.entries(r.counts).map(([k,v])=>stat(k,v)).join('')}</div></div>`).join(''));
  }
  if(tab==='Products')content=card('Catalogue',a.products.map(p=>editor(p.name+' · '+p.unit+' · '+money(p.price)+(p.active?'':' · Inactive'),productEditor(p))).join(''))+card('Add a product',productEditor());
  if(tab==='Customers')content=card('Customers',a.customers.map(c=>{
    const s=c.subscriptions.at(-1);
    return editor(c.name+' · '+money(c.balance),`<p>${s?`${s.qty} × ${esc(a.products.find(p=>p.id===s.product)?.name)} · ${esc(s.freq)} · from ${short(s.from)}`:'No subscription'}</p>`+
    form('wallet',hidden('customer',c.id)+field('Amount in ₹ (negative to debit)','delta','number','','required step=".01"')+
    field('Adjustment reason','reason','text','','required maxlength="150"')+submit('Adjust wallet'))+
    form('assign',hidden('customer',c.id)+select('Assigned rider','rider',opts(a.riders),c.rider)+submit('Assign rider')));
  }).join(''),true);
  if(tab==='Riders')content=card('Riders',a.riders.map(r=>line(esc(r.name),esc(r.phone))).join('')+'<p>Assign customers from the Customers tab.</p>')+
    card('Add a rider',form('rider',field('Name','name','text','','required')+field('Demo phone','phone','tel','','required pattern="9[0-9]{9}"')+submit('Add rider')));
  if(tab==='Offers')content=card('Scheduled offers',a.offers.map(o=>editor(o.name+' · '+(o.active?'Active':'Off')+' · '+o.usedBy+' customers · '+money(o.discount)+' given',offerEditor(o))).join(''))+
    card('Create an offer',offerEditor());
  if(tab==='Settings')content=card('Operating hours',`<p>Today: orders close at ${a.config.cutoff} and deliveries close at ${a.config.lockout} IST.</p>`+
    form('settings',field('Nightly order cutoff (IST)','cutoff','time',a.nextSettings.cutoff,'required')+
    field('Morning delivery lockout (IST)','lockout','time',a.nextSettings.lockout,'required')+submit('Schedule for tomorrow')));
  return hero('Admin · '+short(a.day),'Dairy operations','Plan tomorrow’s packing and track today’s delivery routes.')+
    tabs(['Operations','Products','Customers','Riders','Offers','Settings'])+`<div class="grid">${content}</div>`;
}
function render(){
  const role=session?.user.role;
  document.body.classList.toggle('route-dark',role==='rider');
  $('session').innerHTML=session?`<div class="row"><small class="muted">${esc(session.user.name)}</small>${button('Sign out','data-click="logout" class="secondary"')}</div>`:'';
  if(!session){$('screen').innerHTML=login();return;}
  if(!view){$('screen').innerHTML='<p>Loading your dashboard…</p>';return;}
  tab??={consumer:'Home',rider:'Today',admin:'Operations'}[role];
  $('screen').innerHTML={consumer,rider,admin}[role]();
}
function logout(){
  const key=cacheKey();
  localStorage.removeItem(key);
  localStorage.removeItem('mm.session');
  session=view=tab=quote=paymentProof=null;
  notify('');
  render();
}
function proof(){
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation){reject(new Error('GPS is unavailable on this device'));return;}
    navigator.geolocation.getCurrentPosition(
      p=>resolve({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy}),
      ()=>reject(new Error('GPS proof unavailable. Enable location access and retry.')),
      {enableHighAccuracy:true,timeout:12000,maximumAge:30000});
  });
}
async function enqueue(customer,status,reason){
  const q=queue();
  if(q.some(x=>x.customer===customer&&x.day===view.day))return;
  const location=status==='delivered'?await proof():null;
  if(queue().some(x=>x.customer===customer&&x.day===view.day))return;
  setQueue([...queue(),{action:crypto.randomUUID(),customer,status,reason,day:view.day,proof:location}]);
  notify('Saved to the delivery queue.');
  render();
  await sync();
}
async function sync(){
  if(syncRunning||session?.user.role!=='rider'||!navigator.onLine||!queue().length||Date.now()<retryAfter)return;
  const current=session, key=queueKey();
  const remove=id=>localStorage.setItem(key,JSON.stringify(JSON.parse(localStorage.getItem(key)||'[]').filter(x=>x.action!==id)));
  syncRunning=true;
  let result='';
  let failure='';
  try{
    for(const action of queue()){
      if(session!==current)break;
      try{
        const response=await api('complete',action);
        remove(action.action);
        result=response.stop.reason?'Stop closed · '+response.stop.reason:'Delivery action synced';
      }catch(error){
        if(!error.status||error.status>=500||error.status===401){retryAfter=Date.now()+7000;break;}
        remove(action.action);
        failure=error.message;
      }
    }
  }finally{
    syncRunning=false;
    if(session===current&&(result||failure)){await refresh();notify(failure||result,!!failure);}
  }
}
async function checkout(){
  if(!quote)return;
  if(!window.Razorpay)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';
    script.onload=resolve;script.onerror=()=>reject(new Error('Razorpay Checkout could not load'));document.head.append(script);
  });
  const order=await api('payment/order',{amount:quote.amount,offerId:quote.offer?.id,saving:quote.offer?.saving});
  let paymentFailed=false;
  const modal=new window.Razorpay({key:order.key,order_id:order.order_id,amount:order.amount,currency:order.currency,name:'Morning Milk',
    modal:{ondismiss:()=>{if(!paymentFailed)notify('Checkout cancelled');}},
    description:'Test wallet recharge',handler:async response=>{
      paymentProof=response;
      localStorage.setItem('mm.payment.'+session.user.id,JSON.stringify(response));
      try{await verify();}catch(error){render();notify(error.message,true);}
    }});
  modal.on('payment.failed',result=>{
    paymentFailed=true;
    notify(result.error?.description||'Test payment failed. Try again.',true);
  });
  modal.open();
}
async function verify(){
  const result=await api('payment/verify',paymentProof);
  paymentProof=null;
  localStorage.removeItem('mm.payment.'+session.user.id);
  quote=null;
  await refresh();
  notify(result.message);
}
function csv(){
  const cell=x=>'"'+String(x).replaceAll('"','""')+'"';
  const body=[['Date','Product','Unit','Quantity'],...view.demand.map(p=>[view.tomorrow,p.name,p.unit,p.qty])].map(r=>r.map(cell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([body],{type:'text/csv'}));
  const link=document.createElement('a');link.href=url;link.download='packing-'+view.tomorrow+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('change',event=>{
  if(event.target.name==='role'&&event.target.form?.dataset.op==='login'){
    event.target.form.elements.phone.value={consumer:'9000000001',rider:'9000000101',admin:'9000000201'}[event.target.value];
  }
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form.dataset.op)return;
  event.preventDefault();
  const op=form.dataset.op, fields=new FormData(form), input={...Object.fromEntries(fields),op};
  const pressed=event.submitter;
  if(pressed)pressed.disabled=true;
  try{
    if(op==='login'){
      session=await api('login',input);
      localStorage.setItem('mm.session',JSON.stringify(session));
      notify('');
      await refresh();
      await sync();
      return;
    }
    if(op==='miss'){await enqueue(input.customer,'not delivered',input.reason);return;}
    if(op==='quote'){input.amount=Math.round(Number(input.amount)*100);quote={amount:input.amount,...await api('payment/quote',input)};render();notify('');return;}
    for(const key of ['qty','limit'])if(key in input)input[key]=Number(input[key]);
    for(const key of ['price','delta','value','minimum'])if(key in input)input[key]=Math.round(Number(input[key])*100);
    input.active=fields.has('active');
    input.weekdays=fields.getAll('weekdays').map(Number);
    if(op==='wallet')input.action=form.dataset.action??=crypto.randomUUID();
    const result=await api(session.user.role==='admin'?'admin':'consumer',input);
    await refresh();notify(result.message);
  }catch(error){notify(error.message,true);}
  finally{if(pressed)pressed.disabled=false;}
});
document.addEventListener('click',async event=>{
  const el=event.target.closest('button[data-tab],button[data-click]');
  if(!el)return;
  if(el.dataset.tab){tab=el.dataset.tab;notify('');render();return;}
  el.disabled=true;
  try{
    switch(el.dataset.click){
      case 'logout':logout();break;
      case 'skip':{const result=await api('consumer',{op:'skip'});await refresh();notify(result.message);break;}
      case 'deliver':await enqueue(el.dataset.id,'delivered');break;
      case 'sync':await sync();break;
      case 'checkout':await checkout();break;
      case 'verify':await verify();break;
      case 'csv':csv();break;
    }
  }catch(error){notify(error.message,true);}
  finally{el.disabled=false;}
});
window.addEventListener('online',async()=>{retryAfter=0;await sync();await refresh();});
window.addEventListener('offline',()=>notify('Offline. Rider actions stay on this device until sync.'));
setInterval(async()=>{
  if(!session||!navigator.onLine)return;
  await sync();
  if(session&&((session.user.role==='admin'&&tab==='Operations')||session.user.role==='rider')&&!document.querySelector('details[open]')&&!document.querySelector('button:disabled[data-click]'))await refresh();
},7000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
if(session)paymentProof=JSON.parse(localStorage.getItem('mm.payment.'+session.user.id)||'null');
render();
if(session){await refresh();await sync();}

