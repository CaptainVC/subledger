# SubLedger product requirements

SubLedger gives one person in India a private, portable record of subscriptions and recurring expenses. The primary jobs are adding a charge in under a minute, seeing what will renew next, and distinguishing an annual bill from its effective monthly cost.

## V1 requirements

- Start with INR, Asia/Kolkata, monthly billing, active status and automatic renewal. Offer catalog shortcuts and an expandable section for less common fields.
- Track service details, dates, currency, category, tags, beneficiary, payer, account owner, payment method nickname, notes and renewal mode. Support editing, duplication, pause/resume, cancellation, archive and deletion.
- Support weekly, monthly, quarterly, annual and custom cadences, recurring fixed terms, prepaid or lifetime one-time charges, and free trials with explicit expiry and optional conversion.
- Show normalized spending, upcoming scheduled cash charges and 12 rolling billing-month buckets beginning today. Include manual renewals as conditional charges. Display actual payments and refunds separately. Use explicit manual reporting rates for foreign currencies and flag excluded amounts.
- Support Google Calendar events or email reminders with lead time. Keep the spreadsheet private and provide full JSON backups and tabular CSV subscription exchange.
- Use a responsive five-screen interface. The local demo uses clearly identified sample data. The production ledger begins empty.

## Delivery phases and acceptance

| Phase | Acceptance |
| --- | --- |
| 1. Data and calculations | Test month-end anchoring, leap years, trial conversion, stop dates, upfront timing, price effective dates, refunds, reporting rates and backup migration. |
| 2. Owner workflows | Add, edit and manage subscriptions, record financial history, use search and filters, navigate the calendar and inspect costs on desktop and mobile. |
| 3. Ownership and operations | Reject unauthorized calls and stale writes, validate imported records before committing, deduplicate repeated imports and reminders, and document owner-only deployment, updates and recovery. |

## Risks and alternatives

Apps Script has execution, mail and service quotas and trigger timing is approximate. Email sending and Sheets updates cannot share a transaction. Reminder claims prevent repeated automatic email attempts, and the owner can inspect trigger failures in Apps Script and claim state in the spreadsheet. A manually supplied exchange rate is a planning estimate. Favicon lookup uses a best-effort Google-hosted endpoint and transmits the service hostname. Custom icons and initials remain available. Workspace administrators may restrict Apps Script deployment or service scopes. If Apps Script is unavailable, use the spreadsheet and CSV exports directly or run the local browser-only edition. Shared access, bank synchronization and payment credential storage are outside V1.
