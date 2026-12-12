(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const main = $('#main');
  const dialog = $('#editor');
  const local = Boolean($('meta[name="subledger-local"]'));
  const live = !local && typeof google !== 'undefined' && Boolean(google.script?.run);
  const storageKey = 'subledger.demo.v2';
  const compactLayout = matchMedia('(max-width: 700px)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const routes = {
    overview: ['Overview','layout-dashboard'], subscriptions: ['Subscriptions','layers-3'],
    recharges: ['Mobile recharges','smartphone'],
    calendar: ['Calendar','calendar-days'], insights: ['Insights','chart-no-axes-combined'], settings: ['Settings','settings-2']
  };
  const labels = {
    monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual', weekly: 'Weekly', custom: 'Custom interval',
    'fixed-term': 'Fixed-term', prepaid: 'Prepaid', lifetime: 'Lifetime', 'free-trial': 'Free trial',
    category: 'Category', beneficiary: 'Beneficiary', payer: 'Payer', method: 'Payment method'
  };
  const subtitles = {
    overview: 'Your subscriptions and recurring expenses, at a glance.',
    subscriptions: 'Manage plans, renewals and payment history.',
    recharges: 'Track prepaid packs, payments and upcoming expiries.',
    insights: 'Understand where your recurring spend goes.',
    settings: 'Manage preferences, reminders and your data.'
  };
  const spendingPeriods = { weekly: ['Week', 84 / 365.2425], monthly: ['Month', 1], yearly: ['Year', 12] };
  const optionLabels = { method:'Payment method', beneficiary:'Beneficiary', payer:'Payer', owner:'Account owner', category:'Category' };
  const optionFields = Object.keys(optionLabels);
  let data, at, sheetUrl, chart, editItem, toastTimer, busy = false;
  let route = 'overview', month, dimension = 'category', chartPeriod = 12;
  let spendPeriod = 'monthly', showFilters = false, optionsField = 'method';
  let weeklyBackups = [], weeklyBackupError = '';
  let driveConfig, driveStatus, driveError = '', drivePending = false, driveBusy = false, driveRetry;
  const filter = { search: '', status: '', category: '', sort: compactLayout.matches ? 'renewal' : 'name' };
  const rechargeFilter = { search:'', status:'' };
  const rechargeStatuses = { current:'In use', queued:'Queued', expired:'Expired', logged:'Logged', pending:'Payment pending', failed:'Failed', refunded:'Refunded' };
  const activityLabels = {
    'recharge-expiry':'Mobile plan expires', 'recharge-purchase':'Recharge paid', 'recharge-activation':'Mobile plan starts',
    'recharge-pending':'Recharge pending', 'recharge-failed':'Recharge failed', trial:'Trial ends', upfront:'Upfront payment',
    payment:'Payment recorded', refund:'Refund recorded'
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
  const i = icon => '<i data-lucide="' + icon + '" aria-hidden="true"></i>';
  const cap = value => value[0].toUpperCase() + value.slice(1);
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const money = (value, currency = data.settings.currency) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2
  }).format(value);
  const dateLabel = (value, options = { day:'numeric', month:'short' }) => value ? new Intl.DateTimeFormat('en-IN', { ...options, timeZone:'UTC' }).format(new Date(value + 'T00:00:00Z')) : '—';
  const now = () => Ledger.today(data.settings.timezone);
  const rpc = (name, ...args) => new Promise((resolve, reject) => {
    google.script.run.withSuccessHandler(resolve).withFailureHandler(error => reject(new Error(error.message || 'The server request failed.')))[name](...args);
  });

  function demo() {
    const data = Ledger.blank();
    const today = Ledger.today(data.settings.timezone);
    const examples = [
      ['Netflix',649,'monthly',2,'HDFC Credit Card','Personal'],
      ['Spotify',119,'monthly',5,'UPI AutoPay','Personal'],
      ['Google One',1300,'annual',9,'HDFC Credit Card','Family'],
      ['Notion',850,'monthly',13,'Visa Debit Card','Work'],
      ['YouTube Premium',149,'monthly',17,'UPI AutoPay','Personal'],
      ['iCloud+',75,'monthly',22,'Apple Account','Personal'],
      ['Canva',2999,'annual',69,'HDFC Credit Card','Work'],
      ['GitHub',499,'monthly',25,'Visa Debit Card','Work']
    ];
    data.subscriptions = examples.map(([name, amount, plan, offset, method, beneficiary], index) => {
      const service = CATALOG.find(item => item.name === name);
      const renewal = Ledger.addDays(today, offset);
      return Ledger.subscription({
        id: 'sample-' + index, name, amount: amount * 100, plan, website:'https://' + service.domain,
        category: service.category, renewal, start:Ledger.addMonths(renewal, -12), beneficiary, method, payer:'Self'
      });
    });
    return Ledger.migrate({ ...data, settings:Ledger.defaults });
  }
  const getDemo = () => {
    const raw = localStorage.getItem(storageKey);
    return raw ? Ledger.migrate(JSON.parse(raw)) : demo();
  };
  function refreshIcons(root = document) {
    lucide.createIcons({ root });
  }
  function bootstrapTheme() {
    const dark = data.settings.theme === 'dark' || data.settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (local) $('meta[name="theme-color"]').content = dark ? '#0a0a0a' : '#fafafa';
    const button = $('.mobile-theme');
    button.innerHTML = i(dark ? 'sun' : 'moon');
    button.setAttribute('aria-label',dark ? 'Switch to light theme' : 'Switch to dark theme');
  }
  function notify(message) {
    clearTimeout(toastTimer);
    $('#toast').textContent = message;
    toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 6000);
  }
  async function save(command, message, onError) {
    if (busy) return false;
    busy = true;
    const active = document.activeElement;
    const button = active?.closest('button');
    if (button) button.disabled = true;
    try {
      const request = { ...command, revision: data.revision };
      let result;
      if (local) result = await LocalStore.save(request);
      else if (live) result = await rpc('saveLedger', request);
      else {
        const current = getDemo();
        if (current.revision !== request.revision) throw new Error('The ledger changed in another tab. Reload before saving.');
        result = Ledger.apply(current, request);
        localStorage.setItem(storageKey, JSON.stringify(result.data));
      }
      const formerZone = data.settings.timezone;
      data = result.data;
      if (formerZone !== data.settings.timezone) {
        at = now();
        month = at.slice(0,7) + '-01';
      }
      notify(result.message || message || 'Saved');
      if (dialog.open) dialog.close();
      render();
      if (local) {
        refreshWeeklyBackups();
        syncDrive();
      }
      if (active?.id) document.getElementById(active.id)?.focus();
      return true;
    } catch (error) {
      if (onError) onError(error.message); else notify(error.message);
      return false;
    } finally {
      if (button) button.disabled = false;
      busy = false;
    }
  }
  function operatorIcon(operator) {
    const key = operator.trim().toLowerCase();
    if (Object.hasOwn(OPERATOR_ICONS,key)) {
      return '<span class="service-icon recharge-brand-icon" aria-hidden="true"><img alt="" src="' + OPERATOR_ICONS[key] + '"></span>';
    }
    return '<span class="service-icon recharge-icon" aria-hidden="true">' + i('smartphone') + '</span>';
  }
  function service(item, eager = false) {
    if (item.recharge) return operatorIcon(item.recharge.operator);
    if (item.icon) return '<span class="service-icon"><img alt="" src="' + esc(item.icon) + '"></span>';
    const host = Ledger.host(item.website || '');
    const known = CATALOG.find(entry => item.name.toLowerCase() === entry.name.toLowerCase() || host === entry.domain);
    const colors = known ? ' style="color:' + known.color + ';background:' + known.background + '"' : '';
    const mark = known ? '<svg viewBox="0 0 24 24"><path d="' + known.path + '"></path></svg>' : esc(item.name.slice(0, 2).toUpperCase());
    const favicon = local && host
      ? '<img class="website-favicon" alt="" loading="' + (eager ? 'eager' : 'lazy') + '" referrerpolicy="no-referrer" data-favicon-host="' + esc(host) + '" src="https://' + esc(host) + '/favicon.ico">'
      : '';
    return '<span class="service-icon" aria-hidden="true"' + colors + '><span class="service-mark">' + mark + '</span>' + favicon + '</span>';
  }
  const empty = (icon, text) => '<div class="empty">' + i(icon) + esc(text) + '</div>';
  const action = (name, label, icon, style = 'secondary', extra = '') => '<button type="button" class="' + style + '" data-action="' + name + '" ' + extra + '>' + (icon ? i(icon) : '') + (label ? esc(label) : '') + '</button>';
  const openLink = (to, label) => '<a class="text-button" href="#' + to + '" target="_self">' + label + ' ' + i('arrow-right') + '</a>';
  function heading() {
    const title = '<h1>' + routes[route][0] + '</h1>';
    const subtitle = route === 'subscriptions' && compactLayout.matches ? '' : subtitles[route];
    return '<div class="heading"><div>' + title + (subtitle ? '<p>' + subtitle + '</p>' : '') + '</div>' + (route === 'overview' ? '<span class="date-chip">' + i('calendar-days') + esc(dateLabel(at, { day:'numeric',month:'long',year:'numeric' })) + '</span>' : '') + '</div>';
  }
  function metric(icon, kind, label, value, detail) {
    return '<article class="metric ' + kind + '"><span class="metric-icon">' + i(icon) + '</span><span class="metric-label">' + label + '</span><strong class="metric-value">' + esc(value) + '</strong><small>' + esc(detail) + '</small></article>';
  }
  function warnings(summary) {
    return summary.missing.length ? '<p class="notice">Add reporting rates in Settings to include ' + esc(summary.missing.join(', ')) + ' in totals.</p>' : '';
  }
  function lines(events, agenda = false) {
    return events.length ? '<div class="upcoming-list">' + events.map(event => {
      const refund = event.kind === 'refund';
      const label = activityLabels[event.kind] || (event.manual ? 'Manual renewal' : 'Auto-renews');
      const detail = event.item.recharge ? label + ' · ' + event.item.recharge.line : label;
      const hasAmount = !['recharge-expiry','recharge-activation'].includes(event.kind);
      const shown = event.remaining ?? event.amount;
      const value = shown ? (refund ? '−' : '') + money(shown / 100,event.item.currency) : 'Free';
      const status = event.paid ? 'Paid' : refund ? 'Refund' : shown < event.amount ? 'Balance due' : '';
      const info = (agenda ? status : [status,dateLabel(event.date)].filter(Boolean).join(' · '));
      return '<div class="upcoming-row"><button class="service-label table-service" data-action="edit" data-id="' + esc(event.item.id) + '">' +
        service(event.item) + '<span class="service-copy"><strong>' + esc(event.item.name) + '</strong><small>' + esc(detail) + '</small></span></button>' +
        '<span class="line-amount' + (refund ? ' refund-amount' : '') + '">' + (hasAmount ? '<strong>' + esc(event.paid ? money(event.amount / 100,event.item.currency) : value) + '</strong>' : '') +
        (info ? '<small>' + esc(info) + '</small>' : '') + '</span></div>';
    }).join('') + '</div>' : empty('calendar-check','No charges or expiries in this period.');
  }
  function table(items, summary) {
    if (!items.length) return empty('layers-3', data.subscriptions.some(item => !item.recharge) ? 'No subscriptions match these filters.' : 'Add your first subscription to start tracking.');
    const next = new Map();
    for (const event of summary.upcoming) if (!next.has(event.item.id)) next.set(event.item.id, event.date);
    return '<div class="table-scroll"><table><thead><tr><th scope="col">Service</th><th scope="col">Category</th><th scope="col">Billing cycle</th><th scope="col">Amount</th><th scope="col">Next renewal</th><th scope="col">Status</th></tr></thead><tbody>' + items.map(item =>
      '<tr><td><button class="service-label table-service" data-action="edit" data-id="' + esc(item.id) + '">' + service(item) + '<span class="service-copy"><strong>' + esc(item.name) + '</strong><small>' + esc(item.beneficiary || (['prepaid','lifetime'].includes(item.plan) ? 'Upfront payment' : item.auto ? 'Automatic renewal' : 'Manual renewal')) + '</small></span></button></td><td>' + esc(item.category) + '</td><td>' + labels[item.plan] + '</td><td><strong>' + esc(money(Ledger.price(item, at) / 100, item.currency)) + '</strong></td><td>' + esc(dateLabel(next.get(item.id))) + '</td><td><span class="badge ' + item.status + '">' + cap(item.status) + '</span></td></tr>'
    ).join('') + '</tbody></table></div>';
  }
  function chartMarkup() {
    return '<div class="chart-wrap"><canvas id="spending-chart" role="img" aria-label="Projected cash outflow by month" aria-describedby="chart-data"></canvas></div><div id="chart-data" class="sr-only"></div>';
  }
  function overview(summary) {
    const next = summary.upcoming.filter(event => !event.paid && event.date < Ledger.addDays(at, 30));
    return warnings(summary) + '<section class="metrics" aria-label="Ledger summary">' +
      metric('wallet','','Monthly spending',money(summary.normalized),'Normalized monthly cost') +
      metric('trending-up','','Annual estimate',money(summary.normalized * 12),'Normalized yearly cost') +
      metric('layers-3','','Active subscriptions',summary.active,'Currently active') +
      metric('calendar-clock','warning','Upcoming renewals',next.length,'In the next 30 days') +
      '</section><div class="dashboard-grid"><section class="panel chart-panel"><div class="panel-head"><div><h2>Projected spending</h2><p>Scheduled cash outflow over the next year</p></div><select id="chart-period" class="chart-tag" aria-label="Chart period">' + option('12','Next 12 months',String(chartPeriod)) + option('6','Next 6 months',String(chartPeriod)) + '</select></div>' + chartMarkup() +
      '</section><section class="panel"><div class="panel-head"><div><h2>Upcoming renewals</h2><p>Your next scheduled charges</p></div>' + openLink('calendar','Calendar') + '</div>' + lines(next.slice(0,4)) + '</section></div>' +
      '<section class="panel table-panel"><div class="panel-head"><div><h2>Your subscriptions</h2></div>' + openLink('subscriptions','View all') + '</div>' + table(data.subscriptions.filter(item => !item.recharge).slice(0,5), summary) + '</section>';
  }
  function option(value, label, selected) { return '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function filtered(summary) {
    const text = filter.search.trim().toLowerCase();
    const next = new Map();
    for (const event of summary.upcoming) {
      if ((compactLayout.matches && event.paid) || next.has(event.item.id)) continue;
      next.set(event.item.id, event.date);
    }
    const select = data.subscriptions.filter(item => !item.recharge && (!filter.status || item.status === filter.status) && (!filter.category || item.category === filter.category) &&
      (!text || [item.name,item.category,item.tags,item.payer,item.beneficiary,item.method,item.owner,item.notes,item.website].some(value => value.toLowerCase().includes(text))));
    return select.sort((a,b) => {
      if (filter.sort === 'amount') {
        const value = item => item.currency === data.settings.currency ? Ledger.price(item, at) : Ledger.price(item, at) * (data.settings.rates[item.currency] || 0);
        return value(b) - value(a) || a.name.localeCompare(b.name);
      }
      if (filter.sort === 'renewal') return (next.get(a.id) || '9999').localeCompare(next.get(b.id) || '9999') || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }
  function spendSummary(summary) {
    return '<section class="spend-card" aria-label="Recurring spending">' +
      '<div class="spend-caption">' + i('wallet') + '<span>Recurring spend</span><span class="spend-count">' + summary.active + ' active</span></div>' +
      '<strong class="spend-value" aria-live="polite">' + esc(money(summary.normalized * spendingPeriods[spendPeriod][1])) + '</strong>' +
      '<div class="spend-periods" role="group" aria-label="Spending period">' +
      Object.entries(spendingPeriods).map(([key,[label]]) => action('spend-period', label, '', 'spend-period', 'data-period="' + key + '" aria-pressed="' + (spendPeriod === key) + '"')).join('') +
      '</div></section>';
  }
  function subscriptionResults(summary) {
    const items = filtered(summary);
    if (local && !data.subscriptions.some(item => !item.recharge)) {
      return '<div class="empty"><p>' + i('layers-3') + ' Add your first subscription or restore a JSON backup.</p><div class="settings-row empty-actions">' +
        action('add','Add a plan','plus','primary') + action('restore','Restore JSON','rotate-ccw') + '</div></div>';
    }
    if (!compactLayout.matches || !items.length) return table(items, summary);
    const next = new Map();
    for (const event of summary.upcoming) if (!event.paid && !next.has(event.item.id)) next.set(event.item.id, event);
    return '<ul class="plan-list">' + items.map(item => {
      const event = next.get(item.id);
      let detail = item.category;
      if (item.status !== 'active') detail = cap(item.status);
      else if (event) {
        const when = event.date === at ? 'today' : dateLabel(event.date, event.date.slice(0,4) === at.slice(0,4)
          ? { day:'numeric',month:'short' } : { day:'numeric',month:'short',year:'numeric' });
        const kind = event.kind === 'trial' ? 'Trial ends' : event.kind === 'upfront' ? 'Upfront' : event.manual ? 'Manual renewal' : 'Renews';
        detail = kind + ' ' + when;
      }
      const charge = event?.amount ?? Ledger.price(item, at);
      return '<li><button type="button" class="plan-row" data-action="edit" data-id="' + esc(item.id) + '">' +
        service(item) + '<span class="plan-copy"><strong>' + esc(item.name) + '</strong><small>' + esc(detail) + '</small></span>' +
        '<span class="plan-price"><strong>' + esc(charge ? money(charge / 100, item.currency) : 'Free') + '</strong><small>' + labels[item.plan] + '</small></span>' +
        i('chevron-right') + '</button></li>';
    }).join('') + '</ul>';
  }
  function subscriptions(summary) {
    const compact = compactLayout.matches;
    const activeFilter = Boolean(filter.status || filter.category || filter.sort !== 'renewal');
    const filters = '<div class="plan-filters" id="plan-filters"' + (compact && !showFilters ? ' hidden' : '') + '>' +
      '<select id="status-filter" aria-label="Filter by status">' + option('','All statuses',filter.status) + Ledger.statuses.map(value => option(value,cap(value),filter.status)).join('') + '</select>' +
      '<select id="category-filter" aria-label="Filter by category">' + option('','All categories',filter.category) + [...new Set(data.subscriptions.filter(item => !item.recharge).map(item => item.category))].sort().map(value => option(value,value,filter.category)).join('') + '</select>' +
      '<select id="sort-filter" aria-label="Sort subscriptions">' + option('name','Service name',filter.sort) + option('amount','Highest amount',filter.sort) + option('renewal','Next renewal',filter.sort) + '</select></div>';
    return planNavigation() + warnings(summary) + spendSummary(summary) +
      '<div class="filters"><label class="search">' + i('search') + '<input type="search" id="search" aria-label="Search subscriptions" placeholder="Search subscriptions…" value="' + esc(filter.search) + '"></label>' +
      (compact ? action('toggle-filters', '', 'sliders-horizontal', 'icon-button' + (activeFilter ? ' filters-active' : ''), 'id="filter-toggle" aria-label="Filters and sort" aria-controls="plan-filters" aria-expanded="' + showFilters + '"') : '') +
      filters + '</div><section class="' + (compact ? 'plan-results' : 'panel table-panel') + '" id="subscription-results" aria-label="Subscription results">' + subscriptionResults(summary) + '</section>';
  }
  function planNavigation() {
    return '<nav class="plan-switch" aria-label="Plan type">' + [['subscriptions','Subscriptions','layers-3'],['recharges','Recharges','smartphone']]
      .map(([key,label,icon]) => '<a href="#' + key + '" target="_self"' + (route === key ? ' aria-current="page"' : '') +
        (key === 'subscriptions' ? ' aria-label="Subscription plans"' : '') + '>' + i(icon) + esc(label) + '</a>').join('') + '</nav>';
  }
  function rechargeResults() {
    const needle = rechargeFilter.search.trim().toLowerCase();
    const soon = Ledger.addDays(at,7);
    const rows = data.subscriptions.filter(item => item.recharge).map(item => {
      const end = Ledger.rechargeEnd(item,data.subscriptions);
      return { item,end,status:Ledger.rechargeState(item,at,end) };
    });
    const groups = new Map();
    for (const row of rows) {
      const { item,status } = row;
      const { line,last4,operator,kind,data:allowance,reference } = item.recharge;
      if (rechargeFilter.status === 'expiring' ? !row.end || row.end < at || row.end > soon :
        rechargeFilter.status && rechargeFilter.status !== status) continue;
      if (needle && ![line,last4,operator,item.name,Ledger.rechargeKinds[kind],allowance,reference,item.beneficiary].some(value => value.toLowerCase().includes(needle))) continue;
      const key = [operator.toLowerCase(),line.toLowerCase(),last4].join('\u001f');
      if (!groups.has(key)) groups.set(key,{line,last4,operator,rows:[]});
      groups.get(key).rows.push(row);
    }
    if (!rows.length) return '<div class="empty recharge-empty">' + i('smartphone') + '<p>Add a prepaid recharge to track validity and spending.</p>' +
      '<div class="settings-row empty-actions">' + action('add-recharge','Add a recharge','plus','primary') + '</div></div>';
    if (!groups.size) return empty('search','No recharges match these filters.');
    return [...groups.values()].sort((a,b) => a.line.localeCompare(b.line) || a.operator.localeCompare(b.operator)).map(group =>
      '<section class="panel recharge-line"><div class="panel-head recharge-identity">' + operatorIcon(group.operator) +
      '<div><h2>' + esc(group.line) + '</h2><p>' + esc(group.operator + (group.last4 ? ' · •••• ' + group.last4 : '')) + '</p></div></div>' +
      '<ul class="plan-list recharge-list">' + group.rows.sort((a,b) => {
        const priority = { current:0,queued:1,pending:2 };
        return (priority[a.status] ?? 3) - (priority[b.status] ?? 3) || b.item.recharge.purchased.localeCompare(a.item.recharge.purchased);
      }).map(rechargeRow).join('') + '</ul></section>').join('');
  }
  function rechargeRow({item,end,status}) {
    const pack = item.recharge;
    let detail = 'Purchased ' + dateLabel(pack.purchased);
    if (status === 'current') {
      const left = Ledger.daysBetween(at,end);
      detail = left === 0 ? 'Expires today' : 'Expires ' + dateLabel(end) + ' · ' + left + ' day' + (left === 1 ? '' : 's') + ' left';
    } else if (status === 'queued') detail = pack.queued ? 'Waiting for activation' : 'Starts ' + dateLabel(item.start);
    else if (status === 'expired') detail = 'Expired ' + dateLabel(end);
    else if (status === 'refunded') detail = 'Refunded ' + dateLabel(pack.refundDate);
    else if (status === 'logged' && pack.validity === 'base') detail = 'Base plan expiry unknown';
    return '<li><button type="button" class="plan-row" data-action="edit" data-id="' + esc(item.id) + '">' +
      '<span class="plan-copy"><strong>' + esc(item.name) + '</strong><small>' + esc(detail) + '</small>' +
      (pack.data || pack.talktime ? '<small>' + esc([pack.data,pack.talktime].filter(Boolean).join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="plan-price"><strong>' + esc(money(item.amount / 100,item.currency)) + '</strong><small>' + esc(rechargeStatuses[status]) + '</small></span>' + i('chevron-right') + '</button></li>';
  }
  function recharges(summary) {
    const expiring = Ledger.rechargeEvents(data.subscriptions,at,Ledger.addDays(at,8)).length;
    return planNavigation() + warnings(summary) + '<section class="metrics recharge-metrics" aria-label="Recharge summary">' +
      metric('wallet','','Recharge spend this month',money(summary.rechargePaid - summary.rechargeRefunds),'Paid less refunds') +
      metric('calendar-clock','warning','Expiring soon',expiring,'Today and the next 7 days') + '</section>' +
      '<div class="filters"><label class="search">' + i('search') + '<input type="search" id="recharge-search" aria-label="Search recharges" placeholder="Search recharges…" value="' + esc(rechargeFilter.search) + '"></label>' +
      '<select id="recharge-status" aria-label="Filter recharge status">' + option('','All statuses',rechargeFilter.status) + option('expiring','Expiring soon',rechargeFilter.status) +
      Object.entries(rechargeStatuses).map(([value,label]) => option(value,label,rechargeFilter.status)).join('') +
      '</select></div><div id="recharge-results">' + rechargeResults() + '</div>';
  }
  function calendar() {
    const monthEnd = Ledger.addMonths(month,1);
    const offset = new Date(month + 'T00:00:00Z').getUTCDay();
    const first = Ledger.addDays(month,-offset);
    const cellCount = Math.ceil((offset + Ledger.daysBetween(month,monthEnd)) / 7) * 7;
    const events = Ledger.calendarActivity(data.subscriptions,month,monthEnd);
    const dates = new Map();
    for (const event of events) {
      if (!dates.has(event.date)) dates.set(event.date,[]);
      dates.get(event.date).push(event);
    }
    const days = Array.from({ length:cellCount }, (_, index) => {
      const date = Ledger.addDays(first, index);
      const count = dates.get(date)?.length || 0;
      const outside = date < month || date >= monthEnd;
      const style = 'calendar-day' + (outside ? ' outside' : date === at ? ' today' : '');
      if (!count) return '<span class="' + style + '"' + (!outside && date === at ? ' aria-current="date"' : '') + '>' + Ledger.day(date) + '</span>';
      const description = dateLabel(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'}) + ', ' + count + (count === 1 ? ' activity' : ' activities');
      return '<button class="' + style + ' has-activity" data-action="day" data-date="' + date + '" aria-controls="activity-' + date + '"' +
        (date === at ? ' aria-current="date"' : '') + ' aria-label="' + esc(description) + '">' + Ledger.day(date) +
        '<span class="day-count" aria-hidden="true">' + (count > 99 ? '99+' : count) + '</span></button>';
    });
    const title = esc(dateLabel(month,{month:'long',year:'numeric'}));
    const current = month === at.slice(0,7) + '-01';
    const agenda = [...dates].map(([date,entries]) => '<section class="agenda-day" aria-labelledby="activity-' + date + '"><h3 tabindex="-1" id="activity-' + date + '">' +
      '<time datetime="' + date + '">' + esc(dateLabel(date,{weekday:'long',day:'numeric',month:'short'})) + '</time>' +
      (date === at ? '<span class="badge">Today</span>' : '') + '</h3>' + lines(entries,true) + '</section>').join('');
    return '<div class="calendar-shell"><section class="panel calendar-month" aria-labelledby="calendar-month-title"><div class="panel-head"><h2 id="calendar-month-title" tabindex="-1">' + title + '</h2>' +
      '<div class="row-actions">' + action('prev','', 'chevron-left','icon-button','aria-label="Previous month"') + action('next','', 'chevron-right','icon-button','aria-label="Next month"') +
      '</div></div><div class="calendar-grid">' + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => '<span class="day-label">' + day + '</span>').join('') + days.join('') +
      '</div>' + (current ? '' : action('this-month','This month','calendar-days','text-button month-return')) + '</section>' +
      '<section class="panel calendar-agenda" aria-labelledby="calendar-agenda-title"><div class="panel-head"><div><h2 id="calendar-agenda-title">Monthly activity</h2><p>' +
      title + '</p></div><span class="badge agenda-count">' + events.length + (events.length === 1 ? ' activity' : ' activities') + '</span></div>' +
      (agenda || empty('calendar-check','No activity this month.')) + '</section></div>';
  }
  function insights(summary) {
    const projected = summary.months.reduce((total, bucket) => total + bucket.total, 0);
    const groups = summary.groups.map(([label, value]) => '<div class="group-row"><span>' + esc(label) + '</span><strong>' + esc(money(value)) + '</strong><div class="group-track"><span style="width:' + Math.min(100, value / summary.normalized * 100) + '%"></span></div></div>').join('');
    return warnings(summary) + '<section class="metrics" aria-label="Financial totals">' +
      metric('wallet','','Projected cash outflow',money(projected),'From today through the next year') +
      metric('receipt','','Payments this month',money(summary.actual),'Recorded payments and recharges') +
      metric('undo-2','positive','Refunds this month',money(summary.refunds),'Recorded refunds') +
      metric('calculator','','Net paid this month',money(summary.actual - summary.refunds),'Payments less refunds') +
      '</section><div class="dashboard-grid"><section class="panel chart-panel"><div class="panel-head"><div><h2>12-month cash projection</h2><p>Includes planned manual renewals. Payments recorded on a billing date reduce that charge.</p></div></div>' + chartMarkup() +
      '</section><section class="panel"><div class="panel-head"><div><h2>Spending breakdown</h2><p>Normalized monthly cost</p></div><select id="dimension" aria-label="Breakdown dimension">' + Object.keys(labels).filter(key => ['category','beneficiary','payer','method'].includes(key)).map(key => option(key,labels[key],dimension)).join('') + '</select></div><div class="groups">' + (groups || empty('chart-pie','No recurring spending to break down.')) + '</div></section></div>';
  }
  function input(name, label, value, attrs = '') {
    return '<label class="field"><span>' + label + '</span><input name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
  }
  function select(name, label, options, value, attrs = '') {
    return '<label class="field"><span>' + label + '</span><select name="' + name + '" ' + attrs + '>' + options.map(([key, label]) => option(key,label,value)).join('') + '</select></label>';
  }
  function check(name, label, checked) {
    return '<label class="check"><input type="checkbox" name="' + name + '"' + (checked ? ' checked' : '') + '><span>' + label + '</span></label>';
  }
  function savedOptions(field) {
    return [...(data.settings.options?.[field] || [])].sort((a,b) => a.localeCompare(b));
  }
  function optionPicker(field, value) {
    const label = optionLabels[field];
    const defaults = field === 'category' ? Ledger.categories : [];
    const choices = [...new Set([...defaults, ...savedOptions(field), ...(value ? [value] : [])])];
    const selected = value ? 'value:' + value : '';
    return '<div class="option-picker"><select name="' + field + 'Saved" id="saved-' + field + '" data-option-picker="' + field + '" aria-label="' + label + '">' +
      (field === 'category' ? '' : option('', 'None', selected)) + choices.map(name => option('value:' + name, name, selected)).join('') +
      option('new', 'Add new…', selected) + '</select>' +
      '<input name="' + field + '" aria-label="New ' + label.toLowerCase() + '" placeholder="Name" maxlength="' + Ledger.optionLimits[field] + '" required disabled hidden></div>';
  }
  function optionField(field, value) {
    return '<div class="option-field"><label for="saved-' + field + '"><span>' + optionLabels[field] + '</span></label>' + optionPicker(field, value) + '</div>';
  }
  function optionsPanel() {
    const values = savedOptions(optionsField);
    return '<section class="panel"><div class="panel-head"><h2>Saved options</h2></div>' +
      '<form id="saved-options"><div class="form-grid">' +
      select('field','Option list',optionFields.map(field => [field, optionLabels[field]]),optionsField,'id="option-list"') +
      input('name','New ' + optionLabels[optionsField].toLowerCase(),'','required maxlength="' + Ledger.optionLimits[optionsField] + '" id="option-name"') +
      '</div><div class="settings-row"><button class="primary" type="submit">' + i('plus') + ' Add option</button></div></form>' +
      (values.length ? '<ul class="saved-option-list">' + values.map(value => '<li class="list-row"><span>' + esc(value) + '</span>' +
        action('remove-option','','x','icon-button','aria-label="Remove ' + esc(value) + '" data-option="' + esc(value) + '"') + '</li>').join('') + '</ul>'
        : '<p class="option-empty">No saved options in this list yet.</p>') + '</section>';
  }
  const backupDate = timestamp => Ledger.today(data.settings.timezone, new Date(timestamp));
  const backupLabel = timestamp => dateLabel(backupDate(timestamp), { day:'numeric', month:'short', year:'numeric' });
  function weeklyBackupsMarkup() {
    const rows = weeklyBackups.length ? '<ul class="weekly-backup-list">' + weeklyBackups.map(timestamp => {
      const label = esc(backupLabel(timestamp));
      const attr = 'data-timestamp="' + timestamp + '"';
      return '<li class="list-row"><time datetime="' + backupDate(timestamp) + '">' + label + '</time><div class="weekly-backup-actions">' +
        action('backup-export','Export','download','secondary',attr + ' aria-label="Export backup from ' + label + '"') +
        action('backup-restore','Restore','','secondary',attr + ' aria-label="Restore backup from ' + label + '"') + '</div></li>';
    }).join('') + '</ul>' : '<p>No weekly backups yet.</p>';
    return (weeklyBackupError ? '<p class="form-message" role="status">' + esc(weeklyBackupError) + '</p>' : '') + rows;
  }
  async function refreshWeeklyBackups() {
    try {
      weeklyBackups = await LocalStore.captureWeeklyBackup();
      weeklyBackupError = '';
    } catch (error) {
      weeklyBackupError = 'Could not save a weekly backup. ' + error.message;
    }
    const panel = $('#weekly-backups');
    if (panel) {
      panel.innerHTML = weeklyBackupsMarkup();
      refreshIcons(panel);
    }
  }
  function driveStatusMarkup() {
    if (driveError) return '<p class="form-message" role="status">' + esc(driveError) + '</p>';
    if (!navigator.onLine) return '<p>Offline. Changes will sync when you next use the app online.</p>';
    const last = driveStatus?.syncedAt ? backupLabel(Date.parse(driveStatus.syncedAt)) : '';
    return '<p>' + (last ? 'Last synced ' + esc(last) + '.' : 'Waiting for the first saved ledger to sync.') + '</p>' +
      (driveStatus?.week ? '<p>Latest weekly copy <strong>' + esc(dateLabel(driveStatus.week,{day:'numeric',month:'short',year:'numeric'})) + '</strong></p>'
        : '<p>Weekly copies begin after the first sync.</p>');
  }
  function drivePanel() {
    return '<section class="panel"><div class="panel-head"><h2>Google Drive backups</h2></div>' +
      (driveConfig ? '<div id="drive-status">' + driveStatusMarkup() + '</div><div class="settings-row">' +
        action('drive-disconnect','Disconnect this device','','secondary') + '</div>'
        : '<p>Connect your backup service to send saved changes to your dedicated Drive folder.</p>' +
          '<form id="drive-setup"><div class="form-grid">' +
          input('endpoint','Backup service address','','type="url" required placeholder="https://…workers.dev" spellcheck="false"') +
          input('key','Device key','','type="password" required minlength="32" maxlength="128" autocomplete="off" spellcheck="false"') +
          '</div><div class="settings-row"><button class="primary" type="submit">' + i('link') + ' Connect backup</button></div></form>') + '</section>';
  }
  async function driveRequest(config, path, snapshot) {
    const response = await fetch(config.endpoint + path, {
      method:snapshot ? 'POST' : 'GET', headers:{ Authorization:'Bearer ' + config.key, 'X-SubLedger-Device':config.device,
        ...(snapshot ? {'Content-Type':'application/json'} : {}) },
      body:snapshot ? JSON.stringify(snapshot) : undefined,
      cache:'no-store', redirect:'error', signal:AbortSignal.timeout(50000)
    });
    const status = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(status.error || 'Backup service returned HTTP ' + response.status + '.');
      error.retryable = response.status >= 500;
      throw error;
    }
    if (!Number.isSafeInteger(status.revision)) throw new Error('This address did not return a SubLedger backup service response.');
    return status;
  }
  function repaintDriveStatus() {
    const target = $('#drive-status');
    if (target) target.innerHTML = driveStatusMarkup();
  }
  async function syncDrive() {
    if (!driveConfig || !navigator.onLine) return;
    drivePending = true;
    if (driveBusy) return;
    driveBusy = true;
    clearTimeout(driveRetry);
    try {
      while (drivePending && driveConfig && navigator.onLine) {
        drivePending = false;
        const config = driveConfig;
        try {
          let status = await driveRequest(config,'/status');
          const snapshot = await LocalStore.load();
          if (driveConfig !== config) continue;
          if (snapshot.revision > status.revision && snapshot.revision > 0) {
            status = await driveRequest(config,'/sync',snapshot);
          } else if (snapshot.revision < status.revision && snapshot.revision > 0) {
            throw new Error('Drive has a newer ledger. Reconnect the service if you restored to a new device.');
          }
          if (driveConfig !== config) continue;
          driveStatus = status;
          driveError = '';
        } catch (error) {
          if (driveConfig !== config) continue;
          driveError = error.message;
          if (error.retryable || error.name === 'TypeError' || error.name === 'TimeoutError') {
            driveRetry = setTimeout(syncDrive,60000);
          }
        }
        repaintDriveStatus();
      }
    } finally {
      driveBusy = false;
    }
  }
  function settingsScreen() {
    const prefs = data.settings;
    const reminderMode = local ? '' : select('reminder','Delivery',[['off','Off'],['email','Email digest'],['calendar','Google Calendar']],prefs.reminder);
    const reminderDescription = local ? 'Export the next 90 days of renewals with alerts. Add the file to your calendar to receive them.'
      : live ? 'Email goes to your owner account. Calendar reminders use your primary calendar and cap lead time at 28 days.'
      : 'Reminder preferences are saved locally. Delivery is available in the deployed Apps Script app.';
    const storageDescription = local ? driveConfig
      ? 'Your ledger is saved on this device. Your connected backup service also sends a copy to Google Drive.'
      : 'Your ledger stays on this device. Save a JSON backup to Files or Google Drive to move it or recover it later.'
      : live ? 'Your ledger is stored in your private Google spreadsheet.' : 'This demo stores changes in this browser. Sample subscriptions are included on first launch.';
    return '<div class="settings-grid"><form id="preferences"><section class="panel"><div class="panel-head"><h2>Preferences</h2></div><div class="form-grid">' +
      select('theme','Appearance',[['light','Light'],['dark','Dark'],['system','System']],prefs.theme) +
      input('currency','Reporting currency',prefs.currency,'required pattern="[A-Za-z]{3}" maxlength="3"') +
      input('timezone','Timezone',prefs.timezone,'required maxlength="80" list="timezones"') + '<datalist id="timezones"><option>Asia/Kolkata</option><option>UTC</option><option>America/New_York</option><option>Europe/London</option></datalist>' +
      '<label class="field"><span>Exchange rates</span><textarea name="rates" rows="2" placeholder="USD=85">' + esc(Object.entries(prefs.rates).map(([code,rate]) => code + '=' + rate).join('\n')) + '</textarea></label></div><p>Enter one rate per line as USD=85. Each rate is the reporting currency per unit of the foreign currency.</p></section>' +
      '<section class="panel"><div class="panel-head"><h2>Renewal reminders</h2></div><div class="form-grid">' +
      reminderMode + input('lead','Days in advance',prefs.lead,'required type="number" min="0" max="30"') + '</div><p>' + reminderDescription + '</p><div class="settings-row"><button class="primary" type="submit">' + i('check') + ' Save preferences</button>' +
      (local ? action('calendar-export','Export calendar','calendar-down') : '') + '</div></section></form>' +
      optionsPanel() +
      '<section class="panel"><div class="panel-head"><h2>Back up and restore</h2></div><p>JSON preserves settings, icons, pricing and payments. CSV exchanges subscription fields.</p><div class="settings-row">' +
      action('json','Export JSON','download') + action('csv','Export CSV','download') + action('import','Import file','upload') + action('restore','Restore JSON','rotate-ccw') + '</div></section>' +
      (local ? '<section class="panel"><div class="panel-head"><h2>Weekly backups</h2></div>' +
        '<p>SubLedger keeps the latest three on this device. It checks for a backup when you open the app or save a change.</p>' +
        '<div id="weekly-backups">' + weeklyBackupsMarkup() + '</div></section>' : '') +
      (local ? drivePanel() : '') +
      '<section class="panel"><div class="panel-head"><h2>Data ownership</h2></div><p>' + storageDescription + '</p>' +
      (sheetUrl ? '<a class="secondary" href="' + esc(sheetUrl) + '" target="_blank" rel="noopener">' + i('spreadsheet') + ' Open spreadsheet</a>' : local ? '' : action('clear-demo','Clear sample ledger','trash-2')) + '</section></div>';
  }
  function drawChart(summary) {
    const canvas = $('#spending-chart');
    if (!canvas) return;
    const months = route === 'overview' ? summary.months.slice(0,chartPeriod) : summary.months;
    $('#chart-data').textContent = months.map(bucket => dateLabel(bucket.date) + ' to ' + dateLabel(Ledger.addDays(bucket.end,-1)) + ' ' + money(bucket.total)).join('. ');
    const styles = getComputedStyle(document.documentElement);
    const get = variable => styles.getPropertyValue(variable).trim();
    chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: months.map(bucket => dateLabel(bucket.date,{month:'short'})),
        datasets: [{ label:'Scheduled', data:months.map(bucket => bucket.total), backgroundColor:get('--chart-bar'), hoverBackgroundColor:get('--accent'), borderRadius:4, maxBarThickness:32 }]
      },
      options: {
        responsive:true, maintainAspectRatio:false, animation:false,
        interaction:{ mode:'index', intersect:false },
        plugins:{ legend:{display:false}, tooltip:{callbacks:{title:items => { const period = months[items[0].dataIndex]; return dateLabel(period.date) + ' – ' + dateLabel(Ledger.addDays(period.end,-1)); }, label:context => money(context.parsed.y)}} },
        scales:{
          x:{grid:{display:false},border:{display:false},ticks:{color:get('--muted'),font:{family:'Geist, system-ui',size:11,weight:500},maxRotation:0}},
          y:{beginAtZero:true,suggestedMax:1,grid:{color:get('--grid')},border:{display:false,dash:[4,4]},ticks:{maxTicksLimit:5,padding:7,color:get('--muted'),font:{family:'Geist, system-ui',size:11,weight:500},callback:value => money(value)}}
        }
      }
    });
  }
  function render() {
    if (!data) return;
    chart?.destroy();
    bootstrapTheme();
    if (!live && !local) $('#demo-label').lastChild.textContent = data.subscriptions.some(item => item.id.startsWith('sample-')) ? ' Sample data' : ' Local demo';
    const summary = Ledger.report(data, at, dimension);
    const navigation = ['subscriptions','overview','calendar','insights','settings'];
    const selectedNav = route === 'recharges' ? 'subscriptions' : route;
    $('#nav').innerHTML = navigation.map(key => {
      const [label,icon] = routes[key];
      return '<a class="nav-link" href="#' + key + '" target="_self"' + (key === selectedNav ? ' aria-current="page"' : '') + '>' + i(icon) + '<span>' + label + '</span></a>';
    }).join('');
    const addLabel = route === 'recharges' ? 'Add recharge' : 'Add subscription';
    $('.top-add').setAttribute('aria-label',addLabel);
    $('.top-add span').textContent = addLabel;
    const views = { overview, subscriptions, recharges, calendar, insights, settings:settingsScreen };
    main.innerHTML = heading() + views[route](summary);
    refreshIcons();
    drawChart(summary);
  }
  function makeItem() {
    return {
      id: uuid(), name:'', amount:0, currency:data.settings.currency, plan:'monthly', start:at,
      category:'Other', status:'active', auto:true, convert:false, prices:[], payments:[], interval:1, unit:'month'
    };
  }
  function makeRecharge() {
    return { ...makeItem(), currency:'INR', category:'Utilities', recharge:{
      operator:'', line:'', kind:'base', purchased:at, validity:'days', days:28, outcome:'paid', queued:false
    }};
  }
  function showRechargeEditor(item = makeRecharge(), existing = false) {
    editItem = item;
    const pack = item.recharge;
    const operators = [['','Choose operator'],...Ledger.rechargeOperators.map(value => [value,value])];
    const knownOperator = !pack.operator || Ledger.rechargeOperators.includes(pack.operator);
    const lineNames = [...new Set(data.subscriptions.filter(record => record.recharge).map(record => record.recharge.line))].sort();
    const section = (id, body) => '<fieldset class="form-grid full" id="' + id + '">' + body + '</fieldset>';
    dialog.innerHTML = '<form id="recharge-form" data-purchase="' + esc(pack.purchased) + '"><header class="dialog-head"><div class="editor-toolbar">' +
      action('close','','x','icon-button editor-close','aria-label="Close editor"') +
      '<button class="primary editor-save" type="submit">' + i('check') + ' Save <span class="sr-only">recharge</span></button></div>' +
      '<div class="editor-heading recharge-identity"><div id="recharge-operator-icon"></div><h2 id="dialog-title" tabindex="-1">' + (existing ? esc(item.name) : 'Add recharge') + '</h2></div>' +
      '<p class="form-message" id="form-message" role="alert"></p></header><div class="dialog-body">' +
      '<section class="editor-group recharge-editor-group"><h3>Mobile line and pack</h3><div class="form-grid">' +
      input('line','Line nickname',pack.line,'required maxlength="80" list="recharge-lines" placeholder="e.g. Personal SIM"') +
      input('last4','Last 4 digits',pack.last4,'maxlength="4" pattern="[0-9]{4}" inputmode="numeric" placeholder="Optional"') +
      '<datalist id="recharge-lines">' + lineNames.map(value => '<option value="' + esc(value) + '"></option>').join('') + '</datalist>' +
      select('operator','Operator',operators,knownOperator ? pack.operator : 'Other','required') +
      select('kind','Pack type',Object.entries(Ledger.rechargeKinds),pack.kind) +
      section('recharge-operator',input('otherOperator','Operator name',knownOperator && pack.operator !== 'Other' ? '' : pack.operator,'required maxlength="60"')) +
      input('amount','Price',existing || item.name ? item.amount / 100 : '','required inputmode="decimal" placeholder="0.00"') +
      input('purchased','Purchased on',pack.purchased,'type="date" required max="' + at + '"') +
      '</div></section><section class="editor-group recharge-editor-group"><h3>Validity</h3><div class="form-grid">' +
      '<div class="full">' + check('queued','Activation date unknown',pack.queued) + '</div>' +
      section('recharge-activation',input('start','Activates on',item.start,'type="date" required')) +
      select('validity','Validity type',Object.entries(Ledger.rechargeValidity),pack.validity) +
      section('recharge-days',input('days','Validity days',pack.days || 28,'type="number" required min="1" max="1095"')) +
      section('recharge-end',input('end','Last valid date',pack.validity === 'date' ? item.end : '','type="date" required')) +
      '<p class="full recharge-expiry-preview" id="recharge-expiry-preview" aria-live="polite"></p>' +
      '</div></section><section class="editor-group recharge-editor-group"><h3>Payment and allowances</h3><div class="form-grid">' +
      select('outcome','Payment status',Object.entries(Ledger.rechargeOutcomes),pack.outcome) +
      optionField('method',item.method) +
      section('recharge-refunded',input('refundDate','Full refund date',pack.refundDate,'type="date" required max="' + at + '"')) +
      input('data','Data allowance',pack.data,'maxlength="80" placeholder="e.g. 1.5 GB/day"') +
      '</div><details class="editor-details"><summary>More details</summary><div class="form-grid">' +
      input('name','Plan name',item.name,'maxlength="120" placeholder="Optional"') +
      input('currency','Currency',item.currency,'required pattern="[A-Za-z]{3}" maxlength="3"') +
      input('calls','Calls',pack.calls,'maxlength="80" placeholder="e.g. Unlimited"') +
      input('sms','SMS',pack.sms,'maxlength="80" placeholder="e.g. 100/day"') +
      input('talktime','Talktime credit',pack.talktime,'maxlength="80" placeholder="e.g. ₹81.75"') +
      input('reference','Recharge reference',pack.reference,'maxlength="120"') +
      optionField('beneficiary',item.beneficiary) + optionField('payer',item.payer) + optionField('owner',item.owner) +
      '<label class="field full"><span>Notes</span><textarea name="notes" maxlength="2500" rows="2">' + esc(item.notes) +
      '</textarea></label></div></details></section>' +
      (existing ? '<section class="editor-group recharge-editor-group"><div class="row-actions wrap">' +
        action('recharge-again','Recharge again','repeat-2','primary') + action('delete','Delete recharge','trash-2','secondary danger') +
        '</div></section>' : '') + '</div></form>';
    updateRechargeForm($('#recharge-form'));
    if (!dialog.open) dialog.showModal();
    refreshIcons(dialog);
    $('#dialog-title').focus({ preventScroll:true });
  }
  function updateRechargeForm(form) {
    const controls = form.elements;
    const operator = controls.operator.value === 'Other' ? controls.otherOperator.value : controls.operator.value;
    const icon = $('#recharge-operator-icon');
    if (icon.dataset.operator !== operator) {
      icon.dataset.operator = operator;
      icon.hidden = !operator;
      icon.innerHTML = operator ? operatorIcon(operator) : '';
      refreshIcons(icon);
    }
    const validity = controls.validity;
    validity.querySelector('[value=base]').disabled = controls.kind.value === 'base';
    if (controls.kind.value === 'base' && validity.value === 'base') validity.value = 'days';
    for (const [id,show] of Object.entries({
      'recharge-operator':controls.operator.value === 'Other',
      'recharge-activation':!controls.queued.checked,
      'recharge-days':validity.value === 'days',
      'recharge-end':validity.value === 'date',
      'recharge-refunded':controls.outcome.value === 'refunded'
    })) {
      const fields = $('#' + id);
      fields.hidden = !show;
      fields.disabled = !show;
    }
    let preview = '';
    if (controls.queued.checked) preview = 'Enter the activation date when the operator starts the pack.';
    else if (validity.value === 'base') preview = 'Uses the expiry of the base plan covering this line on activation day.';
    else if (validity.value === 'days' && /^2\d{3}-\d{2}-\d{2}$/.test(controls.start.value) && controls.days.valueAsNumber > 0 && controls.days.validity.valid) {
      const end = Ledger.addDays(controls.start.value,controls.days.valueAsNumber - 1);
      preview = 'Valid through ' + dateLabel(end,{day:'numeric',month:'short',year:'numeric'});
    }
    $('#recharge-expiry-preview').textContent = preview;
  }
  function fillRechargeLine(form) {
    const { line, operator, otherOperator, last4 } = form.elements;
    const known = data.subscriptions.filter(item => item.recharge?.line.toLowerCase() === line.value.trim().toLowerCase())
      .map(item => item.recharge);
    const carriers = [...new Set(known.map(pack => pack.operator))];
    if (!operator.value && carriers.length === 1) {
      operator.value = Ledger.rechargeOperators.includes(carriers[0]) ? carriers[0] : 'Other';
      if (operator.value === 'Other') otherOperator.value = carriers[0];
    }
    const carrier = operator.value === 'Other' ? otherOperator.value : operator.value;
    const digits = [...new Set(known.filter(pack => pack.operator === carrier && pack.last4).map(pack => pack.last4))];
    if (!last4.value && digits.length === 1) last4.value = digits[0];
  }
  function saveRecharge(form) {
    const values = Object.fromEntries(new FormData(form));
    const operator = values.operator === 'Other' ? values.otherOperator : values.operator;
    const fields = Object.fromEntries(['method','beneficiary','payer','owner'].map(key => [
      key, values[key + 'Saved'] === 'new' ? values[key] : values[key + 'Saved'].slice('value:'.length)
    ]));
    const item = Ledger.subscription({ ...editItem, ...fields,
      name:values.name.trim() || operator.trim() + ' ' + Ledger.rechargeKinds[values.kind].toLowerCase(),
      amount:Ledger.toMinor(values.amount), currency:values.currency.toUpperCase(), start:values.start,
      end:values.end, notes:values.notes, recharge:{...values,operator,queued:values.queued === 'on',days:Number(values.days)}
    });
    return saveItem(item,'Recharge saved',form);
  }
  function rechargeAgain(item) {
    const pack = item.recharge;
    const latest = pack.kind === 'base' ? data.subscriptions.filter(row => row.recharge?.kind === 'base' &&
      Ledger.sameLine(row.recharge,pack))
      .map(row => Ledger.rechargeEnd(row,data.subscriptions)).sort().at(-1) : '';
    const start = latest >= at ? Ledger.addDays(latest,1) : at;
    const duration = pack.validity === 'date' && !pack.queued && item.end ? Ledger.daysBetween(item.start,item.end) + 1 : 0;
    const reuseDays = duration > 0 && duration <= 1095;
    showRechargeEditor({ ...item, id:uuid(), start, end:'', payments:[], prices:[], notes:'',
      recharge:{ ...pack, purchased:at, queued:false, outcome:'paid', refundDate:'', reference:'',
        validity:reuseDays ? 'days' : pack.validity, days:reuseDays ? duration : pack.days }
    });
  }
  function historyMarkup() {
    return [...editItem.prices.map(price => ({ ...price, label:'Price effective', key:price.date, type:'price' })),
      ...editItem.payments.map(payment => ({ ...payment, label:cap(payment.type), key:payment.id }))]
      .sort((a,b) => b.date.localeCompare(a.date)).map(row => '<div class="list-row"><div><strong>' + esc(row.label + ' · ' + money(row.amount / 100, editItem.currency)) + '</strong><small>' + esc(row.date + (row.note ? ' · ' + row.note : '')) + '</small></div>' +
      action('remove-history','','x','icon-button','aria-label="Remove ' + esc(row.label) + '" data-type="' + row.type + '" data-key="' + esc(row.key) + '"') + '</div>').join('') || '<small>No price changes, payments or refunds recorded.</small>';
  }
  const commonPeriods = [['weekly','Weekly'],['monthly','Monthly'],['annual','Yearly']];

  function editorLabel(label, icon, tone = '') {
    return '<span class="editor-label"><span class="editor-glyph ' + tone + '">' + i(icon) + '</span>' + label + '</span>';
  }

  function showEditor(item = makeItem(), existing = false, advanced = false) {
    editItem = { ...item, prices:[...item.prices], payments:[...item.payments] };
    const periods = [...commonPeriods, ['other','Other']];
    const knownPeriod = commonPeriods.some(([key]) => key === item.plan);
    const otherPeriods = Ledger.plans.filter(plan => !commonPeriods.some(([key]) => key === plan));
    const currencies = [...new Set([item.currency, data.settings.currency, 'INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'])];
    const amountLabel = existing && item.prices.length ? 'Initial price' : 'Price';
    const title = existing ? esc(item.name) : 'Add subscription';
    const dateRow = (name, label, value, required = false) => '<label class="editor-row editor-inline">' + editorLabel(label, 'calendar-days', 'date-glyph') +
      '<input type="date" name="' + name + '" value="' + esc(value) + '"' + (required ? ' required' : '') + '></label>';
    dialog.innerHTML = '<form id="subscription-form"><header class="dialog-head"><div class="editor-toolbar">' +
      action('close','','x','icon-button editor-close','aria-label="Close editor"') +
      '<button class="primary editor-save" type="submit">' + i('check') + '<span>Save <span class="sr-only">subscription</span></span></button></div>' +
      '<div class="editor-heading"><h2 id="dialog-title" tabindex="-1">' + title + '</h2>' +
      (existing ? '<span class="badge ' + item.status + '">' + cap(item.status) + '</span>' : '') +
      '</div><p class="form-message" id="form-message" role="alert"></p></header><div class="dialog-body">' +
      '<div class="editor-group">' +
      '<label class="editor-row editor-service">' + editorLabel('Service name','layers-3') +
      '<input name="name" value="' + esc(item.name) + '" placeholder="e.g. Netflix" required maxlength="120" list="service-names"></label>' +
      '<div class="editor-row editor-inline"><label for="editor-amount">' + editorLabel(amountLabel,'wallet','price-glyph') + '</label>' +
      '<div class="editor-price"><input id="editor-amount" name="amount" value="' + esc(existing || item.name ? item.amount / 100 : '') + '" required inputmode="decimal" placeholder="0.00">' +
      '<input aria-label="Currency" name="currency" value="' + esc(item.currency) + '" required pattern="[A-Za-z]{3}" maxlength="3" list="editor-currencies" autocapitalize="characters" spellcheck="false"></div></div>' +
      '<div class="editor-row"><fieldset class="period-picker"><legend>' + editorLabel('Billing period','repeat-2','period-glyph') + '</legend>' +
      '<div class="editor-segments">' + periods.map(([key,label]) => '<label><input type="radio" name="billing" value="' + key + '"' +
        ((knownPeriod ? item.plan : 'other') === key ? ' checked' : '') + '><span>' + label + '</span></label>').join('') + '</div></fieldset>' +
      '<fieldset id="other-period" class="editor-subfields">' + select('otherPlan','Other billing period',otherPeriods.map(plan => [plan,labels[plan]]),knownPeriod ? 'quarterly' : item.plan) + '</fieldset>' +
      '<fieldset id="custom-period" class="editor-subfields form-grid">' +
      input('interval','Repeat every',item.interval || 1,'type="number" min="1" max="730" required') +
      select('unit','Interval unit',[['day','Days'],['week','Weeks'],['month','Months'],['year','Years']],item.unit || 'month') + '</fieldset></div>' +
      dateRow('start','Start date',item.start,true) +
      '<fieldset id="trial-period">' + dateRow('trialExpiry','Trial expires',item.plan === 'free-trial' ? item.renewal : '',true) +
      '<div class="editor-row">' + check('convert','Converts to a paid monthly plan',item.convert) + '</div></fieldset>' +
      '<fieldset id="end-period">' + dateRow('end','Term end date',item.end) + '</fieldset>' +
      '</div><datalist id="service-names">' + CATALOG.map(entry => '<option value="' + esc(entry.name) + '"></option>').join('') + '</datalist>' +
      '<datalist id="editor-currencies">' + currencies.map(code => '<option value="' + esc(code) + '"></option>').join('') + '</datalist>' +
      '<div class="editor-group editor-options">' +
      (['active','paused'].includes(item.status) ? '<label class="editor-row editor-inline editor-status">' + editorLabel('Active','power','price-glyph') +
        '<input type="checkbox" role="switch" name="active"' + (item.status === 'active' ? ' checked' : '') + '></label>' : '') +
      '<div class="editor-row editor-inline editor-method"><label for="saved-method">' + editorLabel('Payment method','credit-card') + '</label>' +
      optionPicker('method',item.method) + '</div>' +
      '<details id="advanced" class="editor-details"' + (advanced ? ' open' : '') + '><summary>More details</summary><div class="form-grid">' +
      '<fieldset id="next-period" class="full">' + input('renewal','First or next billing date',item.plan === 'free-trial' ? '' : item.renewal,'type="date"') + '</fieldset>' +
      input('website','Website',item.website,'inputmode="url" autocomplete="url" autocapitalize="none" spellcheck="false" maxlength="400" placeholder="example.com"') +
      optionField('category',item.category) +
      optionField('beneficiary',item.beneficiary) +
      optionField('payer',item.payer) +
      optionField('owner',item.owner) +
      input('tags','Tags',item.tags,'maxlength="250" placeholder="e.g. streaming, family"') +
      '<div class="full">' + input('cancel','Cancellation date',item.cancel,'type="date"') + '</div>' +
      '<div class="full editor-renewal">' + check('auto','Automatically renews',item.auto) + '</div>' +
      '<label class="field full"><span>Notes</span><textarea name="notes" maxlength="2500" rows="2">' + esc(item.notes) + '</textarea></label>' +
      '<div class="settings-row full"><span id="edit-icon">' + service(item, true) + '</span>' +
      action('icon','Upload icon','upload') + (local ? '' : action('discover','Find favicon','image')) +
      action('remove-icon',local ? 'Remove upload' : 'Remove icon','x','secondary',local && !item.icon ? 'hidden' : '') +
      '<input type="file" id="icon-file" accept="image/png,image/jpeg,image/gif,image/webp,image/x-icon" hidden></div></div></details></div>' +
      (existing ? '<div class="editor-group editor-options"><details class="editor-details"><summary>Price, payment and refund history</summary><div class="history-form">' +
      select('historyType','Entry type',[['payment','Payment'],['refund','Refund'],['price','Price change']],'payment') +
      input('historyDate','Date',at,'type="date"') + input('historyAmount','Amount','','inputmode="decimal" placeholder="0.00"') +
      '<div class="full">' + input('historyNote','Memo (optional)','','maxlength="300"') + '</div>' +
      '<div class="full">' + action('history','Add entry','plus') + '</div></div><div class="history-list" id="history-list">' + historyMarkup() + '</div></details>' +
      '<details class="editor-details"><summary>Manage subscription</summary><div class="row-actions wrap">' +
      action('duplicate','Duplicate','copy') + (item.status === 'active' ? action('pause','Pause','pause') + action('cancel','Cancel subscription','ban') : action('resume','Resume','play')) +
      (item.status !== 'archived' ? action('archive','Archive','archive') : '') + action('delete','Delete','trash-2','secondary danger') +
      '</div></details></div>' : '') + '</div></form>';
    updatePlan($('#subscription-form'));
    if (!dialog.open) dialog.showModal();
    refreshIcons(dialog);
    $('#dialog-title').focus({ preventScroll:true });
  }

  function selectedPlan(form) {
    const period = form.elements.billing.value;
    return period === 'other' ? form.elements.otherPlan.value : period;
  }

  function updatePlan(form) {
    const plan = selectedPlan(form);
    const trial = plan === 'free-trial';
    const fixed = plan === 'fixed-term';
    const oneTime = ['prepaid','lifetime'].includes(plan);
    for (const [id, visible] of Object.entries({
      'other-period': form.elements.billing.value === 'other',
      'custom-period': plan === 'custom',
      'trial-period': trial,
      'end-period': fixed || plan === 'prepaid',
      'next-period': !oneTime && !trial
    })) {
      const fields = $('#' + id);
      fields.hidden = !visible;
      fields.disabled = !visible;
    }
    form.elements.end.required = fixed;
    $('#end-period .editor-label').lastChild.textContent = fixed ? 'Term end date' : 'Coverage ends';
    if (trial && !form.elements.amount.value) form.elements.amount.value = '0';
  }

  function draft() {
    const form = $('#subscription-form');
    const values = Object.fromEntries(new FormData(form));
    const { billing, otherPlan, active, trialExpiry, historyType, historyDate, historyAmount, historyNote, ...fields } = values;
    const plan = selectedPlan(form);
    const renewal = plan === 'free-trial' ? trialExpiry : fields.renewal || '';
    const status = form.elements.active ? active === 'on' ? 'active' : 'paused' : editItem.status;
    const choices = Object.fromEntries(optionFields.map(field => {
      const selected = fields[field + 'Saved'];
      delete fields[field + 'Saved'];
      return [field, selected === 'new' ? fields[field] : selected.slice('value:'.length)];
    }));
    return {
      ...editItem, ...fields, ...choices, plan, renewal, status, website:fields.website.trim(), amount:Ledger.toMinor(fields.amount),
      currency:fields.currency.trim().toUpperCase(), auto:fields.auto === 'on', convert:fields.convert === 'on',
      interval:Number(fields.interval || 1), unit:fields.unit || 'month', end:fields.end || '',
      anchor:renewal === (editItem.renewal || '') ? editItem.anchor : null
    };
  }
  const editorError = message => { $('#form-message').textContent = message; };
  function saveItem(item, message, form = $('#subscription-form')) {
    const saveOptions = optionFields.filter(field => form.elements[field + 'Saved']?.value === 'new');
    return save({ type:'save', item, saveOptions }, message, editorError);
  }
  async function discover(website) {
    if (!live || !Ledger.host(website)) return '';
    try { return await rpc('discoverIcon', website); } catch (_) { return ''; }
  }
  async function saveDraft() {
    if (busy) return;
    const form = $('#subscription-form');
    editorError('');
    let item = Ledger.subscription(draft());
    const hasKnownIcon = CATALOG.some(entry => entry.name.toLowerCase() === item.name.toLowerCase() || entry.domain === Ledger.host(item.website));
    if (live && item.website && !hasKnownIcon && !item.icon && !editItem.skipIcon) {
      busy = true;
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try { item.icon = await discover(item.website); }
      finally { busy = false; button.disabled = false; }
      if (!dialog.open) return;
    }
    await saveItem(item, 'Subscription saved');
  }
  async function iconFile(file) {
    if (!file || file.size > 2500000 || !/^image\/(png|jpeg|gif|webp|x-icon)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, GIF, WebP or ICO up to 2.5 MB.');
    const image = new Image();
    const url = URL.createObjectURL(file);
    try {
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 96; canvas.height = 96;
      const ratio = 96 / Math.max(image.naturalWidth,image.naturalHeight);
      const width = image.naturalWidth * ratio;
      const height = image.naturalHeight * ratio;
      canvas.getContext('2d').drawImage(image,(96 - width) / 2,(96 - height) / 2,width,height);
      return Ledger.icon(canvas.toDataURL('image/webp',.85));
    } finally { URL.revokeObjectURL(url); }
  }
  function updateIcon(value) {
    editItem.icon = value;
    const form = $('#subscription-form');
    $('#edit-icon').innerHTML = service({ ...editItem, name: form.elements.name.value, website: form.elements.website.value }, true);
    if (local) dialog.querySelector('[data-action="remove-icon"]').hidden = !value;
  }
  function historyAdd() {
    const form = $('#subscription-form');
    const values = Object.fromEntries(new FormData(form));
    const type = values.historyType;
    const amount = Ledger.toMinor(values.historyAmount);
    const date = Ledger.date(values.historyDate,true);
    if (type === 'price') {
      editItem.prices = [...editItem.prices.filter(row => row.date !== date), { date, amount }];
    } else {
      if (!amount) throw new Error('Payments and refunds must be greater than zero.');
      editItem.payments.push({ id:uuid(), type, date, amount, note:values.historyNote });
    }
    form.elements.historyAmount.value = '';
    form.elements.historyNote.value = '';
    $('#history-list').innerHTML = historyMarkup();
    refreshIcons(dialog);
    editorError('Entry added. Save the subscription to keep it.');
  }
  async function exportFile(type, content, mime, filename = 'subledger-' + now() + '.' + type) {
    const file = new File([content], filename, { type:mime });
    if (local && navigator.canShare?.({ files:[file] })) {
      try {
        await navigator.share({ files:[file] });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.target = '_self';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function importFile(file, restore) {
    if (!file) return;
    if (file.size > 6500000) throw new Error('File exceeds the 6.5 MB import limit.');
    const content = await file.text();
    if (!restore && /\.csv$/i.test(file.name)) {
      const records = Ledger.importCsv(content,uuid);
      await save({ type:'csv', data:records });
      return;
    }
    const snapshot = Ledger.migrate(JSON.parse(content));
    if (restore && !confirm('Replace this ledger with the backup? Export your current ledger first if you want to keep it.')) return;
    await save({ type:restore ? 'restore' : 'merge', data:snapshot }, 'Backup restored');
  }
  async function handleAction(button) {
    const { action: command, id, date, type, key } = button.dataset;
    if (!data || busy) return;
    if (command === 'spend-period') {
      spendPeriod = button.dataset.period;
      $('.spend-value').textContent = money(Ledger.report(data, at).normalized * spendingPeriods[spendPeriod][1]);
      for (const control of document.querySelectorAll('.spend-period')) control.setAttribute('aria-pressed', String(control === button));
      return;
    }
    if (command === 'toggle-filters') {
      showFilters = !showFilters;
      $('#plan-filters').hidden = !showFilters;
      button.setAttribute('aria-expanded', String(showFilters));
      return;
    }
    if (command === 'add-recharge' || command === 'add' && route === 'recharges') { showRechargeEditor(); return; }
    if (command === 'add') { showEditor(); return; }
    if (command === 'edit') {
      const item = data.subscriptions.find(record => record.id === id);
      if (item) (item.recharge ? showRechargeEditor : showEditor)(item,true);
      return;
    }
    if (command === 'recharge-again') { rechargeAgain(editItem); return; }
    if (command === 'close') { dialog.close(); return; }
    if (command === 'theme') {
      await save({ type:'settings', settings:{ ...data.settings, theme:document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' } }, 'Appearance updated');
      return;
    }
    if (command === 'day') {
      const group = $('#activity-' + date);
      group?.focus({ preventScroll:true });
      group?.scrollIntoView({ block:'start', behavior:reduceMotion.matches ? 'auto' : 'smooth' });
      return;
    }
    if (['prev','next','this-month'].includes(command)) {
      month = command === 'this-month' ? at.slice(0,7) + '-01' : Ledger.addMonths(month,command === 'prev' ? -1 : 1);
      render();
      $(command === 'this-month' ? '#calendar-month-title' : '[data-action="' + command + '"]')?.focus({ preventScroll:true });
      return;
    }
    if (command === 'json') { await exportFile('json', JSON.stringify(data), 'application/json'); return; }
    if (command === 'csv') { await exportFile('csv', Ledger.exportCsv(data), 'text/csv;charset=utf-8'); return; }
    if (command === 'backup-export' || command === 'backup-restore') {
      const timestamp = Number(button.dataset.timestamp);
      if (command === 'backup-export') {
        const raw = await LocalStore.readBackup(timestamp);
        await exportFile('json', raw, 'application/json', 'subledger-weekly-' + backupDate(timestamp) + '.json');
      } else if (confirm('Replace the current ledger with the backup from ' + backupLabel(timestamp) + '?')) {
        const raw = await LocalStore.readBackup(timestamp);
        await save({ type:'restore', data:JSON.parse(raw) }, 'Weekly backup restored');
      }
      return;
    }
    if (command === 'drive-disconnect') {
      if (!confirm('Stop sending changes from this device? The service can still back up the last copy it received.')) return;
      await LocalStore.saveDrive(null);
      driveConfig = undefined;
      clearTimeout(driveRetry);
      render();
      notify('Device disconnected');
      return;
    }
    if (command === 'calendar-export') {
      const until = Ledger.addDays(at, 90);
      const events = [...Ledger.report(data, at).upcoming.filter(event => !event.paid && event.date < until),
        ...Ledger.rechargeEvents(data.subscriptions,at,until)].sort((a,b) => a.date.localeCompare(b.date));
      if (!events.length) { notify('No upcoming renewals to export.'); return; }
      const leadInput = $('#preferences [name=lead]');
      if (!leadInput.reportValidity()) return;
      await exportFile('ics', CalendarExport.create(events, Number(leadInput.value)), 'text/calendar;charset=utf-8');
      return;
    }
    if (command === 'import' || command === 'restore') {
      const picker = $('#file-picker');
      picker.dataset.restore = String(command === 'restore');
      picker.accept = command === 'restore' ? '.json' : '.json,.csv';
      picker.value = '';
      picker.click();
      return;
    }
    if (command === 'clear-demo') {
      if (confirm('Remove all subscriptions and reset preferences in this browser?')) await save({type:'restore',data:Ledger.blank()},'Demo ledger cleared');
      return;
    }
    if (command === 'remove-option') {
      await save({ type:'option', field:optionsField, name:button.dataset.option, remove:true }, 'Option removed');
      return;
    }
    editorError('');
    const form = $('#subscription-form');
    if (command === 'icon') { $('#icon-file').click(); return; }
    if (command === 'remove-icon') { editItem.skipIcon = true; updateIcon(''); return; }
    if (command === 'discover') {
      if (!live) { editorError(local ? 'Choose an icon image to use from your device.' : 'Favicon discovery runs in the deployed app. You can upload an icon here.'); return; }
      if (!Ledger.host(form.elements.website.value)) { editorError('Enter a valid HTTPS website first.'); return; }
      const source = editItem;
      button.disabled = true;
      const icon = await discover(form.elements.website.value);
      button.disabled = false;
      if (dialog.open && editItem === source) {
        if (icon) updateIcon(icon);
        else editorError('A favicon could not be found. Try uploading an icon.');
      }
      return;
    }
    if (command === 'history') { historyAdd(); return; }
    if (command === 'remove-history') {
      if (type === 'price') editItem.prices = editItem.prices.filter(row => row.date !== key);
      else editItem.payments = editItem.payments.filter(row => row.id !== key);
      $('#history-list').innerHTML = historyMarkup();
      refreshIcons(dialog);
      return;
    }
    if (command === 'duplicate') {
      const item = Ledger.subscription(draft());
      showEditor({ ...item, id:uuid(), name:item.name + ' (copy)', cancel:'', status:'active', prices:[], payments:[] },false,true);
      return;
    }
    if (command === 'delete') {
      if (confirm('Permanently delete ' + editItem.name + ' and its financial history?')) {
        await save({ type:'delete', id:editItem.id }, editItem.recharge ? 'Recharge deleted' : 'Subscription deleted', editorError);
      }
      return;
    }
    if (['pause','cancel','resume','archive'].includes(command)) {
      if (!form.reportValidity()) return;
      const item = draft();
      item.status = { pause:'paused', cancel:'cancelled', resume:'active', archive:'archived' }[command];
      if (command === 'resume') item.cancel = '';
      if (command === 'cancel' && !item.cancel) item.cancel = item.start > at ? item.start : at;
      await saveItem(Ledger.subscription(item), 'Subscription updated');
    }
  }
  function changeRoute() {
    const target = location.hash.slice(1);
    const previous = route;
    route = Object.hasOwn(routes,target) ? target : compactLayout.matches ? 'subscriptions' : 'overview';
    render();
    main.focus({ preventScroll:true });
    window.scrollTo(0,0);
    if (route !== previous && !reduceMotion.matches) {
      main.animate([{ opacity:.75, transform:'translateY(3px)' },{ opacity:1, transform:'translateY(0)' }], { duration:160, easing:'ease-out' });
    }
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (button) handleAction(button).catch(error => dialog.open ? editorError(error.message) : notify(error.message));
  });
  document.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      if (event.target.id === 'subscription-form') await saveDraft();
      if (event.target.id === 'recharge-form') await saveRecharge(event.target);
      if (event.target.id === 'drive-setup') {
        const values = Object.fromEntries(new FormData(event.target));
        const endpoint = new URL(values.endpoint);
        if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
            endpoint.pathname !== '/' || endpoint.search || endpoint.hash || !/^[A-Za-z0-9_-]{32,128}$/.test(values.key.trim())) {
          throw new Error('Enter the HTTPS backup service address and a valid device key.');
        }
        const config = { endpoint:endpoint.origin, key:values.key.trim(), device:await LocalStore.driveDevice() };
        const submit = event.target.querySelector('[type="submit"]');
        submit.disabled = true;
        try {
          driveStatus = await driveRequest(config,'/status');
          await LocalStore.saveDrive(config);
          driveConfig = config;
          driveError = '';
          render();
          syncDrive();
          notify('Drive backup connected');
        } finally {
          submit.disabled = false;
        }
      }
      if (event.target.id === 'saved-options') {
        const { field, name } = Object.fromEntries(new FormData(event.target));
        if (await save({ type:'option', field, name }, 'Option saved')) $('#option-name').focus();
      }
      if (event.target.id === 'preferences') {
        const values = Object.fromEntries(new FormData(event.target));
        const rates = {};
        for (const line of values.rates.split('\n').map(value => value.trim()).filter(Boolean)) {
          const entry = /^([A-Za-z]{3})\s*=\s*(\d+(?:\.\d+)?)$/.exec(line);
          if (!entry) throw new Error('Use the format USD=85 for each exchange rate.');
          rates[entry[1].toUpperCase()] = Number(entry[2]);
        }
        await save({ type:'settings', settings:Ledger.settings({ ...values, currency:values.currency.toUpperCase(), lead:Number(values.lead), rates }) }, 'Preferences saved');
      }
    } catch (error) { if (dialog.open) editorError(error.message); else notify(error.message); }
  });
  document.addEventListener('input', event => {
    if (event.target.id === 'recharge-search') {
      rechargeFilter.search = event.target.value;
      $('#recharge-results').innerHTML = rechargeResults();
      refreshIcons(main);
      return;
    }
    if (event.target.form?.id === 'recharge-form' && ['start','days'].includes(event.target.name)) {
      updateRechargeForm(event.target.form);
    }
    if (event.target.id !== 'search') return;
    filter.search = event.target.value;
    const summary = Ledger.report(data,at);
    $('#subscription-results').innerHTML = subscriptionResults(summary);
    refreshIcons(main);
  });
  if (local) {
    document.addEventListener('load', event => {
      const image = event.target;
      if (image.matches?.('.website-favicon')) image.classList.add('favicon-ready');
    }, true);
    document.addEventListener('error', event => {
      const image = event.target;
      if (!image.matches?.('.website-favicon') || !image.isConnected) return;
      const { faviconHost } = image.dataset;
      if (faviconHost && navigator.onLine) {
        delete image.dataset.faviconHost;
        image.src = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(faviconHost) + '&sz=64';
      } else {
        image.remove();
      }
    }, true);
  }
  document.addEventListener('change', async event => {
    const element = event.target;
    try {
      if (element.form?.id === 'recharge-form') {
        const form = element.form;
        if (element.name === 'line' || element.name === 'operator') fillRechargeLine(form);
        if (element.name === 'purchased') {
          if (form.elements.start.value === form.dataset.purchase) form.elements.start.value = element.value;
          form.dataset.purchase = element.value;
        }
        updateRechargeForm(form);
      }
      if (element.id === 'recharge-status') {
        rechargeFilter.status = element.value;
        $('#recharge-results').innerHTML = rechargeResults();
        refreshIcons(main);
      }
      if (element.name === 'website') {
        element.value = Ledger.websiteUrl(element.value);
        if (local) updateIcon(editItem.icon || '');
      }
      if (element.name === 'billing' || element.name === 'otherPlan') updatePlan(element.form);
      if (element.dataset.optionPicker) {
        const input = element.form.elements[element.dataset.optionPicker];
        const adding = element.value === 'new';
        input.hidden = !adding;
        input.disabled = !adding;
        if (adding) input.focus();
      }
      if (element.id === 'option-list') {
        optionsField = element.value;
        render();
        $('#option-list').focus();
      }
      if (element.id === 'chart-period') { chartPeriod = Number(element.value); render(); $('#chart-period').focus(); }
      if (element.id === 'dimension') { dimension = element.value; render(); $('#dimension').focus(); }
      const filterName = { 'status-filter':'status', 'category-filter':'category', 'sort-filter':'sort' }[element.id];
      if (filterName) { filter[filterName] = element.value; render(); document.getElementById(element.id).focus(); }
      if (element.id === 'file-picker') await importFile(element.files[0], element.dataset.restore === 'true');
      if (element.id === 'icon-file' && element.files[0]) {
        const source = editItem;
        const icon = await iconFile(element.files[0]);
        if (dialog.open && source === editItem) updateIcon(icon);
        element.value = '';
      }
    } catch (error) { if (dialog.open) editorError(error.message); else notify(error.message); }
  });
  // Open the relevant details section when an advanced native field is invalid.
  dialog.addEventListener('invalid', event => {
    const section = event.target.closest('details');
    if (section) section.open = true;
  }, true);
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  window.addEventListener('hashchange',changeRoute);
  compactLayout.addEventListener('change', changeRoute);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (data?.settings.theme === 'system') render(); });
  if (local) document.addEventListener('visibilitychange', () => {
    if (!data || document.hidden) return;
    refreshWeeklyBackups();
    syncDrive();
    const date = now();
    if (date === at) return;
    if (month === at.slice(0,7) + '-01') month = date.slice(0,7) + '-01';
    at = date;
    render();
  });
  if (local) {
    window.addEventListener('online', () => { repaintDriveStatus(); syncDrive(); });
    window.addEventListener('offline',repaintDriveStatus);
  }
  (async () => {
    try {
      const loaded = local ? { data:await LocalStore.load() } : live ? await rpc('loadLedger') : { data:getDemo() };
      if (local) driveConfig = await LocalStore.loadDrive();
      data = loaded.data;
      at = loaded.today || now();
      month = at.slice(0,7) + '-01';
      sheetUrl = loaded.sheetUrl;
      $('#demo-label').hidden = live || local;
      $('#workspace-status').textContent = local ? 'Stored on this device' : live ? 'Private Google Sheet' : 'Local demo';
      changeRoute();
      if (local) {
        refreshWeeklyBackups();
        syncDrive();
      }
    } catch (error) {
      main.innerHTML = '<div class="notice" role="alert">' + esc(error.message) + '</div>';
      refreshIcons();
    }
  })();
})();
