import {date,plus,firstEdit,due,offerFor,ledger,at} from './rules.mjs';
import {seed,settings,advance,planFor,complete,streak,summarize,reasons} from './domain.mjs';
import {assets} from './assets.mjs';

class Fault extends Error{constructor(message,status=400){super(message);this.status=status;}}
const requireThat=(ok,message,status)=>{if(!ok)throw new Fault(message,status);};
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&plus(d,0)===d;
const validTime=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const str=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const out=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const match=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&[...a].reduce((n,x,i)=>n|(x.charCodeAt(0)^b.charCodeAt(i)),0)===0;
const hex=buffer=>Array.from(new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('');
const encode=new TextEncoder();
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',encode.encode(s)));
const sign=async (secret,text)=>hex(await crypto.subtle.sign('HMAC',
  await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']),encode.encode(text)));
const userFor=(state,id,role)=>role==='admin'?{id:'admin',name:'Operations',phone:'9000000201'}:
  (role==='consumer'?state.customers:state.riders).find(x=>x.id===id);
const viewUser=(role,user)=>({role,id:user.id,name:user.name});
const payReady=env=>env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')&&!!env.RAZORPAY_KEY_SECRET;

async function transact(env,work){
  const db=env.DB;
  let row=await db.prepare('SELECT version, body FROM app_state WHERE id = 1').first();
  if(!row){
    await db.prepare('INSERT OR IGNORE INTO app_state (id, version, body) VALUES (1, 0, ?)').bind(JSON.stringify(seed(Date.now()))).run();
  }
  for(let attempt=0;attempt<30;attempt++){
    row??=await db.prepare('SELECT version, body FROM app_state WHERE id = 1').first();
    const state=JSON.parse(row.body), now=Date.now();
    advance(state,now);
    let result;
    try{result=work(state,now);}catch(error){throw error;}
    const body=JSON.stringify(state);
    if(body===row.body)return result;
    const update=await db.prepare('UPDATE app_state SET version = version + 1, body = ? WHERE id = 1 AND version = ?').bind(body,row.version).run();
    if(update.meta.changes===1)return result;
    row=null;
  }
  throw new Fault('Data changed. Try again.',503);
}

function actor(state,hashKey,now,role){
  const session=state.sessions?.[hashKey];
  requireThat(session?.expires>now,'Sign in to continue',401);
  requireThat(!role||session.role===role,'Access denied',403);
  return [session.role,userFor(state,session.id,session.role)];
}
function preview(state,day){
  return state.plans[day]||planFor(state,day);
}
function publicOffer(o){return {...o};}
function consumer(state,c,day,next,now){
  const calendar=[];
  for(let i=-13;i<=1;i++){
    const d=plus(day,i), stop=preview(state,d).stops.find(s=>s.customer===c.id);
    calendar.push({day:d,status:stop?.status||'no order',reason:stop?.reason});
  }
  const tomorrow=preview(state,plus(day,1)).stops.find(s=>s.customer===c.id);
  const sub=c.subscriptions.filter(s=>s.from<=next).sort((a,b)=>b.from.localeCompare(a.from))[0];
  const perDay=(state.products.find(p=>p.id===sub?.product)?.price||0)*(sub?.qty||0);
  return {balance:c.balance,ledger:c.ledger.slice(0,100),calendar,subscriptions:c.subscriptions,sub,
    instructions:c.instructions,tomorrowStop:tomorrow,streak:streak(state,c,day),rewards:c.rewards,
    low:perDay>0&&c.balance<2*perDay,offers:state.offers.filter(o=>o.active&&o.start<=day&&day<=o.end&&(o.eligibility==='all'||c.newCustomer)).map(publicOffer),
    deliveryOffer:tomorrow?.total?offerFor(state.offers,c,'delivery',plus(day,1),tomorrow.total):null};
}
function readView(state,now,role,user,env){
  const day=date(now), tomorrow=plus(day,1), config=settings(state,day), next=firstEdit(now,config.cutoff);
  const common={day,tomorrow,next,config,user:viewUser(role,user),products:state.products.filter(p=>role==='admin'||p.active)};
  if(role==='consumer')return {...common,...consumer(state,user,day,next,now),payReady:!!payReady(env)};
  if(role==='rider'){
    const stops=state.plans[day].stops.filter(s=>s.rider===user.id&&s.items.length);
    return {...common,stops,load:summarize(stops),locked:now>=at(day,config.lockout),reasons,
      nextStops:preview(state,tomorrow).stops.filter(s=>s.rider===user.id&&s.items.length)};
  }
  return {...common,customers:state.customers.map(c=>({id:c.id,name:c.name,balance:c.balance,rider:c.rider,subscriptions:c.subscriptions})),
    demand:summarize(preview(state,tomorrow).stops),frozen:!!state.plans[tomorrow],riders:state.riders,
    routes:state.riders.map(r=>({name:r.name,counts:state.plans[day].stops.filter(s=>s.rider===r.id&&s.items.length).reduce((counts,s)=>{
      counts[s.status]++;return counts;
    },{pending:0,delivered:0,'not delivered':0})})),
    offers:state.offers.map(o=>{
      const uses=state.customers.flatMap(c=>c.uses.filter(u=>u.offer===o.id));
      return {...o,usedBy:state.customers.filter(c=>c.uses.some(u=>u.offer===o.id)).length,discount:uses.reduce((n,u)=>n+u.saving,0)};
    }),nextSettings:settings(state,tomorrow)};
}
function changeConsumer(state,c,now,input){
  const day=date(now), tomorrow=plus(day,1), next=firstEdit(now,settings(state,day).cutoff);
  const product=state.products.find(p=>p.id===input.product&&p.active);
  switch(input.op){
    case 'subscription':{
      requireThat(product&&int(input.qty,1,30)&&['daily','alternate','weekdays'].includes(input.freq)&&validDate(input.start),'Enter valid subscription details');
      const weekdays=Array.isArray(input.weekdays)?[...new Set(input.weekdays)].filter(d=>int(d,0,6)):[];
      requireThat(input.freq!=='weekdays'||weekdays.length,'Choose at least one weekday');
      const previous=c.subscriptions.filter(s=>s.from<=next).sort((a,b)=>b.from.localeCompare(a.from))[0];
      let start=input.start<next?next:input.start, from=start;
      if(previous&&previous.start===input.start&&previous.freq===input.freq){start=previous.start;from=next;}
      c.subscriptions=c.subscriptions.filter(s=>s.from<from);
      c.subscriptions.push({from,start,qty:input.qty,freq:input.freq,product:product.id,weekdays});
      return {message:'Subscription updated from '+from};
    }
    case 'skip':
      if(!c.skips.includes(next))c.skips.push(next);
      return {message:'Delivery skipped for '+next+(next!==tomorrow?'. Tomorrow is locked.':'')};
    case 'pause':{
      const start=input.start<next?next:input.start;
      requireThat(validDate(input.start)&&validDate(input.end)&&input.end>=start,'Choose a pause ending on or after '+next);
      c.pauses.push({start,end:input.end});
      return {message:'Pause saved from '+start};
    }
    case 'addon':
      requireThat(next===tomorrow,'Tomorrow is locked. Add-ons reopen after midnight IST.');
      requireThat(product&&int(input.qty,1,30),'Choose a valid product and quantity');
      requireThat(!c.skips.includes(tomorrow)&&!c.pauses.some(p=>p.start<=tomorrow&&p.end>=tomorrow),'Tomorrow is skipped or paused');
      c.addons[tomorrow]??={};
      c.addons[tomorrow][product.id]=input.qty;
      return {message:'Add-on saved for '+tomorrow};
    case 'instructions':
      requireThat(typeof input.text==='string'&&input.text.length<=240,'Instructions must be at most 240 characters');
      c.instructions=input.text.trim();
      return {message:'Instructions saved for future plans'};
    default:throw new Fault('Unknown consumer action');
  }
}
function changeAdmin(state,now,input){
  const day=date(now);
  const customer=state.customers.find(c=>c.id===input.customer);
  switch(input.op){
    case 'product':{
      const {name,unit,price,active}=input;
      requireThat(str(name,80)&&str(unit,30)&&int(price,1,10000000),'Enter valid product details');
      const id=input.id||crypto.randomUUID();
      const p={id,name,unit,price,active:!!active};
      state.products=state.products.filter(x=>x.id!==id).concat(p);
      break;
    }
    case 'wallet':
      requireThat(customer&&int(input.delta,-10000000,10000000)&&input.delta!==0&&str(input.reason,150),'Customer, amount and reason required');
      requireThat(customer.balance+input.delta>=0,'Insufficient wallet balance');
      requireThat(str(input.action,80),'Missing adjustment reference');
      ledger(customer,'admin:'+input.action,input.delta,'Adjustment · '+input.reason.trim(),day);
      break;
    case 'rider':
      requireThat(str(input.name,60)&&/^9\d{9}$/.test(input.phone)&&!state.riders.some(r=>r.phone===input.phone),'Enter a unique demo phone and name');
      state.riders.push({id:crypto.randomUUID(),name:input.name,phone:input.phone});
      break;
    case 'assign':
      requireThat(customer&&state.riders.some(r=>r.id===input.rider),'Choose a customer and rider');
      customer.rider=input.rider;
      break;
    case 'settings':{
      requireThat(validTime(input.cutoff)&&validTime(input.lockout),'Enter IST times in HH:mm');
      const from=plus(day,1);
      state.settings=state.settings.filter(s=>s.from!==from).concat({from,cutoff:input.cutoff,lockout:input.lockout});
      return {message:'Settings apply from '+from+' IST'};
    }
    case 'offer':{
      const {name,type,value,minimum,limit,eligibility,start,end,active}=input;
      requireThat(str(name,80)&&['recharge','delivery'].includes(type)&&int(value,1,1000000)&&int(minimum,0,10000000)&&int(limit,1,100)&&['all','new'].includes(eligibility)&&validDate(start)&&validDate(end)&&start<=end,'Enter valid offer details');
      const id=input.id||crypto.randomUUID();
      state.offers=state.offers.filter(o=>o.id!==id).concat({id,name,type,value,minimum,limit,eligibility,start,end,active:!!active});
      break;
    }
    default: throw new Fault('Unknown admin action');
  }
  return {message:'Saved'};
}
async function razor(env,path,body){
  const response=await fetch('https://api.razorpay.com/v1/'+path,{
    method:body?'POST':'GET',headers:{Authorization:'Basic '+btoa(env.RAZORPAY_KEY_ID+':'+env.RAZORPAY_KEY_SECRET),
      'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)
  }).catch(()=>{throw new Fault('Razorpay test API could not be reached',500);});
  requireThat(![401,403].includes(response.status),'Razorpay rejected the test credentials or API access',401);
  requireThat(response.ok,'Razorpay test API could not complete the request',500);
  return response.json();
}
async function payment(env,key,path,input){
  if(path==='quote'){
    return transact(env,(state,now)=>{
      const [,c]=actor(state,key,now,'consumer');
      requireThat(int(input.amount,100,10000000),'Recharge between ₹1 and ₹100,000');
      return {offer:offerFor(state.offers,c,'recharge',date(now),input.amount)};
    });
  }
  requireThat(payReady(env),'Razorpay test checkout is awaiting server credentials',503);
  if(path==='order'){
    const draft=await transact(env,(state,now)=>{
      const [,c]=actor(state,key,now,'consumer');
      requireThat(int(input.amount,100,10000000),'Recharge between ₹1 and ₹100,000');
      const offer=offerFor(state.offers,c,'recharge',date(now),input.amount);
      requireThat((input.offerId||null)===(offer?.id||null)&&Number(input.saving||0)===(offer?.saving||0),'Quote changed. Preview the recharge again.',409);
      return {customer:c.id,amount:input.amount,offer};
    });
    const receipt=crypto.randomUUID();
    const order=await razor(env,'orders',{amount:draft.amount,currency:'INR',receipt});
    await transact(env,(state,now)=>{
      const [,c]=actor(state,key,now,'consumer');
      requireThat(c.id===draft.customer,'Access denied',403);
      state.payments[order.id]=draft;
    });
    return {order_id:order.id,amount:draft.amount,currency:'INR',key:env.RAZORPAY_KEY_ID};
  }
  const orderId=input.razorpay_order_id, paymentId=input.razorpay_payment_id;
  requireThat(typeof orderId==='string'&&typeof paymentId==='string'&&typeof input.razorpay_signature==='string','Missing payment verification fields');
  requireThat(/^order_[A-Za-z0-9]+$/.test(orderId)&&/^pay_[A-Za-z0-9]+$/.test(paymentId),'Invalid payment reference');
  requireThat(match(await sign(env.RAZORPAY_KEY_SECRET,orderId+'|'+paymentId),input.razorpay_signature),'Invalid payment signature');
  const order=await transact(env,(state,now)=>{
    const [,c]=actor(state,key,now,'consumer');
    const p=state.payments[orderId];
    requireThat(p?.customer===c.id,'Order unavailable',404);
    return p;
  });
  if(order.credited)return {message:'Recharge already credited'};
  const p=await razor(env,'payments/'+paymentId);
  requireThat(p.status==='captured'&&p.order_id===orderId&&p.amount===order.amount&&p.currency==='INR','Payment is awaiting capture. Use Verify again shortly.',409);
  return transact(env,(state,now)=>{
    const [,c]=actor(state,key,now,'consumer'), row=state.payments[orderId], day=date(now);
    if(row.credited)return {message:'Recharge already credited'};
    ledger(c,'pay:'+orderId,row.amount,'Razorpay test recharge',day);
    const offer=row.offer&&state.offers.find(o=>o.id===row.offer.id);
    let saving=0;
    if(offer&&c.uses.filter(u=>u.offer===offer.id).length<offer.limit){
      saving=row.offer.saving;
      ledger(c,'pay:'+orderId+':offer',saving,row.offer.name,day);
      c.uses.push({offer:offer.id,saving});
    }
    row.credited=paymentId;
    return {message:saving?'Recharge and offer credited':row.offer?'Recharge credited. Offer limit reached.':'Recharge credited'};
  });
}
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(request.method==='GET'&&assets[path]){
    const [type,body]=assets[path];
    return new Response(body,{headers:{'Content-Type':type,'Cache-Control':'no-cache'}});
  }
  try{
    if(path==='/api/health')return out({ok:true});
    if(request.method==='POST'){
      requireThat((request.headers.get('Content-Type')||'').startsWith('application/json'),'JSON required',415);
    }
    const input=request.method==='POST'?await request.json():{};
    if(path==='/api/login'&&request.method==='POST'){
      requireThat(match(input.otp,env.DEMO_OTP||'246810'),'Invalid phone or OTP',401);
      const token=crypto.randomUUID()+crypto.randomUUID(), key=await hash(token);
      return out(await transact(env,(state,now)=>{
        const role=['consumer','rider','admin'].find(r=>r===input.role);
        const list=role==='consumer'?state.customers:role==='rider'?state.riders:role==='admin'?[userFor(state,'admin',role)]:[];
        const user=list.find(x=>x.phone===input.phone);
        requireThat(user,'Invalid phone or OTP',401);
        state.sessions??={};
        for(const [k,s] of Object.entries(state.sessions))if(s.expires<=now)delete state.sessions[k];
        state.sessions[key]={id:user.id,role,expires:now+86400000};
        return {token,user:viewUser(role,user)};
      }));
    }
    const token=request.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
    requireThat(token.length===72,'Sign in to continue',401);
    const key=await hash(token);
    if(request.method==='POST'&&['quote','order','verify'].some(x=>path==='/api/payment/'+x))return out(await payment(env,key,path.split('/').at(-1),input));
    return out(await transact(env,(state,now)=>{
      if(path==='/api/view'&&request.method==='GET'){
        const [role,user]=actor(state,key,now);
        return readView(state,now,role,user,env);
      }
      if(request.method==='POST'){
        if(path==='/api/consumer')return changeConsumer(state,actor(state,key,now,'consumer')[1],now,input);
        if(path==='/api/admin'){actor(state,key,now,'admin');return changeAdmin(state,now,input);}
        if(path==='/api/complete')return {stop:complete(state,actor(state,key,now,'rider')[1].id,input,now)};
      }
      throw new Fault('Page unavailable',404);
    }));
  }catch(error){
    if(!(error instanceof Fault)&&!(error instanceof SyntaxError))console.error(error);
    return out({error:error instanceof Fault?error.message:error instanceof SyntaxError?'Invalid JSON':env.FAIL_VERBOSE?error.message:'Request could not be completed'},error.status||400);
  }
}};

