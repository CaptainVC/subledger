const test = require('node:test');
const assert = require('node:assert/strict');
const Ledger = require('../src/Domain');
const CalendarExport = require('../src/pwa/CalendarExport');

const pack = (fields = {}, info = {}) => Ledger.subscription({
  id:'pack', name:'Prepaid recharge', amount:29900, start:'2026-12-10',
  ...fields,
  recharge:{operator:'Jio',line:'Personal SIM',last4:'0123',purchased:'2026-12-10',
    kind:'base',validity:'days',days:28,outcome:'paid',...info}
});
const ledger = (...subscriptions) => ({ ...Ledger.blank(), subscriptions });

test('prepaid validity includes activation day and supports leap day and exact expiry', () => {
  assert.equal(pack().end,'2027-01-06');
  assert.equal(pack({start:'2024-02-28'},{purchased:'2024-02-27',days:2}).end,'2024-02-29');
  const item = pack({end:'2026-12-31'},{validity:'date'});
  assert.equal(item.end,'2026-12-31');
  assert.equal(Ledger.rechargeState(item,'2026-12-31',item.end),'current');
  assert.equal(Ledger.rechargeState(item,'2027-01-01',item.end),'expired');
  assert.throws(() => pack({start:'2026-12-09'}),/Activation must/);
  assert.throws(() => pack({}, {last4:'1234567890'}),/last four digits/);
  assert.throws(() => pack({}, {kind:'base',validity:'base'}),/needs its own validity/);
});

test('queued purchases are paid once without forecasting any charge or unknown expiry', () => {
  const unknown = pack({start:''},{queued:true});
  const queued = pack({id:'future',start:'2027-01-01'});
  const result = Ledger.report(ledger(unknown,queued),'2026-12-10');
  assert.equal(unknown.end,'');
  assert.equal(Ledger.rechargeState(unknown,'2026-12-10',unknown.end),'queued');
  assert.equal(Ledger.rechargeState(queued,'2026-12-10',queued.end),'queued');
  assert.equal(result.rechargePaid,598);
  assert.equal(result.actual,598);
  assert.equal(result.normalized,0);
  assert.equal(result.active,0);
  assert.equal(result.upcoming.length,0);
  assert.ok(result.months.every(item => item.total === 0));
  const events = Ledger.rechargeEvents([unknown,queued],'2026-12-01','2027-02-01',true);
  assert.deepEqual(events.map(event => event.kind),['recharge-purchase','recharge-expiry','recharge-purchase']);
  assert.equal(events.find(event => event.kind === 'recharge-expiry').date,'2027-01-28');
});

test('add-ons inherit the matching base expiry and never use another SIM or pending pack', () => {
  const base = pack();
  const different = pack({id:'different',start:'2026-12-11'},{days:90,last4:'5555'});
  const pending = pack({id:'pending',start:'2026-12-11'},{days:56,outcome:'pending'});
  const addon = pack({id:'addon',start:'2026-12-11'},{kind:'data',validity:'base'});
  assert.equal(Ledger.rechargeEnd(addon,[base,different,pending,addon]),base.end);
  assert.equal(Ledger.rechargeEnd(addon,[different,pending,addon]),'');
  const unspecified = pack({id:'unspecified',start:'2026-12-11'},{kind:'data',validity:'base',last4:''});
  assert.equal(Ledger.rechargeEnd(unspecified,[base,different,unspecified]),'');
  assert.equal(Ledger.rechargeState(addon,'2026-12-11',''),'logged');
  const text = CalendarExport.create(Ledger.rechargeEvents([base,addon],'2026-12-20','2027-02-01'),3);
  assert.match(text,/Mobile plan expires/);
  assert.match(text,/DESCRIPTION:Personal SIM · Jio/);
  assert.match(text,/DTSTART;VALUE=DATE:20270106/);
});

test('pending and failed payments stay out of spending and refunds count on their own date', () => {
  const one = pack({id:'refunded'},{outcome:'refunded',refundDate:'2027-01-01'});
  const two = pack({id:'pending'},{outcome:'pending'});
  const three = pack({id:'failed'},{outcome:'failed'});
  const data = ledger(one,two,three);
  const december = Ledger.report(data,'2026-12-20');
  assert.equal(december.rechargePaid,299);
  assert.equal(december.rechargeRefunds,0);
  assert.equal(Ledger.report(data,'2027-01-01').refunds,299);
  assert.equal(Ledger.rechargeEvents(data.subscriptions,'2026-12-10','2027-02-01').length,0);
});

test('monthly calendar shows recharge dates in order without carrying purchases into the next month', () => {
  const active = pack({id:'active',start:'2027-01-01'},{days:4});
  const refunded = pack({id:'refunded'},{outcome:'refunded',refundDate:'2027-01-02'});
  const failed = pack({id:'failed'},{outcome:'failed'});
  const data = [active,refunded,failed];
  assert.deepEqual(Ledger.calendarActivity(data,'2026-12-01','2027-01-01').map(event => event.kind),[
    'recharge-purchase','recharge-purchase','recharge-failed'
  ]);
  assert.deepEqual(Ledger.calendarActivity(data,'2027-01-01','2027-02-01').map(event => [event.date,event.kind]),[
    ['2027-01-01','recharge-activation'], ['2027-01-02','refund'], ['2027-01-04','recharge-expiry']
  ]);
});

test('recharge details survive JSON and CSV backups, and older backups still load', () => {
  const legacy = { ...Ledger.blank(), version:2 };
  assert.equal(Ledger.migrate(legacy).version,3);
  const item = pack({}, { reference:'UPI-123', data:'1.5 GB/day', talktime:'₹20', calls:'Unlimited', sms:'100/day' });
  assert.deepEqual(Ledger.importCsv(Ledger.exportCsv(ledger(item)),() => 'unused'),[item]);
  assert.deepEqual(Ledger.migrate(JSON.parse(JSON.stringify(ledger(item)))).subscriptions,[item]);
  const sameReceipt = { ...item, id:'another' };
  assert.equal(Ledger.apply(ledger(item),{type:'merge',data:ledger(sameReceipt)}).data.subscriptions.length,1);
  const repeated = pack({id:'repeat'});
  assert.equal(Ledger.apply(ledger(pack()),{type:'merge',data:ledger(repeated)}).data.subscriptions.length,2);
});
