const test = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../src/pwa/CalendarExport');

test('calendar exports date-only renewals, stable IDs, escaped names and alert lead time', () => {
  const result = calendar.create([{
    item: { id: 'netflix', name: 'Name, plan; VIP\n' + 'न'.repeat(38), currency: 'INR' },
    date: '2026-12-31', kind: 'renewal', manual: true, remaining: 25900
  }], 3, new Date('2026-12-09T00:00:00Z'));
  assert.ok(result.endsWith('END:VCALENDAR\r\n'));
  assert.ok(result.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  const unfolded = result.replace(/\r\n /g, '');
  assert.match(unfolded, /UID:netflix-20261231@subledger/);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20261231/);
  assert.match(unfolded, /DTSTAMP:20261209T000000Z/);
  assert.ok(unfolded.includes('SUMMARY:Name\\, plan\\; VIP\\n'));
  assert.match(unfolded, /DESCRIPTION:INR 259\.00/);
  assert.match(unfolded, /TRIGGER:-P3D/);
});
