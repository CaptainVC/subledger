var Ledger = (() => {
  const DAY = 86400000;
  const VERSION = 3;
  const plans = ['monthly', 'quarterly', 'annual', 'weekly', 'custom', 'fixed-term', 'prepaid', 'lifetime', 'free-trial'];
  const statuses = ['active', 'paused', 'cancelled', 'archived'];
  const categories = ['Entertainment', 'Productivity', 'Tech', 'Utilities', 'Health & Fitness', 'Shopping', 'Education', 'Other'];
  const optionLimits = { method:100, beneficiary:100, payer:100, owner:100, category:70 };
  const optionFields = Object.keys(optionLimits);
  const maxOptions = 150;
  const rechargeKinds = { base:'Base plan', data:'Data add-on', talktime:'Talktime', roaming:'Roaming pack', other:'Other pack' };
  const rechargeOutcomes = { paid:'Paid', pending:'Payment pending', failed:'Failed', refunded:'Refunded' };
  const rechargeValidity = { days:'Number of days', date:'Exact expiry date', base:'Ends with base plan', none:'No tracked expiry' };
  const rechargeOperators = ['Jio','Airtel','Vi','BSNL','MTNL','Other'];
  const defaults = { currency: 'INR', timezone: 'Asia/Kolkata', theme: 'light', rates: {}, reminder: 'off', lead: 3 };
  const blank = () => ({ version: VERSION, revision: 0, settings: { ...defaults, rates: {}, options:normalizeOptions() }, subscriptions: [] });
  const fail = message => { throw new Error(message); };
  const plain = (value, limit, field) => {
    if (value == null) return '';
    if (typeof value !== 'string' || value.length > limit) fail('Invalid ' + field + '.');
    return value.trim();
  };
  const choice = (value, choices, field) => choices.includes(value) ? value : fail('Invalid ' + field + '.');
  const integer = (value, min, max, field) => Number.isSafeInteger(value) && value >= min && value <= max ? value : fail('Invalid ' + field + '.');
  const list = (value, max, field) => Array.isArray(value) && value.length <= max ? value : fail('Invalid ' + field + '.');
  const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
  function normalizeOptions(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid saved options.');
    return Object.fromEntries(optionFields.map(field => {
      const values = list(input[field] ?? [], maxOptions, 'saved options');
      return [field, collectOptions(field, values)];
    }));
  }
  function collectOptions(field, values) {
    const builtIn = field === 'category' ? categories : [];
    const seen = new Set(builtIn.map(name => name.toLowerCase()));
    const options = [];
    for (const value of values) {
      const name = plain(value, optionLimits[field], 'option name');
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      options.push(name);
      if (options.length === maxOptions) break;
    }
    return options;
  }
  function optionsFromRows(options, subscriptions) {
    return Object.fromEntries(optionFields.map(field => [
      field, collectOptions(field, [...options[field], ...subscriptions.map(item => item[field])])
    ]));
  }
  function addOption(options, field, value) {
    choice(field, optionFields, 'option list');
    const name = plain(value, optionLimits[field], 'option name');
    if (!name) fail('Enter an option name.');
    const available = field === 'category' ? [...categories, ...options[field]] : options[field];
    const existing = available.find(candidate => sameName(candidate, name));
    if (existing) return existing;
    if (options[field].length >= maxOptions) fail('This list is full. Remove a saved option before adding another.');
    options[field].push(name);
    return name;
  }
  const identifier = value => /^[a-zA-Z0-9_-]{1,80}$/.test(plain(value, 80, 'record ID')) ? value : fail('Invalid record ID.');
  const currency = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : fail('Use a three-letter currency code.');
  const stamp = value => Date.parse(value + 'T00:00:00Z');
  const iso = time => new Date(time).toISOString().slice(0, 10);
  const date = (value, required = false) => {
    if (value == null || value === '') return required ? fail('A date is required.') : '';
    if (typeof value !== 'string' || !/^[2][0-9]{3}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(stamp(value)) || iso(stamp(value)) !== value) fail('Use a valid date between 2000 and 2999.');
    return value;
  };
  const day = value => Number(value.slice(8));
  const addDays = (value, days) => iso(stamp(value) + days * DAY);
  const daysBetween = (from, to) => (stamp(to) - stamp(from)) / DAY;
  function addMonths(value, months, anchor = day(value)) {
    const [year, month] = value.split('-').map(Number);
    const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
    return iso(Date.UTC(year, month - 1 + months, Math.min(anchor, last)));
  }
  function today(timezone, time = new Date()) {
    if (typeof Utilities !== 'undefined') {
      const zones = /* IANA_ZONES */ ['Asia/Kolkata', 'Asia/Calcutta', 'UTC', 'America/New_York', 'Europe/London'];
      if (!zones.includes(timezone)) fail('Use a valid IANA timezone.');
      return Utilities.formatDate(time, timezone, 'yyyy-MM-dd');
    }
    const parts = new Intl.DateTimeFormat('en', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(time);
    const get = type => parts.find(part => part.type === type).value;
    return [get('year'), get('month'), get('day')].join('-');
  }
  function settings(input = {}) {
    const result = { ...defaults, ...input };
    const timezone = plain(result.timezone, 80, 'timezone');
    if (!timezone) fail('Enter an IANA timezone.');
    try { today(timezone); } catch (_) { fail('Use a valid IANA timezone.'); }
    const rates = {};
    if (!result.rates || typeof result.rates !== 'object' || Array.isArray(result.rates) || Object.keys(result.rates).length > 100) fail('Invalid exchange rates.');
    for (const [code, rate] of Object.entries(result.rates)) {
      if (!Number.isFinite(rate) || rate <= 0 || rate > 100000) fail('Exchange rates must be positive numbers up to 100,000.');
      rates[currency(code)] = rate;
    }
    return { currency: currency(result.currency), timezone, theme: choice(result.theme, ['light', 'dark', 'system'], 'theme'), rates, reminder: choice(result.reminder, ['off', 'email', 'calendar'], 'reminder mode'), lead: integer(result.lead, 0, 30, 'lead time'), options:normalizeOptions(result.options) };
  }
  function amount(value) { return integer(value, 0, 100000000000, 'amount'); }
  function toMinor(value) {
    if (!/^\d+(\.\d{1,2})?$/.test(String(value))) fail('Enter an amount with up to two decimal places.');
    return amount(Math.round(Number(value) * 100));
  }
  function icon(value) {
    const result = plain(value, 35000, 'icon');
    if (result && !/^data:image\/(png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/.test(result)) fail('Upload a small PNG, JPEG, WebP, GIF or ICO icon.');
    return result;
  }
  function host(value) {
    return /^https:\/\/([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+)(?::\d+)?(?:[/?#][^\s<>"']*)?$/i.exec(value)?.[1].toLowerCase() || '';
  }
  function websiteUrl(value) {
    const website = plain(value, 400, 'website');
    if (!website) return '';
    const normalized = 'https://' + website.replace(/^(?:https?:)?\/\//i, '');
    if (normalized.length > 400 || !host(normalized)) fail('Enter a website such as example.com.');
    return normalized;
  }
  function rechargeDetails(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid mobile recharge.');
    const purchased = date(input.purchased, true);
    const operator = plain(input.operator, 60, 'operator');
    const line = plain(input.line, 80, 'mobile line');
    if (!operator || !line) fail('Enter the operator and a name for this mobile line.');
    const last4 = plain(input.last4, 4, 'last four digits');
    if (last4 && !/^\d{4}$/.test(last4)) fail('Enter only the last four digits of the mobile number.');
    const kind = choice(input.kind || 'base', Object.keys(rechargeKinds), 'pack type');
    const validity = choice(input.validity || 'none', Object.keys(rechargeValidity), 'validity type');
    if (kind === 'base' && validity === 'base') fail('A base plan needs its own validity.');
    const outcome = choice(input.outcome || 'paid', Object.keys(rechargeOutcomes), 'recharge outcome');
    const refundDate = outcome === 'refunded' ? date(input.refundDate, true) : '';
    if (refundDate && refundDate < purchased) fail('The refund date must be on or after the purchase date.');
    return {
      operator, line, last4, kind, purchased, validity, outcome, refundDate,
      queued: input.queued === true,
      days: validity === 'days' ? integer(input.days, 1, 1095, 'validity days') : null,
      data: plain(input.data, 80, 'data allowance'), calls: plain(input.calls, 80, 'call allowance'),
      sms: plain(input.sms, 80, 'SMS allowance'), talktime: plain(input.talktime, 80, 'talktime credit'),
      reference: plain(input.reference, 120, 'recharge reference')
    };
  }
  function subscription(input) {
    if (!input || typeof input !== 'object') fail('Invalid subscription.');
    const name = plain(input.name, 120, 'service name');
    if (!name) fail('Enter a service name.');
    const recharge = input.recharge == null ? null : rechargeDetails(input.recharge);
    const start = recharge?.queued ? recharge.purchased : date(input.start, true);
    if (recharge && start < recharge.purchased) fail('Activation must be on or after the recharge purchase.');
    const plan = recharge ? 'prepaid' : choice(input.plan || 'monthly', plans, 'billing cycle');
    const renewal = recharge ? '' : date(input.renewal);
    const end = !recharge || recharge.validity === 'date' ? date(input.end, recharge?.validity === 'date')
      : recharge.validity === 'days' && !recharge.queued ? date(addDays(start, recharge.days - 1), true) : '';
    const cancel = recharge ? '' : date(input.cancel);
    if ([renewal, end, cancel].some(value => value && value < start)) fail('Billing, end and cancellation dates must follow the start date.');
    if (plan === 'fixed-term' && !end) fail('Enter the fixed term end date.');
    if (plan === 'free-trial' && !renewal) fail('Enter the trial expiration date.');
    const website = websiteUrl(input.website);
    const prices = list(input.prices ?? [], 150, 'price history').map(item => ({ date: date(item.date, true), amount: amount(item.amount) })).sort((a,b) => a.date.localeCompare(b.date));
    if (new Set(prices.map(item => item.date)).size !== prices.length) fail('Each price needs a unique effective date.');
    const payments = list(input.payments ?? [], 250, 'payment history').map(item => ({
      id: identifier(item.id), date: date(item.date, true), amount: integer(item.amount, 1, 100000000000, 'payment amount'),
      type: choice(item.type, ['payment','refund'], 'payment type'), note: plain(item.note, 300, 'payment memo')
    }));
    if (new Set(payments.map(item => item.id)).size !== payments.length) fail('Duplicate payment ID.');
    return {
      id: identifier(input.id), name, website, icon: icon(input.icon), amount: amount(input.amount),
      currency: currency(input.currency || 'INR'), start, renewal, end, cancel, plan,
      interval: integer(input.interval ?? 1, 1, 730, 'interval'), unit: choice(input.unit || 'month', ['day','week','month','year'], 'interval unit'),
      anchor: input.anchor == null ? null : integer(input.anchor, 1, 31, 'anchor day'),
      status: choice(input.status || 'active', statuses, 'status'),
      auto: !recharge && input.auto !== false, convert: !recharge && input.convert === true,
      category: plain(input.category, 70, 'category') || 'Other', tags: plain(input.tags, 250, 'tags'),
      beneficiary: plain(input.beneficiary, 100, 'beneficiary'), payer: plain(input.payer, 100, 'payer'),
      owner: plain(input.owner, 100, 'account owner'), method: plain(input.method, 100, 'payment method'),
      notes: plain(input.notes, 2500, 'notes'), prices, payments, ...(recharge ? { recharge } : {})
    };
  }
  function migrate(input) {
    if (!input || ![1, 2, VERSION].includes(input.version)) fail('Unsupported backup version.');
    const subscriptions = list(input.subscriptions, 500, 'subscription list').map(item => {
      if (input.version === 1 && item.amountMinor != null) return subscription({ ...item, amount: item.amountMinor });
      return subscription(item);
    });
    if (new Set(subscriptions.map(item => item.id)).size !== subscriptions.length) fail('Duplicate subscription IDs in backup.');
    const preferences = settings(input.settings);
    if (input.settings?.options === undefined) preferences.options = optionsFromRows(preferences.options, subscriptions);
    const data = { version: VERSION, revision: integer(input.revision ?? 0, 0, Number.MAX_SAFE_INTEGER, 'revision'), settings: preferences, subscriptions };
    const encoded = encodeURIComponent(JSON.stringify(data));
    if (encoded.replace(/%[a-f0-9]{2}/gi, 'x').length > 6000000) fail('Ledger exceeds the 6 MB backup limit. Reduce the size of your icons or attachments.');
    return data;
  }
  const fingerprint = item => item.recharge
    ? ['recharge',item.recharge.line.toLowerCase(),item.recharge.operator.toLowerCase(),item.recharge.last4,
      item.recharge.reference ? 'reference:' + item.recharge.reference.toLowerCase() : item.id].join('\u001f')
    : [item.name.toLowerCase().replace(/\s+/g, ' '), item.start, item.plan, item.currency, item.amount, item.owner.toLowerCase(), item.beneficiary.toLowerCase(), item.payer.toLowerCase(), item.interval, item.unit].join('\u001f');
  function merge(current, incoming) {
    const backup = migrate(incoming);
    const options = Object.fromEntries(optionFields.map(field => [
      field, collectOptions(field, [...current.settings.options[field], ...backup.settings.options[field]])
    ]));
    return append({ ...current, settings:{ ...current.settings, options } }, backup.subscriptions);
  }
  function append(current, items) {
    const ids = new Set(current.subscriptions.map(item => item.id));
    const keys = new Set(current.subscriptions.map(fingerprint));
    const additions = [];
    let skipped = 0;
    for (const item of items) {
      const key = fingerprint(item);
      if (ids.has(item.id) || keys.has(key)) { skipped++; continue; }
      ids.add(item.id);
      keys.add(key);
      additions.push(item);
    }
    const options = optionsFromRows(current.settings.options, additions);
    return { data: migrate({ ...current, settings:{ ...current.settings, options }, subscriptions: [...current.subscriptions, ...additions] }), added: additions.length, skipped };
  }
  function apply(current, command) {
    let data = { ...current, settings:settings(current.settings), subscriptions: [...current.subscriptions] };
    let message;
    switch (command.type) {
      case 'save': {
        const item = subscription(command.item);
        for (const field of list(command.saveOptions ?? [], optionFields.length, 'option lists')) {
          choice(field, optionFields, 'option list');
          item[field] = addOption(data.settings.options, field, item[field]);
        }
        const index = data.subscriptions.findIndex(row => row.id === item.id);
        if (index >= 0) {
          const before = data.subscriptions[index];
          if (before.currency !== item.currency && (before.prices.length || before.payments.length)) fail('Keep the original currency for subscriptions with financial history.');
          data.subscriptions[index] = item;
        } else data.subscriptions.push(item);
        break;
      }
      case 'delete':
        data.subscriptions = data.subscriptions.filter(item => item.id !== command.id);
        break;
      case 'settings':
        data.settings = settings({ ...command.settings, options:data.settings.options });
        break;
      case 'option': {
        const field = choice(command.field, optionFields, 'option list');
        const options = data.settings.options;
        if (command.remove === true) {
          const name = plain(command.name, optionLimits[field], 'option name');
          options[field] = options[field].filter(value => !sameName(value, name));
        } else addOption(options, field, command.name);
        break;
      }
      case 'merge':
      case 'csv': {
        const result = command.type === 'merge' ? merge(data, command.data) : append(data, command.data.map(subscription));
        data = result.data;
        message = result.added + ' imported · ' + result.skipped + ' duplicates skipped';
        break;
      }
      case 'restore':
        data = migrate(command.data);
        break;
      default: fail('Unknown action.');
    }
    return { data: migrate({ ...data, revision: current.revision + 1 }), message };
  }
  function cadence(item) {
    if (item.plan === 'custom') {
      if (item.unit === 'day' || item.unit === 'week') return { days: item.interval * (item.unit === 'week' ? 7 : 1) };
      return { months: item.interval * (item.unit === 'year' ? 12 : 1) };
    }
    if (item.plan === 'weekly') return { days: 7 };
    if (['prepaid','lifetime'].includes(item.plan)) return {};
    return { months: { quarterly: 3, annual: 12 }[item.plan] || 1 };
  }
  const price = (item, at) => item.prices.reduce((value, point) => point.date <= at ? point.amount : value, item.amount);
  const projectedStatus = item => item.status === 'active' || (item.status === 'cancelled' && item.cancel);
  const eligible = (item, at) => projectedStatus(item) && (!item.end || at <= item.end) && (!item.cancel || at < item.cancel);
  function sameLine(a, b) {
    return sameName(a.operator, b.operator) && sameName(a.line, b.line) && a.last4 === b.last4;
  }
  function rechargeEnd(item, records) {
    const pack = item.recharge;
    if (pack.queued || pack.outcome !== 'paid') return '';
    if (pack.validity !== 'base') return item.end;
    const base = records.filter(row => row.recharge?.kind === 'base' && row.recharge.outcome === 'paid' && !row.recharge.queued &&
      sameLine(pack,row.recharge) && row.start <= item.start && row.end >= item.start)
      .sort((a,b) => b.start.localeCompare(a.start) || b.recharge.purchased.localeCompare(a.recharge.purchased))[0];
    return base?.end || '';
  }
  function rechargeState(item, at, end) {
    if (item.recharge.outcome !== 'paid') return item.recharge.outcome;
    if (item.recharge.queued || item.start > at) return 'queued';
    if (end) return end < at ? 'expired' : 'current';
    return 'logged';
  }
  function rechargeEvents(records, from, until, includePurchases = false) {
    const inRange = value => value && value >= from && value < until;
    return records.filter(item => item.recharge).flatMap(item => {
      const { purchased, outcome } = item.recharge;
      const end = rechargeEnd(item, records);
      const events = [];
      if (inRange(end)) events.push({ date:end,item,amount:0,remaining:0,kind:'recharge-expiry' });
      if (includePurchases && ['paid','refunded'].includes(outcome) && inRange(purchased)) {
        events.push({ date:purchased,item,amount:item.amount,remaining:0,paid:true,kind:'recharge-purchase' });
      }
      return events;
    });
  }
  function occurrences(item, from, until) {
    if (item.recharge || !projectedStatus(item) || from >= until) return [];
    const oneTime = ['prepaid','lifetime'].includes(item.plan);
    const seed = oneTime ? item.start : item.renewal || item.start;
    const unit = cadence(item);
    const trial = item.plan === 'free-trial';
    const clampedStart = unit.months && !trial && seed === addMonths(seed, 0, day(item.start));
    const anchor = item.anchor || (clampedStart ? day(item.start) : day(seed));
    const result = [];
    // Jump directly near the beginning of the requested window.
    const monthsBetween = (Number(from.slice(0,4)) - Number(seed.slice(0,4))) * 12 + Number(from.slice(5,7)) - Number(seed.slice(5,7));
    let index = 0;
    if (unit.days) index = Math.max(0, Math.floor((stamp(from) - stamp(seed)) / DAY / unit.days));
    if (unit.months) index = Math.max(0, Math.floor(monthsBetween / unit.months) - 1);
    const atIndex = n => n === 0 ? seed : unit.days ? addDays(seed, n * unit.days) : addMonths(seed, n * unit.months, anchor);
    if (!item.auto || (trial && !item.convert)) index = 0;
    for (let at = atIndex(index); at < until && eligible(item, at); at = atIndex(++index)) {
      if (at >= from) result.push({ date: at, item, amount: trial && !item.convert ? 0 : price(item, at), kind: trial && index === 0 ? 'trial' : oneTime ? 'upfront' : 'renewal', manual: !item.auto && !oneTime });
      if (oneTime || !item.auto || (trial && !item.convert)) break;
    }
    return result;
  }
  function calendarActivity(records, from, until) {
    const includes = value => value && value >= from && value < until;
    const events = rechargeEvents(records, from, until, true);
    for (const item of records) {
      if (item.recharge) {
        const { purchased, refundDate, queued, outcome } = item.recharge;
        if (includes(refundDate)) events.push({ date:refundDate, item, amount:item.amount, kind:'refund' });
        if (includes(purchased) && ['failed','pending'].includes(outcome)) {
          events.push({ date:purchased, item, amount:item.amount, kind:'recharge-' + outcome });
        }
        if (outcome === 'paid' && !queued && item.start !== purchased && includes(item.start)) {
          events.push({ date:item.start, item, kind:'recharge-activation' });
        }
        continue;
      }
      const payments = new Map();
      for (const payment of item.payments) {
        if (!includes(payment.date)) continue;
        events.push({ date:payment.date, item, amount:payment.amount, kind:payment.type, paid:payment.type === 'payment' });
        if (payment.type === 'payment') payments.set(payment.date, (payments.get(payment.date) || 0) + payment.amount);
      }
      for (const event of occurrences(item, from, until)) {
        const remaining = Math.max(0, event.amount - (payments.get(event.date) || 0));
        if (remaining || event.amount === 0) events.push({ ...event, remaining });
      }
    }
    return events.sort((a,b) => a.date.localeCompare(b.date) || a.item.name.localeCompare(b.item.name));
  }
  function monthly(item, at) {
    if (item.recharge || !eligible(item, at) || item.start > at || item.plan === 'free-trial' && (!item.convert || at < item.renewal)) return 0;
    const unit = cadence(item);
    if (unit.months) return price(item, at) / unit.months;
    if (unit.days) return price(item, at) * 365.2425 / (12 * unit.days);
    return 0;
  }
  function reporting(value, source, prefs) {
    if (!value) return 0;
    if (source === prefs.currency) return value / 100;
    return prefs.rates[source] ? value * prefs.rates[source] / 100 : null;
  }
  function report(data, at, dimension = 'category') {
    const { settings: prefs, subscriptions } = data;
    const start = at.slice(0,7) + '-01';
    const periods = Array.from({ length: 12 }, (_, i) => ({ date: addMonths(at, i), end: addMonths(at, i + 1), total: 0 }));
    const until = addMonths(at, 12);
    const missing = new Set();
    const groups = new Map();
    const convert = (value, source) => {
      const result = reporting(value, source, prefs);
      if (result === null) missing.add(source);
      return result || 0;
    };
    let normalized = 0;
    let actual = 0;
    let refunds = 0;
    let rechargePaid = 0;
    let rechargeRefunds = 0;
    const upcoming = subscriptions.flatMap(item => {
      if (item.recharge) {
        const { outcome, purchased, refundDate } = item.recharge;
        if (['paid','refunded'].includes(outcome) && purchased >= start && purchased <= at) {
          rechargePaid += convert(item.amount, item.currency);
        }
        if (refundDate && refundDate >= start && refundDate <= at) {
          rechargeRefunds += convert(item.amount, item.currency);
        }
        return [];
      }
      const value = convert(monthly(item, at), item.currency);
      normalized += value;
      const label = item[dimension] || 'Unspecified';
      if (value) groups.set(label, (groups.get(label) || 0) + value);
      const paidDates = new Map();
      for (const payment of item.payments) {
        if (payment.type === 'payment') paidDates.set(payment.date, (paidDates.get(payment.date) || 0) + payment.amount);
        if (payment.date < start || payment.date > at) continue;
        const paid = convert(payment.amount, item.currency);
        if (payment.type === 'refund') refunds += paid;
        else actual += paid;
      }
      return occurrences(item, at, until).map(event => {
        const month = periods.find(bucket => bucket.date <= event.date && event.date < bucket.end);
        const remaining = Math.max(0, event.amount - (paidDates.get(event.date) || 0));
        month.total += convert(remaining, item.currency);
        return { ...event, remaining, paid: event.amount > 0 && remaining === 0 };
      });
    }).sort((a,b) => a.date.localeCompare(b.date) || a.item.name.localeCompare(b.item.name));
    return { normalized, months: periods, upcoming, groups: [...groups].sort((a,b) => b[1] - a[1]), missing: [...missing].sort(),
      actual:actual + rechargePaid, refunds:refunds + rechargeRefunds, rechargePaid, rechargeRefunds,
      active:subscriptions.filter(item => !item.recharge && eligible(item, at) && item.start <= at).length };
  }
  function reminderCandidates(data, at) {
    const { settings: prefs } = data;
    if (prefs.reminder === 'off') return [];
    const until = addDays(at, prefs.lead + (prefs.reminder === 'calendar' ? 46 : 1));
    return data.subscriptions.flatMap(item => occurrences(item, at, until)).map(event => ({
      ...event, key: [prefs.reminder, event.item.id, event.date].join(':'),
      notify: addDays(event.date, -prefs.lead)
    }));
  }
  const rechargeFields = ['operator','line','last4','kind','purchased','validity','outcome','refundDate','queued','days','data','calls','sms','talktime','reference'];
  const rechargeColumn = field => 'recharge_' + field;
  const csvFields = ['id','name','website','amount','currency','plan','interval','unit','start','renewal','anchor','end','cancel','status','auto','convert','category','tags','beneficiary','payer','owner','method','notes'];
  const csvFormula = /^[\s]*[=+@'-]/;
  const csvCell = (value, textField) => {
    const raw = String(value ?? '');
    const safe = textField && csvFormula.test(raw) ? "'" + raw : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  function exportCsv(data) {
    return [[...csvFields,...rechargeFields.map(rechargeColumn)].join(','), ...data.subscriptions.map(item => [
      ...csvFields.map(field => csvCell(field === 'amount' ? (item.amount / 100).toFixed(2) : item[field], !['amount','interval','anchor'].includes(field))),
      ...rechargeFields.map(field => csvCell(item.recharge?.[field], true))
    ].join(','))].join('\r\n');
  }
  function readCsv(raw) {
    const source = raw.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    for (let i = 0; i <= source.length; i++) {
      const char = source[i] ?? '\n';
      if (quoted) {
        if (char === '"' && source[i + 1] === '"') { field += '"'; i++; }
        else if (char === '"') { quoted = false; closed = true; }
        else field += char;
      } else if (char === ',' || char === '\n' || char === '\r') {
        row.push(field); field = ''; closed = false;
        if (char !== ',') {
          if (char === '\r' && source[i+1] === '\n') i++;
          if (row.some(value => value !== '')) rows.push(row);
          row = [];
        }
      } else if (!closed && char === '"' && !field) quoted = true;
      else if (closed || char === '"') fail('Invalid CSV quoting.');
      else field += char;
    }
    if (quoted) fail('Unclosed CSV field.');
    return rows;
  }
  function importCsv(raw, newId) {
    const [headers = [], ...rows] = readCsv(raw);
    if (!['name','amount','start'].every(field => headers.includes(field))) fail('CSV must include name, amount and start columns.');
    if (new Set(headers).size !== headers.length || rows.length > 500) fail('Invalid CSV headers or row count.');
    return rows.map(row => {
      if (row.length !== headers.length) fail('CSV rows must match the header.');
      const fields = [...csvFields,...rechargeFields.map(rechargeColumn)];
      const item = Object.fromEntries(headers.filter(field => fields.includes(field)).map(field => {
        const value = row[headers.indexOf(field)];
        return [field, value.startsWith("'") && csvFormula.test(value.slice(1)) ? value.slice(1) : value];
      }));
      const recharge = item.recharge_kind ? Object.fromEntries(rechargeFields.map(field => [field,item[rechargeColumn(field)]])) : null;
      if (recharge) {
        recharge.days = Number(recharge.days || 0);
        recharge.queued = recharge.queued === 'true';
      }
      return subscription({ ...item, recharge, id: item.id || newId(), amount: toMinor(item.amount), interval: Number(item.interval || 1), anchor: item.anchor ? Number(item.anchor) : null, auto: item.auto !== 'false', convert: item.convert === 'true' });
    });
  }
  return { VERSION, plans, statuses, categories, optionLimits, defaults, blank, addDays, addMonths, daysBetween, today, date, day, host, websiteUrl, icon, toMinor, subscription, settings, migrate, apply, occurrences, calendarActivity, monthly, price, report, eligible, reminderCandidates, importCsv, exportCsv, rechargeKinds, rechargeOutcomes, rechargeOperators, rechargeValidity, rechargeEnd, rechargeState, rechargeEvents, sameLine };
})();
if (typeof module !== 'undefined') module.exports = Ledger;
