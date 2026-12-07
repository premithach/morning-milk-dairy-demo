import test from 'node:test';
import assert from 'node:assert/strict';
import {at,firstEdit,locked,ledger,offerFor} from './rules.mjs';
import {advance,complete,planFor,seed,summarize} from './domain.mjs';
const day='2026-12-07', tomorrow='2026-12-08';
test('20:00 IST moves edits to the day after tomorrow',()=>{
  assert.equal(firstEdit(at(day,'20:00')-1,'20:00'),tomorrow);
  assert.equal(firstEdit(at(day,'20:00'),'20:00'),'2026-12-09');
});
test('07:00 IST expires open deliveries without a debit',()=>{
  const closing=at(day,'07:00'), state=seed(closing);
  const before=state.customers[0].balance;
  assert.equal(locked(closing-1,day,'07:00'),false);
  assert.equal(locked(closing,day,'07:00'),true);
  advance(state,closing);
  assert.equal(state.plans[day].stops[0].reason,'missed delivery window');
  assert.throws(()=>complete(state,'r1',{day,customer:'c1',action:crypto.randomUUID(),status:'delivered'},closing),/window closed/);
  assert.equal(state.customers[0].balance,before);
});
test('duplicate ledger references and delivery actions never debit twice',()=>{
  const now=at(day,'06:55'), state=seed(now), c=state.customers[0];
  const before=c.balance;
  advance(state,now);
  const input={day,customer:c.id,action:crypto.randomUUID(),status:'delivered',proof:{latitude:12,longitude:77,accuracy:20}};
  complete(state,'r1',input,now);
  complete(state,'r1',input,at(day,'07:20'));
  assert.throws(()=>complete(state,'r1',{...input,action:crypto.randomUUID()},now),/already resolved/);
  assert.equal(c.balance,before-6000);
  assert.equal(ledger(c,'stop:'+day+':'+c.id,-6000,'Duplicate',day),false);
});
test('offer eligibility, minimum, date and per-person limit are server calculated',()=>{
  const state=seed(at(day,'06:55')), c=state.customers[0], fresh=state.customers.at(-1);
  assert.equal(offerFor(state.offers,c,'delivery',day,6000),null);
  assert.equal(offerFor(state.offers,fresh,'delivery',day,1000).saving,1000);
  assert.equal(offerFor(state.offers,c,'recharge',day,199999),null);
  assert.equal(offerFor(state.offers,c,'recharge',day,200000).saving,10000);
  c.uses.push({offer:'o2',saving:10000});
  assert.equal(offerFor(state.offers,c,'recharge',day,200000),null);
  assert.equal(offerFor(state.offers,fresh,'delivery','2100-01-01',6000),null);
});
test('skip removes the same stop and quantity from routing and demand; cutoff freezes both',()=>{
  const state=seed(at(day,'19:59')), c=state.customers[0];
  const before=planFor(state,tomorrow);
  c.skips.push(tomorrow);
  advance(state,at(day,'20:00'));
  c.skips=[];
  assert.equal(state.plans[tomorrow].stops.find(s=>s.customer===c.id).items.length,0);
  const count=plan=>summarize(plan.stops).find(p=>p.id==='p0').qty;
  assert.equal(count(state.plans[tomorrow]),count(before)-1);
});
test('milestone reward has a single wallet entry per threshold',()=>{
  const now=at(day,'06:55'),state=seed(now),c=state.customers[0];
  advance(state,now);
  complete(state,'r1',{day,customer:c.id,action:crypto.randomUUID(),status:'delivered',proof:{latitude:12,longitude:77,accuracy:20}},now);
  assert.equal(c.ledger.filter(r=>r.id==='reward:7').length,1);
});

