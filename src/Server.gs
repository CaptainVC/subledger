const LEDGER_SHEET = 'SubLedger';
const WIDTH = 7;
const CHUNK = 40000;

function doGet() {
  owner_();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('SubLedger')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function properties_() { return PropertiesService.getScriptProperties(); }

function owner_(scheduled = false) {
  const configured = properties_().getProperty('OWNER_EMAIL');
  const active = Session.getActiveUser().getEmail().toLowerCase();
  const effective = Session.getEffectiveUser().getEmail().toLowerCase();
  if (!configured || configured !== effective || (!scheduled && configured !== active)) throw new Error('Access denied. Sign in with the configured owner account.');
  return configured;
}

// Run from the editor of a private, spreadsheet-bound Apps Script project.
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Run setup from the script editor attached to your private spreadsheet.');
  initializeLedger_(book);
}

// Run from the Apps Script editor for a standalone project. The trailing
// underscore keeps this function private to Apps Script and out of browser RPC.
function setupStandalone_() {
  const sheetId = properties_().getProperty('SHEET_ID');
  if (!sheetId || !/^[a-zA-Z0-9_-]+$/.test(sheetId)) throw new Error('Set the SHEET_ID script property to your private spreadsheet ID.');
  initializeLedger_(SpreadsheetApp.openById(sheetId));
}

function initializeLedger_(book) {
  const active = Session.getActiveUser().getEmail().toLowerCase();
  const effective = Session.getEffectiveUser().getEmail().toLowerCase();
  if (!active || active !== effective) throw new Error('Run setup with the Google account that will own the ledger.');
  locked_(() => {
    const savedOwner = properties_().getProperty('OWNER_EMAIL');
    const savedBook = properties_().getProperty('SHEET_ID');
    if ((savedOwner && savedOwner !== effective) || (savedBook && savedBook !== book.getId())) throw new Error('Ledger already belongs to another account or spreadsheet.');
    const sheet = book.getSheetByName(LEDGER_SHEET) || book.insertSheet(LEDGER_SHEET);
    if (!sheet.getLastRow()) write_(sheet, Ledger.blank(), []);
    else read_(sheet);
    properties_().setProperties({ OWNER_EMAIL: effective, SHEET_ID: book.getId() });
    if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'runReminders_')) {
      ScriptApp.newTrigger('runReminders_').timeBased().everyHours(1).create();
    }
  });
}

function locked_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return callback(); } finally { lock.releaseLock(); }
}

function book_() { return SpreadsheetApp.openById(properties_().getProperty('SHEET_ID')); }
function sheet_() {
  const sheet = book_().getSheetByName(LEDGER_SHEET);
  if (!sheet) throw new Error('The SubLedger sheet is missing. Restore the spreadsheet or use the recovery guide.');
  return sheet;
}

function read_(sheet) {
  const length = sheet.getLastRow();
  if (length < 2) throw new Error('Ledger metadata is missing.');
  const rows = sheet.getRange(2, 1, length - 1, WIDTH).getValues();
  const decode = row => JSON.parse(row.slice(3).map(part => {
    if (!part) return '';
    if (typeof part !== 'string' || !part.startsWith('j:')) throw new Error('Invalid ledger payload.');
    return part.slice(2);
  }).join(''));
  if (rows[0][0] !== 'metadata') throw new Error('Invalid ledger metadata.');
  const metadata = decode(rows[0]);
  const subscriptions = [];
  const claims = [];
  for (const row of rows.slice(1)) {
    if (row[0] === 'subscription') subscriptions.push(decode(row));
    else if (row[0] === 'reminder') claims.push(decode(row));
    else if (row[0]) throw new Error('Unknown row type in SubLedger.');
  }
  return { data: Ledger.migrate({ ...metadata, subscriptions }), claims };
}

function encode_(kind, id, label, value) {
  const json = JSON.stringify(value);
  const row = [kind, 'ID: ' + id, (kind === 'subscription' ? 'Service: ' : 'Label: ') + label];
  let offset = 0;
  while (row.length < WIDTH) {
    let end = Math.min(json.length, offset + CHUNK);
    const boundary = json.charCodeAt(end - 1);
    if (end < json.length && boundary >= 0xD800 && boundary <= 0xDBFF) end--;
    const chunk = json.slice(offset, end);
    row.push(chunk ? 'j:' + chunk : '');
    offset = end;
  }
  if (offset < json.length) throw new Error('A record is too large to store. Reduce its icon or history size.');
  return row;
}

function write_(sheet, data, claims) {
  const { subscriptions, ...metadata } = data;
  const rows = [
    ['Kind','ID','Label','Payload 1','Payload 2','Payload 3','Payload 4'],
    encode_('metadata', 'ledger', 'SubLedger', metadata),
    ...subscriptions.map(item => encode_('subscription', item.id, item.name, item)),
    ...claims.map(claim => encode_('reminder', claim.key, claim.state, claim))
  ];
  while (rows.length < sheet.getLastRow()) rows.push(Array(WIDTH).fill(''));
  if (rows.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
  sheet.getRange(1, 1, rows.length, WIDTH).setValues(rows);
  SpreadsheetApp.flush();
}

function loadLedger() {
  owner_();
  return locked_(() => {
    const data = read_(sheet_()).data;
    return { data, sheetUrl: book_().getUrl(), today: Utilities.formatDate(new Date(), data.settings.timezone, 'yyyy-MM-dd') };
  });
}

function saveLedger(command) {
  owner_();
  if (!command || typeof command !== 'object' || JSON.stringify(command).length > 6500000) throw new Error('Invalid or oversized request.');
  return locked_(() => {
    const sheet = sheet_();
    const { data, claims } = read_(sheet);
    if (command.revision !== data.revision) throw new Error('The ledger changed in another session. Reload before saving again.');
    const result = Ledger.apply(data, command);
    write_(sheet, result.data, claims);
    return result;
  });
}

function discoverIcon(website) {
  owner_();
  const host = Ledger.host(website);
  if (!host) return '';
  const cache = CacheService.getScriptCache();
  const key = 'icon:' + host.slice(0, 180);
  const previous = cache.get(key);
  if (previous !== null) return previous === 'missing' ? '' : previous;
  try {
    const response = UrlFetchApp.fetch('https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(host), {
      followRedirects: false, muteHttpExceptions: true
    });
    let image = response;
    if ([301,302,303,307,308].includes(response.getResponseCode())) {
      const headers = response.getAllHeaders();
      const location = headers.Location || headers.location;
      if (!/^https:\/\/t[0-9]+\.gstatic\.com\/faviconV2\?[^\s]+$/.test(location || '')) return '';
      image = UrlFetchApp.fetch(location, { followRedirects: false, muteHttpExceptions: true });
    }
    if (image.getResponseCode() === 200) {
      const blob = image.getBlob();
      const bytes = blob.getBytes();
      if (bytes.length <= 24000) {
        const result = Ledger.icon('data:' + blob.getContentType().split(';')[0] + ';base64,' + Utilities.base64Encode(bytes));
        cache.put(key, result, 21600);
        return result;
      }
    }
  } catch (_) {
    // A failed lookup leaves the initials or catalog icon in place.
  }
  cache.put(key, 'missing', 3600);
  return '';
}

function runReminders_() {
  const email = owner_(true);
  locked_(() => {
    const sheet = sheet_();
    const { data, claims } = read_(sheet);
    const at = Utilities.formatDate(new Date(), data.settings.timezone, 'yyyy-MM-dd');
    const candidates = Ledger.reminderCandidates(data, at);
    const map = new Map(claims.filter(claim => claim.key.startsWith('calendar:') || claim.date >= Ledger.addDays(at, -45)).map(claim => [claim.key, claim]));
    const persist = () => write_(sheet, data, [...map.values()]);
    const desired = new Map(candidates.filter(event => data.settings.reminder === 'calendar').map(event => [event.key, event]));
    if (desired.size > 350) throw new Error('Too many Calendar renewals in the reminder window.');
    let changed = map.size !== claims.length;
    for (const claim of map.values()) {
      if (!claim.eventId || desired.has(claim.key)) continue;
      if (claim.date >= at) removeCalendar_(claim.eventId);
      map.delete(claim.key);
      changed = true;
    }
    if (changed) persist();

    let calendarEdits = 0;
    for (const event of desired.values()) {
      if (calendarEdits >= 25) break;
      const lead = Math.min(data.settings.lead, 28);
      const fingerprint = JSON.stringify([event.item.name, event.kind, lead, event.manual]);
      let claim = map.get(event.key);
      if (claim?.state === 'sent' && claim.fingerprint === fingerprint) continue;
      if (!claim) {
        claim = { key: event.key, date: event.date, state: 'pending', eventId: Utilities.getUuid().replace(/-/g, '') };
        map.set(event.key, claim);
        persist();
      }
      const body = {
        id: claim.eventId,
        summary: event.item.name + (event.kind === 'trial' ? ' trial ends' : event.manual ? ' manual renewal' : ' billing'),
        start: { date: event.date }, end: { date: Ledger.addDays(event.date, 1) },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: lead * 1440 }] }
      };
      try { Calendar.Events.insert(body, 'primary'); }
      catch (error) {
        if (!/already exists|409/i.test(String(error))) throw error;
        const { id, ...changes } = body;
        Calendar.Events.patch(changes, 'primary', id);
      }
      claim.state = 'sent';
      claim.fingerprint = fingerprint;
      persist();
      calendarEdits++;
    }

    const send = candidates.filter(event => data.settings.reminder === 'email' && event.notify <= at && !map.has(event.key));
    if (!send.length || MailApp.getRemainingDailyQuota() < 1) return;
    for (const event of send) map.set(event.key, { key: event.key, date: event.date, state: 'claimed' });
    persist();
    const message = send.map(({ item, date, amount, kind, manual }) =>
      [date, item.name, kind === 'trial' ? 'Trial ends' : manual ? 'Manual renewal' : 'Scheduled charge', item.currency + ' ' + (amount / 100).toFixed(2)].join('  ·  ')).join('\n');
    MailApp.sendEmail(email, 'SubLedger renewal reminders', message);
    for (const event of send) map.get(event.key).state = 'sent';
    persist();
  });
}

function removeCalendar_(eventId) {
  try { Calendar.Events.remove('primary', eventId); }
  catch (error) {
    if (!/not found|deleted|404|410/i.test(String(error))) throw error;
  }
}
