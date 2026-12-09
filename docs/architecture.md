# Architecture and data model

A Node.js build script assembles a shared HTML shell for Google Apps Script and a static local demo. Vanilla JavaScript renders views and Chart.js charts with Lucide icons. The frontend and Apps Script use the same domain functions. Production uses google.script.run. The demo uses browser local storage.

The private spreadsheet contains a SubLedger tab with kind, ID, display label and JSON payload columns. A metadata row stores schema version, revision and settings. Other rows store subscriptions and reminder claims. A script lock serializes reads and writes. The writer checks the incoming revision and commits the table using one contiguous range write. Text cells use fixed prefixes at the storage boundary to prevent formula interpretation. Currency values are stored as integer hundredths of the source currency. Date-only values are ISO strings. UTC calendar arithmetic provides DST-free date operations. Today follows the configured IANA timezone.

| Record | Fields |
| --- | --- |
| Subscription | UUID, name, website, cached raster icon, amount, currency, cadence, interval, start, first billing or renewal, original month anchor, optional end or cancellation, status, renewal mode, classification and notes |
| Price | Effective date and amount in the subscription currency |
| Payment | UUID, date, integer amount, payment or refund type, memo |
| Settings | Reporting currency, timezone, display theme, rates, reminder mode and lead time |
| Reminder claim | Subscription ID, occurrence date, mode, delivery state and optional Calendar event ID |

Monthly recurrences clamp from the original day every time. An explicit renewal date retains the start-day anchor when it matches the clamped start day in its month. Other explicit dates set a new anchor. Fixed terms include charges through the term end. Cancellation takes effect at the start of its stated day. Archived and paused items have no projected charges. A manually renewed item contributes one conditional charge, with further charges dependent on updating its next renewal. Trials display an expiry even if they do not convert, and use monthly billing after expiry when converted. Prepaid and lifetime subscriptions schedule one upfront payment. Recurring normalization uses the current effective price and an average Gregorian year for weekly and custom day intervals.

Each Apps Script RPC checks the configured owner email against the active and effective Google accounts. Deployment starts with a bound script and uses Google's Only myself restriction. A scheduled trigger separately checks the effective account. Automatic icon lookup uses a fixed HTTPS upstream, disables redirects and caches only bounded raster responses.
