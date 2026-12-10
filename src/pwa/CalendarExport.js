const CalendarExport = (() => {
  const text = value => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&');
  const compactDate = date => date.replace(/-/g, '');
  const encoder = new TextEncoder();

  function fold(line) {
    const sections = [];
    let part = '';
    let bytes = 0;
    for (const character of line) {
      const size = encoder.encode(character).length;
      if (bytes + size > 75) {
        sections.push(part);
        part = ' ';
        bytes = 1;
      }
      part += character;
      bytes += size;
    }
    sections.push(part);
    return sections.join('\r\n');
  }

  function create(events, lead, now = new Date()) {
    const timestamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SubLedger//Renewals//EN', 'CALSCALE:GREGORIAN'];
    for (const event of events) {
      const expiry = event.kind === 'recharge-expiry';
      const kind = expiry ? 'Mobile plan expires' : event.kind === 'trial' ? 'Trial ends' : event.kind === 'upfront' ? 'Upfront payment' : event.manual ? 'Manual renewal' : 'Renewal';
      const summary = text(event.item.name + ' · ' + kind);
      lines.push('BEGIN:VEVENT',
        'UID:' + event.item.id + '-' + compactDate(event.date) + '@subledger',
        'DTSTAMP:' + timestamp,
        'DTSTART;VALUE=DATE:' + compactDate(event.date),
        'SUMMARY:' + summary,
        'DESCRIPTION:' + (expiry ? text(event.item.recharge.line + ' · ' + event.item.recharge.operator)
          : event.item.currency + ' ' + (event.remaining / 100).toFixed(2)),
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER:' + (lead ? '-P' + lead + 'D' : 'PT0S'),
        'DESCRIPTION:' + summary,
        'END:VALARM',
        'END:VEVENT');
    }
    return lines.map(fold).join('\r\n') + '\r\nEND:VCALENDAR\r\n';
  }

  return { create };
})();
if (typeof module !== 'undefined') module.exports = CalendarExport;
