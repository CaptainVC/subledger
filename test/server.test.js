const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Ledger = require('../src/Domain');

const owner = 'owner@example.com';
const today = '2026-12-09';
const source = fs.readFileSync('src/Server.gs', 'utf8');

function fixture() {
  const properties = new Map();
  let rows = [];
  let writes = 0;
  let lock = false;
  let active = owner;
  let trigger = false;
  let sends = 0;
  let failMail = false;
  let serial = 0;
  const calendar = new Map();
  const sheet = {
    getLastRow: () => rows.findLastIndex(row => row.some(Boolean)) + 1,
    getMaxRows: () => 1000,
    getRange(start, column, length, width) {
      assert.equal(column, 1);
      assert.equal(width, 7);
      return {
        getValues: () => rows.slice(start - 1, start - 1 + length),
        setValues(values) {
          assert.equal(lock,true);
          assert.equal(start,1);
          assert.equal(length,values.length);
          assert.ok(values.every(row => row.length === width && row.every(value => !value.startsWith('='))));
          rows = values;
          writes++;
        }
      };
    }
  };
  const book = { getSheetByName:() => sheet, getId:() => 'private-sheet', getUrl:() => 'https://docs.google.com/spreadsheets/d/private-sheet' };
  const app = vm.createContext({
    Ledger,
    Session:{ getActiveUser:() => ({getEmail:() => active}), getEffectiveUser:() => ({getEmail:() => owner}) },
    PropertiesService:{ getScriptProperties:() => ({
      getProperty:key => properties.get(key), setProperties:values => Object.entries(values).forEach(([key,value]) => properties.set(key,value))
    }) },
    LockService:{ getScriptLock:() => ({
      waitLock:() => { assert.equal(lock,false); lock = true; },
      releaseLock:() => { lock = false; }
    }) },
    SpreadsheetApp:{ getActiveSpreadsheet:() => book, openById:id => { assert.equal(id,'private-sheet'); return book; }, flush:() => {} },
    ScriptApp:{ getProjectTriggers:() => trigger ? [{getHandlerFunction:() => 'runReminders_'}] : [],
      newTrigger:() => ({timeBased:() => ({everyHours:() => ({create:() => { trigger = true; }})})})
    },
    Utilities:{formatDate:() => today, getUuid:() => '00000000-0000-0000-0000-' + String(++serial).padStart(12,'0')},
    MailApp:{ getRemainingDailyQuota:() => 1, sendEmail(recipient) {
      assert.equal(recipient,owner);
      sends++;
      if (failMail) throw new Error('Delivery outcome unknown');
    } },
    Calendar:{Events:{
      insert(body) { if (calendar.has(body.id)) throw new Error('409 already exists'); calendar.set(body.id,body); },
      patch(changes, calendarId, id) { calendar.set(id,{id,...changes}); },
      remove(calendarId,id) { calendar.delete(id); }
    }}
  });
  vm.runInContext(source,app);
  return { app, calendar, setActive:value => { active = value; }, setMailFailure:() => { failMail = true; },
    sends:() => sends, writes:() => writes, rows:() => rows };
}
const item = overrides => Ledger.subscription({ id:'id1', name:'=SENSITIVE(1)', amount:19900, start:today, ...overrides });
const save = (app, type, fields) => app.saveLedger({ type, revision: app.loadLedger().data.revision, ...fields });

test('owner setup is idempotent and owner checks fail closed across RPCs', () => {
  const { app, setActive, writes } = fixture();
  assert.throws(() => app.loadLedger(),/Access denied/);
  app.setup();
  app.setup();
  assert.equal(writes(),1);
  assert.equal(app.loadLedger().today,today);
  for (const user of ['', 'other@example.com']) {
    setActive(user);
    assert.throws(() => app.loadLedger(), /Access denied/);
    assert.throws(() => app.saveLedger({}), /Access denied/);
    assert.throws(() => app.discoverIcon('https://example.com'), /Access denied/);
  }
});

test('sheet writes survive chunk boundaries, formula text, stale revisions and deletion', () => {
  const { app, rows, writes } = fixture();
  app.setup();
  const record = item({
    icon:'data:image/png;base64,' + 'A'.repeat(32000),
    payments:Array.from({length:45},(_,index) => ({ id:'p' + index, amount:1, date:today, type:'payment', note:'a'.repeat(300) }))
  });
  save(app,'save',{item:record});
  assert.match(rows()[2][2],/^Service: =/);
  assert.ok(rows()[2][4].startsWith('j:'));
  assert.deepEqual(JSON.parse(JSON.stringify(app.loadLedger().data.subscriptions[0])),record);
  assert.throws(() => app.saveLedger({ type:'delete', revision:0, id:record.id }),/changed/);
  assert.equal(writes(),2);
  save(app,'delete',{id:record.id});
  assert.equal(app.loadLedger().data.subscriptions.length,0);
  assert.equal(rows()[2].every(value => value === ''),true);
});

test('email reminders deduplicate between runs and across a same-sheet restore', () => {
  const { app, sends } = fixture();
  app.setup();
  save(app,'save',{item:item({auto:false,renewal:'2026-12-11'})});
  save(app,'settings',{settings:{...Ledger.defaults,reminder:'email'}});
  const backup = app.loadLedger().data;
  app.runReminders_();
  app.runReminders_();
  save(app,'restore',{data:backup});
  app.runReminders_();
  assert.equal(sends(),1);
});

test('unknown email delivery outcome is not retried automatically', () => {
  const { app, sends, setMailFailure } = fixture();
  app.setup();
  save(app,'save',{item:item({auto:false})});
  save(app,'settings',{settings:{...Ledger.defaults,reminder:'email'}});
  setMailFailure();
  assert.throws(() => app.runReminders_(),/unknown/);
  app.runReminders_();
  assert.equal(sends(),1);
});

test('Calendar updates the existing all-day event and removes paused renewals', () => {
  const { app, calendar } = fixture();
  app.setup();
  save(app,'save',{item:item({auto:false,renewal:'2026-12-11'})});
  save(app,'settings',{settings:{...Ledger.defaults,reminder:'calendar'}});
  app.runReminders_();
  app.runReminders_();
  assert.equal(calendar.size,1);
  const [id,event] = [...calendar.entries()][0];
  assert.equal(event.start.date,'2026-12-11');
  assert.equal(event.end.date,'2026-12-12');
  save(app,'save',{item:item({name:'Renamed',auto:false,renewal:'2026-12-11'})});
  app.runReminders_();
  assert.match(calendar.get(id).summary,/Renamed/);
  save(app,'save',{item:item({status:'paused',auto:false,renewal:'2026-12-11'})});
  app.runReminders_();
  assert.equal(calendar.size,0);
});

test('standalone editor setup requires a spreadsheet ID and matching owner session', () => {
  const { app, setActive, writes } = fixture();
  assert.throws(() => app.setupStandalone_(), /SHEET_ID/);
  app.properties_().setProperties({ SHEET_ID: 'private-sheet' });
  setActive('other@example.com');
  assert.throws(() => app.setupStandalone_(), /account/);
  setActive(owner);
  app.setupStandalone_();
  assert.equal(writes(),1);
  assert.equal(app.loadLedger().data.subscriptions.length,0);
});
