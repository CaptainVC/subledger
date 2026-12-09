# Local SubLedger

The iPhone install is a Progressive Web App. Its static files can be deployed from GitHub and opened full screen from an iPhone Home Screen icon. After installing, open it online once from the Home Screen icon so it can cache the app for offline use. The current Google deployment can export its data for a one-time transfer.

## Data and backups

- Your ledger is an unencrypted, versioned JSON document stored in IndexedDB under the app's web address. The browser stores it on the device. There is no account, spreadsheet connection or remote ledger.
- Install the app first and open it from its icon. Safari and the installed app can have distinct storage. Devices and site addresses can also have separate ledgers.
- Use **Settings → Export JSON**. On iPhone, share the exported file to Google Drive or save it in Files, including iCloud Drive. Use **Restore JSON** to load a backup into another device or recover after clearing storage. A Drive backup is a manual snapshot.
- To move from Apps Script, export JSON from the existing app, install and open the new app, then use **Restore JSON**. Check subscription counts and payment histories before retiring the old app. Keep the same hosting address for future updates.
- Removing the installed app, clearing website data or losing a device can remove the local ledger. Keep a recent backup outside the app.

## Reminders

The renewal calendar and cash forecast work locally. Export upcoming events and add them to a calendar to receive alerts managed by that calendar. Exported events are a snapshot of the dates and prices at the time of export. SubLedger does not run email or background reminder jobs in this edition.

## Hosting and updates

The GitHub Pages workflow publishes only the static application after checks pass. It does not publish any ledger or backup. On GitHub plans that support Pages for a private repository, set **Settings → Pages → Build and deployment → Source → GitHub Actions** and enable the repository variable `PUBLISH_LOCAL_APP` with value `true`. Another option is connecting the private repository to a static host that supports GitHub deployments. Give the host the build command `npm run build` and set its output directory to `dist/pwa`. Choose a permanent HTTPS address and deploy from `main`. If you choose free GitHub Pages with a public repository, publish only after deciding that public access to the app code is acceptable.

Once installed, the same web address serves new releases. Close and reopen the app online to load a published release. The stored JSON is separate from the offline cache.
