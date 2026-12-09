# SubLedger

The [local iPhone edition](docs/local-app.md) stores a JSON ledger on your device and supports offline use, file backups and automated static updates. The original Google Apps Script edition remains available from the same source.

SubLedger tracks personal subscriptions and recurring expenses. Both editions default to INR and Asia/Kolkata. The original Apps Script edition uses your private Google Sheet.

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

Open `http://localhost:3000/app/` for the local app or `http://localhost:3000/` for the sample demo on the computer running the dev server. The local app starts empty. The sample demo includes example subscriptions and stores changes separately. Google Calendar, email and server-side favicon discovery run in the Apps Script edition.

## Build and deploy

`npm run build` writes the Apps Script source files to `dist/gas`, a self-contained browser demo to `dist/demo/index.html`, and the installable website to `dist/pwa`. Chart.js, Lucide, Manrope and the service catalog artwork are bundled at build time from pinned packages. No build tools or package manager are needed in Apps Script.

| File | Purpose |
| --- | --- |
| `src/Domain.js` | Shared recurrence, reporting, validation and data exchange |
| `src/pwa/` | Local JSON storage, offline cache, app install assets and calendar export |
| `src/Server.gs` | Owner authorization, Sheets persistence, favicon caching and reminders |
| `src/client.js` | Five browser screens and app interactions |
| `src/index.html` and `src/styles.css` | HTML shell and responsive visual system |
| `test/` | Node tests for the domain and Apps Script service boundaries |

The shared ledger supports up to 500 subscriptions, 150 price changes and 250 payment/refund entries per subscription, subject to a 6 MB ledger limit. Costs use two decimal places per source currency. The ledger uses user-entered exchange rates and shows missing currencies beside affected totals.
