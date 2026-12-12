# Local SubLedger

The iPhone install is a Progressive Web App. Its static files can be deployed from GitHub and opened full screen from an iPhone Home Screen icon. After installing, open it online once from the Home Screen icon so it can cache the app for offline use. The current Google deployment can export its data for a one-time transfer.

## Data and backups

- Your ledger is an unencrypted, versioned JSON document stored in IndexedDB under the app's web address. The browser stores it on the device. The local edition needs no account. [Automatic Google Drive backups](drive-backup.md) are optional.
- Install the app first and open it from its icon. Safari and the installed app can have distinct storage. Devices and site addresses can also have separate ledgers.
- Use **Settings → Export JSON**. On iPhone, share the exported file to Google Drive or save it in Files, including iCloud Drive. Use **Restore JSON** to load a backup into another device or recover after clearing storage. A Drive backup is a manual snapshot.
- To move from Apps Script, export JSON from the existing app, install and open the new app, then use **Restore JSON**. Check subscription counts and payment histories before retiring the old app. Keep the same hosting address for future updates.
- Removing the installed app, clearing website data or losing a device can remove the local ledger. Keep a recent backup outside the app.

### Automatic weekly backups on this device

After there is a saved ledger, SubLedger checks on launch, when it returns to the foreground, and after saving. It creates a plain JSON backup when at least seven days have elapsed since the last one. It keeps the latest three and removes the oldest only when the new backup is saved. Weeks when the app stays closed do not create extra files.

Go to **Settings → Weekly backups** to export a dated JSON file to Files or Drive, or restore a backup in the app. The automatic copies share the app's device storage. An exported file can survive clearing the app's storage.

## Saved options

Add reusable payment methods, beneficiaries, payers, account owners, and custom categories under **Settings → Saved options**. Choose an existing option in the subscription editor or select **Add new…** to add one while saving a subscription. Payment methods are nicknames such as “UPI AutoPay” or “Credit card”. Removing a saved option changes the picker while labels on existing entries stay available on those entries. Saved lists travel with JSON backups.

## Website icons

Enter a bare domain such as `example.com` and SubLedger adds `https://`. When a subscription has a website, the app tries that site's favicon and uses Google’s favicon lookup with only the hostname as a fallback. Uploaded icons take precedence. If the favicon is unavailable, the app shows the bundled icon or service initials.

## Reminders

**Calendar** lists every activity in the displayed month in date order, including scheduled renewals, logged payments and refunds, and mobile recharge activity. Slate marks past dates, amber marks today, and periwinkle marks upcoming dates. Tap a marked date to jump to its entries. Use the month arrows to see another month or **This month** to return.

The renewal calendar and cash forecast work locally. Export upcoming events and add them to a calendar to receive alerts managed by that calendar. Exported events are a snapshot of the dates and prices at the time of export. SubLedger does not run email or background reminder jobs in this edition.

## Hosting and updates

The GitHub Pages workflow publishes the static app after checks pass. To enable it on a public repository, select **Settings → Pages → Build and deployment → Source → GitHub Actions**. Trigger the first release with **Actions → Checks → Run workflow** on `main`. Future pushes to `main` publish automatically. Private repositories on a GitHub plan that supports Pages also need the repository variable `PUBLISH_LOCAL_APP` set to `true`.

For a different static host, give it the build command `npm run build` and the output directory `dist/pwa`. Choose a permanent HTTPS address and deploy from `main`.

Once installed, the same web address serves new releases. Close and reopen the app online to load a published release. The stored JSON is separate from the offline cache.

## Mobile recharges

Choose **Add entry → Recharge** to log a one-off prepaid purchase. Use a line nickname and optional last four digits. Choose the operator and pack type, then enter what you paid, when you bought it, and when it activates. If the operator has queued the pack, mark its activation date unknown until the date is confirmed.

For validity, enter the number of days, the operator's exact last valid date, or use **Ends with base plan** for an add-on. Day-based validity includes the activation date. An add-on inherits the end of the logged base plan covering that same line on the add-on's activation date. Talktime or balance top-ups can use **No tracked expiry**. Record any data, calls, SMS and talktime allowances, payment method, and receipt reference where useful.

**Entries** lists recharges alongside subscriptions. Search by line nickname, last four digits, operator or pack details. The status filter can show packs expiring within seven days, pending payments and failed attempts. Use **Recharge again** to reuse a pack's details and propose the day after the latest known base-plan expiry. Calendar shows purchases and plan expiries, and local calendar exports include upcoming expiries. Recharges contribute to actual spending, and both JSON backups and CSV carry recharge details.
