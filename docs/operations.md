# Deploy, update and recover SubLedger

## Initial deployment

1. Create a Google Sheet under the Google account that will use SubLedger. In **Share**, set General access to **Restricted** and keep yourself as its only collaborator. Name it and retain its Sheets URL.
2. Choose **Extensions → Apps Script** from that sheet. In Apps Script **Project Settings**, enable **Show appsscript.json manifest file in editor**.
3. From the repository, run `npm ci` and `npm run build`. In the bound project use the editor to paste `dist/gas/Server.gs` into a Script file named **Server**, `dist/gas/Domain.gs` into **Domain**, and `dist/gas/Index.html` into an HTML file named **Index**. Replace the manifest with `dist/gas/appsscript.json`. For repeated deployments, clasp is optional. If using it, set its root directory to `dist/gas` and keep its config and credentials private.
4. Save the project. Select **setup** and click **Run** from the editor. Authorize the requested Google services with your owner account. Setup creates the SubLedger tab and an hourly reminders trigger. Projects using a standard Google Cloud project also need the Google Calendar API enabled in that project. The default Apps Script project enables the advanced service through the manifest.
5. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Only myself**. Click **Deploy** and save the resulting `/exec` URL. Open it from the same signed-in Google account.
6. Add a test record, reload and verify it appears in the private spreadsheet. Open the deployment in a private window or another Google account to verify access is denied. Remove the test record when finished.

The deployment requires Google to supply the exact owner address to the application. A blank or mismatched Google session is denied. If you encounter this, verify the selected account, deployment settings, sheet ownership and the account that ran setup. Do not change the web app to public access.

## Open on iPhone

1. After deployment, copy the `/exec` web app URL to your iPhone using a private channel.
2. Open the URL directly in Safari and sign in with the Google account that ran `setup`. Use a regular Safari tab for the first sign-in.
3. Add a temporary subscription on iPhone. Open the same `/exec` URL on desktop and confirm it shows the record. Delete the temporary record once the check passes.
4. To pin the app, tap Safari’s **Share → Add to Home Screen → Add**. If iOS shows **Open as Web App**, you can enable it to launch in its own window.
5. If a Home Screen launch asks you to sign in again, use the same owner account. If sign-in loops in the Home Screen window, use the original Safari URL or add the shortcut with **Open as Web App** turned off when that option is available.

The iPhone and desktop use the same private Sheet. Calendar and email reminders run in Apps Script while the app is closed.

## Updates

Export JSON before updating. Build the new version, replace the same three source files and manifest, and save. Deploy via **Deploy → Manage deployments → Edit → New version** to retain the deployment URL. The runtime validates and migrates supported snapshots on load. Run **setup** again if the trigger is missing or Google prompts for a new permission. For rollback, select the prior deployment version. If the schema changed, use the matching pre-update backup in a compatible version.

## Data, payments and reminders

- Open **Settings → Open spreadsheet** or use the Sheets URL retained at setup. The **SubLedger** tab displays record kinds, IDs and labels with JSON payload segments in columns D–G. The app owns this tab. Place manual notes or analysis in a separate sheet or copy.
- Set the first or next billing date to the next known charge for an existing subscription. A blank date anchors billing to the start date. A short-month renewal such as February 28 preserves the original anchor for a subscription that started on the 31st. Specify a date for a manual renewal and advance it after renewing. Enter a cancellation date to stop future charges starting on that date. Record payments and refunds in the subscription’s history. Payments on a scheduled billing date reduce the projected balance of that charge. Effective-date price entries change future projections without changing recorded transactions.
- The 12-month forecast starts today and groups charges into 12 consecutive periods anchored on today’s day of month. The chart tooltip gives each period’s date range. The month’s actual payments and refunds use calendar-month boundaries. Weekly and day-based normalized costs use a mean Gregorian year. Missing exchange rates exclude affected foreign amounts from reporting totals.
- Set email or Calendar reminders under Settings. The hourly trigger checks dates in the configured timezone. Email sends one digest of newly due items to the owner. Calendar creates all-day events on the primary calendar for upcoming dates, reconciles changes on the next run, and uses popup lead times up to 28 days. It processes up to 25 event updates per run with a 350-event scheduling window limit. Use the account’s Calendar notification settings and device permissions to receive popups.
- In **Apps Script → Executions**, inspect failures for `runReminders_`. Calendar retries reuse event IDs. Email claims are persisted before sending to prevent automatic duplicate attempts. A `claimed` row after a failure means delivery is uncertain. Check your inbox before sending a replacement manually. Google quotas and trigger scheduling can delay delivery.

## Back up and restore

- **Full backup** — In Settings choose **Export JSON**. Keep a dated copy in a private location. It contains subscriptions, settings, pricing and payments, and cached icons. Restore retains deployment-specific reminder claims from the current sheet so a same-sheet restore does not replay completed reminders.
- **CSV exchange** — Use **Export CSV** for subscription fields or **Import file** to merge. Minimum CSV headers are `name,amount,start`. Use a decimal amount and an ISO date such as `2026-01-31`. Exact IDs and matching subscription fingerprints are skipped. CSV omits history, custom icons and application settings.
- **Restore into a working deployment** — Export the current ledger first. Then choose **Restore JSON**, select the backup and confirm replacement. Verify the currency, timezone, subscription count and a price or payment history entry.
- **Recover a damaged spreadsheet** — Use Google Sheets version history to restore the SubLedger tab at its last valid revision, or create a fresh private Sheet and deploy a new bound project using the initial instructions. Restore the most recent JSON after setup. If replacing the original deployment, disable its reminders trigger in Apps Script first to avoid notifications from both deployments. Fresh deployments have fresh reminder claims.
- **Independent access** — You retain normal access to the underlying Google Sheet and can download or make a copy from Sheets. The versioned JSON export provides the full portable application data, including fields that do not fit the CSV format.

## Verification after deployment

Check a month-end renewal, record a payment and a refund, and export then re-import a JSON backup to check deduplication. For reminder verification, add a test renewal within your lead window, turn on the desired channel and inspect Apps Script Executions after the hourly trigger runs. Let it run twice and verify one event or one email delivery for that occurrence. Repeat on a phone browser and check owner-only access from a different account.
