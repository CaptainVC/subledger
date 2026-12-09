# SubLedger

SubLedger is a personal subscription and recurring-expense ledger. The deployed app runs on Google Apps Script and stores your data in your private Google Sheet. The default reporting currency is INR and the default timezone is Asia/Kolkata.

- [Product requirements and acceptance criteria](docs/product.md)
- [Architecture and data model](docs/architecture.md)
- [Screen designs and navigation](docs/design.md)
- [Deploy, update, back up and restore](docs/operations.md)
- [Deploy updates automatically from GitHub](docs/github-deployment.md)

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm test
npm run dev
```

Open `http://localhost:3000/` on the computer running the dev server. The browser demo includes sample subscriptions and stores changes in local storage. Google Calendar, email and server-side favicon discovery run in the Apps Script deployment. Use Settings → Clear sample ledger for an empty demo.

## Build and deploy

`npm run build` writes the Apps Script source files to `dist/gas` and a self-contained browser demo to `dist/demo/index.html`. Chart.js, Lucide, Manrope and the service catalog artwork are bundled at build time from pinned packages. No build tools or package manager are needed in Apps Script.

| File | Purpose |
| --- | --- |
| `src/Domain.js` | Shared recurrence, reporting, validation and data exchange |
| `src/Server.gs` | Owner authorization, Sheets persistence, favicon caching and reminders |
| `src/client.js` | Five browser screens and app interactions |
| `src/index.html` and `src/styles.css` | HTML shell and responsive visual system |
| `test/` | Node tests for the domain and Apps Script service boundaries |

V1 assumes ordinary personal use within Google’s included Apps Script and Workspace service quotas. It supports up to 500 subscriptions, 150 price changes and 250 payment/refund entries per subscription, subject to a 6 MB ledger limit. Costs use two decimal places per source currency. The ledger uses user-entered exchange rates and shows missing currencies beside affected totals.
