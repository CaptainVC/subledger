const test = require('node:test');
const assert = require('node:assert/strict');
const Ledger = require('../src/Domain');

const sub = (overrides = {}) => Ledger.subscription({
  id:'one', name:'A service', amount:120000, start:'2024-01-31', ...overrides
});
const dates = (item, from, until) => Ledger.occurrences(item,from,until).map(event => event.date);
const snapshot = (items, settings = Ledger.defaults) => ({ ...Ledger.blank(), subscriptions:items, settings });

test('monthly recurrences recover the 29th, 30th and 31st after clamping', () => {
  for (const day of [29,30,31]) {
    const start = '2024-01-' + day;
    assert.deepEqual(dates(sub({start}),'2024-01-01','2024-05-01'), [
      start, '2024-02-29', '2024-03-' + day, '2024-04-' + Math.min(day,30)
    ]);
  }
  const item = sub({ renewal:'2025-02-28' });
  assert.deepEqual(dates(item,'2025-02-01','2025-04-01'),['2025-02-28','2025-03-31']);
  const moved = sub({ renewal:'2025-02-15' });
  assert.deepEqual(dates(moved,'2025-02-01','2025-04-01'),['2025-02-15','2025-03-15']);
});

test('annual leap-day recurrence keeps its anchor and falls back in non-leap years', () => {
  assert.deepEqual(dates(sub({ start:'2024-02-29', plan:'annual' }),'2024-01-01','2029-01-01'),
    ['2024-02-29','2025-02-28','2026-02-28','2027-02-28','2028-02-29']);
  const next = sub({ start:'2024-02-29', renewal:'2025-02-28', plan:'annual' });
  assert.deepEqual(dates(next,'2027-01-01','2029-01-01'),['2027-02-28','2028-02-29']);
  assert.throws(() => Ledger.date('2025-02-29'), /valid date/);
});

test('weekly and custom day/month/year intervals preserve schedule', () => {
  assert.deepEqual(dates(sub({ plan:'weekly' }),'2024-02-10','2024-03-01'),['2024-02-14','2024-02-21','2024-02-28']);
  assert.deepEqual(dates(sub({plan:'custom',interval:10,unit:'day'}),'2024-02-01','2024-03-01'),['2024-02-10','2024-02-20']);
  assert.deepEqual(dates(sub({plan:'custom',interval:2,unit:'month'}),'2024-01-01','2024-06-01'),['2024-01-31','2024-03-31','2024-05-31']);
  assert.deepEqual(dates(sub({plan:'custom',interval:2,unit:'year'}),'2026-01-01','2026-02-01'),['2026-01-31']);
  assert.deepEqual(dates(sub({plan:'quarterly'}),'2024-01-01','2024-05-01'),['2024-01-31','2024-04-30']);
});

test('timezone conversion follows Kolkata’s midnight and date math stays date-only', () => {
  const instant = new Date('2025-04-30T18:31:00Z');
  assert.equal(Ledger.today('Asia/Kolkata',instant),'2025-05-01');
  assert.equal(Ledger.today('UTC',instant),'2025-04-30');
  assert.equal(Ledger.addDays('2025-03-09',1),'2025-03-10');
  assert.throws(() => Ledger.settings({ timezone:'Made/Up' }), /timezone/);
});

test('prepaid and lifetime charges are upfront only, with no normalized cost', () => {
  for (const plan of ['prepaid','lifetime']) {
    const item = sub({plan});
    assert.equal(Ledger.monthly(item,'2024-02-01'),0);
    assert.deepEqual(dates(item,'2024-01-01','2025-02-01'),['2024-01-31']);
  }
});

test('trial expiration has zero cost without conversion and starts monthly billing with conversion', () => {
  const trial = sub({ plan:'free-trial', renewal:'2024-02-29' });
  const events = Ledger.occurrences(trial,'2024-02-01','2024-06-01');
  assert.deepEqual(events.map(({kind,date,amount}) => [kind,date,amount]),[['trial','2024-02-29',0]]);
  const converts = { ...trial, convert:true };
  assert.equal(Ledger.monthly(converts,'2024-02-28'),0);
  assert.equal(Ledger.monthly(converts,'2024-02-29'),120000);
  assert.deepEqual(dates(converts,'2024-02-01','2024-04-01'),['2024-02-29','2024-03-29']);
});

test('manual, cancelled, fixed-term, paused and archived stop rules are respected', () => {
  assert.deepEqual(dates(sub({ auto:false, renewal:'2024-02-29' }),'2024-02-01','2025-01-01'),['2024-02-29']);
  assert.deepEqual(dates(sub({ status:'cancelled', cancel:'2024-03-31' }),'2024-02-01','2025-01-01'),['2024-02-29']);
  assert.deepEqual(dates(sub({ plan:'fixed-term', end:'2024-03-31' }),'2024-02-01','2025-01-01'),['2024-02-29','2024-03-31']);
  for (const status of ['paused','archived','cancelled']) {
    assert.deepEqual(dates(sub({status}),'2024-02-01','2025-01-01'),[]);
  }
});

test('12-month rolling cash forecast keeps annual costs upfront and uses effective renewal prices', () => {
  const annual = sub({ plan:'annual', prices:[{ date:'2024-09-01',amount:144000 }] });
  const report = Ledger.report(snapshot([annual]),'2024-02-15');
  assert.equal(report.normalized,100);
  assert.equal(report.months[11].end,'2025-02-15');
  assert.equal(report.months[11].total,1440);
  assert.equal(report.months.slice(0,11).reduce((sum,month) => sum + month.total,0),0);
  assert.equal(report.upcoming[0].date,'2025-01-31');
});

test('recorded payments and refunds are separate, and paid billing dates are excluded from projected charges', () => {
  const item = sub({ payments:[
    {id:'p', date:'2024-02-29', amount:120000, type:'payment'},
    {id:'r', date:'2024-02-29', amount:10000, type:'refund'}
  ] });
  const report = Ledger.report(snapshot([item]),'2024-02-29');
  assert.equal(report.months[0].total,0);
  assert.equal(report.actual,1200);
  assert.equal(report.refunds,100);
  assert.equal(report.upcoming[0].paid,true);
  assert.equal(report.months[1].total,1200);
  const partial = Ledger.report(snapshot([{ ...item, payments:[{ ...item.payments[0], amount:10000 }] }]),'2024-02-29');
  assert.equal(partial.months[0].total,1100);
  assert.equal(partial.upcoming[0].paid,false);
});

test('monthly calendar blends actual activity and unpaid renewals without counting a paid renewal twice', () => {
  const paid = sub({ payments:[
    {id:'a', date:'2024-02-29', amount:70000, type:'payment'},
    {id:'b', date:'2024-02-29', amount:50000, type:'payment'},
    {id:'refund', date:'2024-02-09', amount:2000, type:'refund'},
    {id:'outside', date:'2024-03-01', amount:10000, type:'payment'}
  ] });
  const partial = sub({ id:'partial', name:'Partial plan', payments:[
    {id:'partial', date:'2024-02-29', amount:30000, type:'payment'}
  ] });
  const paused = sub({ id:'paused', status:'paused', payments:[
    {id:'earlier', date:'2024-02-01', amount:10000, type:'payment'}
  ] });
  const events = Ledger.calendarActivity([paid,partial,paused],'2024-02-01','2024-03-01');
  assert.deepEqual(events.map(event => [event.date,event.kind,event.remaining ?? event.amount]),[
    ['2024-02-01','payment',10000], ['2024-02-09','refund',2000],
    ['2024-02-29','payment',70000], ['2024-02-29','payment',50000],
    ['2024-02-29','payment',30000], ['2024-02-29','renewal',90000]
  ]);
});

test('foreign rates are explicit and groups use the reporting currency', () => {
  const item = sub({ currency:'USD', amount:1000, payer:'Self' });
  const missing = Ledger.report(snapshot([item]),'2024-02-01','payer');
  assert.deepEqual(missing.missing,['USD']);
  assert.equal(missing.normalized,0);
  const rated = Ledger.report(snapshot([item],{ ...Ledger.defaults, rates:{USD:85} }),'2024-02-01','payer');
  assert.deepEqual(rated.groups,[['Self',850]]);
});

test('old minor units migrate and a replacement restore retains the local revision sequence', () => {
  const original = sub();
  const { amount, ...old } = original;
  const v1 = { version:1, revision:90, subscriptions:[{ ...old, amountMinor:amount }] };
  const data = Ledger.migrate(v1);
  assert.equal(data.version,3);
  assert.deepEqual(data.subscriptions,[original]);
  const result = Ledger.apply({ ...Ledger.blank(), revision:5 },{ type:'restore',data:v1 });
  assert.equal(result.data.revision,6);
  assert.throws(() => Ledger.migrate({version:999}),/version/);
});

test('CSV quoting, formula protection, and re-import detection preserve source data', () => {
  const item = sub({name:'=sum(4,2)',notes:'First "line"\nSecond line'});
  const csv = Ledger.exportCsv(snapshot([item]));
  assert.match(csv,/"'=sum/);
  assert.deepEqual(Ledger.importCsv(csv,() => 'new'),[item]);
  const result = Ledger.apply(snapshot([item]),{ type:'merge',data:snapshot([{ ...item,id:'other' }]) });
  assert.equal(result.message,'0 imported · 1 duplicates skipped');
  const intentional = Ledger.apply(snapshot([item,{ ...item, id:'duplicate' }]),{ type:'csv',data:[sub({ id:'two', name:'Second' })] });
  assert.equal(intentional.data.subscriptions.length,3);
  assert.throws(() => Ledger.importCsv('name,amount,start\n"open,1,2024-01-01',() => 'new'),/Unclosed/);
});

test('validation prevents malformed amounts, URLs, histories and icon markup', () => {
  for (const value of ['1e3','-1','23.012','']) assert.throws(() => Ledger.toMinor(value), /amount/);
  assert.equal(Ledger.toMinor('19.99'),1999);
  assert.throws(() => sub({ website:'https://example.com@evil.com' }), /website/);
  assert.throws(() => sub({ icon:'data:image/svg+xml;base64,AAAA' }), /icon/);
  assert.throws(() => sub({ prices:[{ date:'2024-04-01',amount:1 },{ date:'2024-04-01',amount:2 }] }), /unique/);
  assert.throws(() => sub({ plan:'fixed-term' }), /end date/);
});

test('reminders have stable channel-specific occurrence keys and lead dates', () => {
  const item = sub({ renewal:'2024-02-29' });
  const prefs = { ...Ledger.defaults, reminder:'email', lead:3 };
  const first = Ledger.reminderCandidates(snapshot([item],prefs),'2024-02-26')[0];
  const second = Ledger.reminderCandidates(snapshot([item],prefs),'2024-02-27')[0];
  assert.equal(first.key,second.key);
  assert.equal(first.notify,'2024-02-26');
  const calendar = Ledger.reminderCandidates(snapshot([item],{...prefs,reminder:'calendar'}),'2024-02-26');
  assert.equal(calendar[0].key,'calendar:one:2024-02-29');
  assert.ok(calendar.length > 1);
});

test('older ledgers reuse their existing labels and removed options stay removed on reload', () => {
  const records = [
    sub({method:'HDFC credit card', beneficiary:'Family', category:'Home'}),
    sub({id:'two', method:'hdfc credit card', payer:'Self', owner:'Parent', category:'Utilities'})
  ];
  const loaded = Ledger.migrate({ ...snapshot(records) });
  assert.deepEqual(loaded.settings.options, {
    method:['HDFC credit card'], beneficiary:['Family'], payer:['Self'], owner:['Parent'], category:['Home']
  });
  const result = Ledger.apply(loaded,{type:'option',field:'method',name:'HDFC credit card',remove:true}).data;
  assert.deepEqual(Ledger.migrate(JSON.parse(JSON.stringify(result))).settings.options.method,[]);
  assert.equal(result.subscriptions[0].method,'HDFC credit card');
});

test('saved options deduplicate, attach to a subscription atomically and survive preference saves', () => {
  const initial = Ledger.apply(Ledger.blank(),{type:'option',field:'method',name:'  UPI AutoPay  '}).data;
  const next = Ledger.apply(initial,{
    type:'save',item:sub({method:'upi autopay', beneficiary:'Family', category:'utilities'}),
    saveOptions:['method','beneficiary','category']
  }).data;
  assert.equal(next.subscriptions[0].method,'UPI AutoPay');
  assert.equal(next.subscriptions[0].category,'Utilities');
  assert.deepEqual(next.settings.options.method,['UPI AutoPay']);
  assert.deepEqual(next.settings.options.beneficiary,['Family']);
  assert.deepEqual(next.settings.options.category,[]);
  const changedTheme = Ledger.apply(next,{type:'settings',settings:{...Ledger.defaults,theme:'dark'}}).data;
  assert.deepEqual(changedTheme.settings.options,next.settings.options);
  const restored = Ledger.apply(Ledger.blank(),{type:'restore',data:JSON.parse(JSON.stringify(changedTheme))}).data;
  assert.deepEqual(restored.settings.options,next.settings.options);
  assert.throws(() => Ledger.apply(initial,{type:'option',field:'__proto__',name:'Other'}),/Invalid option list/);
  assert.throws(() => Ledger.apply(initial,{type:'option',field:'method',name:' '}),/option name/);
});

test('import pulls in reusable labels from new records and backup settings', () => {
  const first = Ledger.apply(Ledger.blank(),{type:'option',field:'owner',name:'Household'}).data;
  const second = Ledger.apply(Ledger.blank(),{type:'csv',data:[sub({method:'Gift card'})]}).data;
  const restored = Ledger.apply(first,{type:'merge',data:second}).data;
  assert.deepEqual(restored.settings.options.owner,['Household']);
  assert.deepEqual(restored.settings.options.method,['Gift card']);
});

test('website input adds HTTPS to bare domains and preserves paths and parameters', () => {
  for (const value of ['example.com/account?q=1', ' http://example.com/account?q=1 ', '//example.com/account?q=1', 'https://example.com/account?q=1']) {
    const website = sub({website:value}).website;
    assert.equal(website,'https://example.com/account?q=1');
    assert.equal(Ledger.host(website),'example.com');
  }
  assert.equal(Ledger.websiteUrl(''), '');
  assert.throws(() => Ledger.websiteUrl('javascript://example.com'), /website/);
  assert.throws(() => Ledger.websiteUrl('example.com@elsewhere.com'), /website/);
});

test('Tech is a built-in category without duplicating an older custom Tech option', () => {
  const data = Ledger.apply(Ledger.blank(),{
    type:'save',item:sub({category:'tech'}),saveOptions:['category']
  }).data;
  assert.ok(Ledger.categories.includes('Tech'));
  assert.equal(data.subscriptions[0].category,'Tech');
  assert.deepEqual(data.settings.options.category,[]);
  assert.deepEqual(Ledger.settings({ options:{ category:['Tech','Home'] } }).options.category,['Home']);
});
