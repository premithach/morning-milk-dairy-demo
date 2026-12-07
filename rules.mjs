export const DAY = 86400000;
export const date = ms => new Date(ms + 19800000).toISOString().slice(0, 10);
export const plus = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const at = (day, time) => Date.parse(day + 'T' + time + ':00+05:30');
export const firstEdit = (now, cutoff) => plus(date(now), now >= at(date(now), cutoff) ? 2 : 1);
export const locked = (now, day, lockout) => now >= at(day, lockout);
export const dayName = day => new Date(day).getUTCDay();
export const due = (sub, day) => {
  if (!sub || day < sub.start) return false;
  if (sub.freq === 'daily') return true;
  if (sub.freq === 'alternate') return ((Date.parse(day)-Date.parse(sub.start))/DAY)%2 === 0;
  return sub.weekdays.includes(dayName(day));
};
export function ledger(customer, id, delta, label, day) {
  if (customer.ledger.some(row => row.id === id)) return false;
  if (customer.balance + delta < 0) throw new Error('Insufficient wallet balance');
  customer.balance += delta;
  customer.ledger.unshift({id, delta, label, day});
  return true;
}
export function offerFor(offers, customer, type, day, amount) {
  return offers.filter(o => o.active && o.type === type && o.start <= day && day <= o.end
    && amount >= o.minimum && (o.eligibility === 'all' || customer.newCustomer)
    && customer.uses.filter(u => u.offer === o.id).length < o.limit)
    .map(o => ({id:o.id, name:o.name, saving:type === 'delivery' ? Math.min(amount,o.value) : o.value}))
    .sort((a,b)=>b.saving-a.saving)[0] || null;
}

