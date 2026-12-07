import {at,date,plus,firstEdit,locked,due,ledger,offerFor} from './rules.mjs';

export const reasons = ['customer unavailable','gate locked','address not found'];
const milestones = {7:2500,30:7500,90:20000};
const changed = (list, day) => list.filter(x=>x.from<=day).sort((a,b)=>b.from.localeCompare(a.from))[0];
export function seed(now) {
  const day=date(now);
  const products = [
    ['Cow Milk','500 ml',6000],['Buffalo Milk','500 ml',7000],['Curd','400 g',5500],
    ['Paneer','200 g',11000],['Ghee','250 ml',26500],['Butter','100 g',8500]
  ].map(([name,unit,price],i)=>({id:'p'+i,name,unit,price,active:true}));
  const state={products,customers:[],riders:[{id:'r1',phone:'9000000101',name:'Rider A'},{id:'r2',phone:'9000000102',name:'Rider B'}],
    settings:[{from:'2000-01-01',cutoff:'20:00',lockout:'07:00'}],plans:{},payments:{},offers:[
      {id:'o1',name:'First delivery saving',type:'delivery',value:5900,minimum:0,limit:1,active:true,eligibility:'new',start:'2020-01-01',end:'2099-12-31'},
      {id:'o2',name:'Top-up bonus',type:'recharge',value:10000,minimum:200000,limit:1,active:true,eligibility:'all',start:'2020-01-01',end:'2099-12-31'}]};
  for(let i=1;i<=20;i++){
    state.customers.push({id:'c'+i,phone:'90000000'+String(i).padStart(2,'0'),name:'Demo household '+i,
      address:i+' Sample Lane, Bengaluru', instructions:i%2?'Leave at the door':'Hang the bag on the gate',
      rider:i<=10?'r1':'r2',subscriptions:i===20?[]:[{from:plus(day,-8),start:plus(day,-8),product:'p'+(i%4===0?1:0),qty:1,freq:'daily',weekdays:[]}],
      balance:0,ledger:[],uses:[],rewards:[],pauses:[],skips:[],addons:{},newCustomer:i===20});
    ledger(state.customers.at(-1),'seed',150000,'Opening test credit',plus(day,-7));
  }
  for(let n=-7;n<0;n++){
    const d=plus(day,n), plan=state.plans[d]=planFor(state,d);
    for(const stop of plan.stops){
      if(stop.status!=='pending')continue;
      if(n===-3 && stop.customer==='c3'){stop.status='not delivered';stop.reason='gate locked';continue;}
      ledger(state.customers.find(c=>c.id===stop.customer),'stop:'+d+':'+stop.customer,-stop.total,'Delivery',d);
      stop.status='delivered';
      stop.proof={receivedAt:new Date(at(d,'06:00')).toISOString(),latitude:12.97,longitude:77.59,accuracy:10};
    }
  }
  for(const c of state.customers) if(c.subscriptions.length && c.id!=='c3') grantRewards(state,c,plus(day,-1));
  return state;
}
export function settings(state,day){return changed(state.settings,day);}
export function planFor(state,day){
  const stops=[];
  for(const customer of state.customers){
    const sub=changed(customer.subscriptions,day);
    const scheduled=due(sub,day);
    const skipped=customer.skips.includes(day)||customer.pauses.some(x=>x.start<=day&&day<=x.end);
    const items=[];
    for(const product of state.products.filter(p=>p.active)){
      const recurring=scheduled&&!skipped&&sub.product===product.id?sub.qty:0;
      const qty=recurring+(skipped?0:customer.addons[day]?.[product.id]||0);
      if(qty)items.push({id:product.id,name:product.name,unit:product.unit,qty,price:product.price,recurring});
    }
    if(!items.length&&!scheduled)continue;
    stops.push({customer:customer.id,rider:customer.rider,name:customer.name,address:customer.address,
      instructions:customer.instructions,items,total:items.reduce((n,p)=>n+p.qty*p.price,0),
      status:items.length?'pending':skipped?'skipped':'not delivered',
      reason:items.length||skipped?null:'product unavailable'});
  }
  return {day,stops};
}
export function advance(state,now){
  const today=date(now);
  const last=Object.keys(state.plans).filter(d=>d<=today).sort().at(-1)||plus(today,-1);
  for(let d=last;d<=today;d=plus(d,1)){
    const plan=state.plans[d]??=planFor(state,d);
    if(locked(now,d,settings(state,d).lockout)){
      for(const stop of plan.stops.filter(s=>s.status==='pending')){
        stop.status='not delivered';stop.reason='missed delivery window';
      }
    }
  }
  const tomorrow=plus(today,1);
  if(now>=at(today,settings(state,today).cutoff))state.plans[tomorrow]??=planFor(state,tomorrow);
}
export function streak(state,customer,day){
  let count=0;
  for(let d=day;state.plans[d];d=plus(d,-1)){
    const stop=state.plans[d].stops.find(s=>s.customer===customer.id);
    if(stop?.status==='delivered'){count++;continue;}
    if(stop?.status==='not delivered'||stop?.status==='skipped')break;
  }
  return count;
}
export function grantRewards(state,customer,day){
  const count=streak(state,customer,day);
  for(const [threshold,amount] of Object.entries(milestones)){
    if(count>=Number(threshold)&&!customer.rewards.includes(threshold)){
      ledger(customer,'reward:'+threshold,amount,threshold+'-delivery streak reward',day);
      customer.rewards.push(threshold);
    }
  }
}
export function complete(state,rider,input,now){
  const day=date(now);
  const stop=state.plans[input.day]?.stops.find(s=>s.customer===input.customer&&s.rider===rider&&s.items.length);
  if(!stop)throw new Error('Stop unavailable');
  if(stop.action===input.action)return stop;
  if(input.day!==day||locked(now,day,settings(state,day).lockout))throw new Error('Delivery window closed. No charge applied for an open stop.');
  if(stop.status!=='pending')throw new Error('Stop already resolved');
  if(typeof input.action!=='string'||!/^[a-f0-9-]{36}$/i.test(input.action))throw new Error('Invalid action');
  const customer=state.customers.find(c=>c.id===stop.customer);
  if(input.status==='not delivered'){
    if(!reasons.includes(input.reason))throw new Error('Select a reason');
    stop.status=input.status;stop.reason=input.reason;
  }else if(input.status==='delivered'){
    const {latitude,longitude,accuracy}=input.proof||{};
    if(![latitude,longitude,accuracy].every(Number.isFinite)||Math.abs(latitude)>90||Math.abs(longitude)>180||accuracy<0)throw new Error('GPS proof required');
    const discount=offerFor(state.offers,customer,'delivery',day,stop.total);
    const saving=discount?.saving||0;
    if(customer.balance<stop.total-saving){
      stop.status='not delivered';stop.reason='insufficient wallet balance';
    } else {
      const key='stop:'+day+':'+customer.id;
      if(saving){
        ledger(customer,key+':offer',saving,discount.name+' saving',day);
        customer.uses.push({offer:discount.id,saving});
      }
      ledger(customer,key,-stop.total,'Delivery',day);
      stop.status='delivered';
      stop.proof={receivedAt:new Date(now).toISOString(),latitude,longitude,accuracy};
      customer.newCustomer=false;
      grantRewards(state,customer,day);
    }
  }else throw new Error('Invalid delivery status');
  stop.action=input.action;
  return stop;
}
export function summarize(stops){
  const items={};
  for(const stop of stops)for(const p of stop.items)(items[p.id]??={...p,qty:0}).qty+=p.qty;
  return Object.values(items);
}

