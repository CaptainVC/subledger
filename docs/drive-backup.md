# Automatic Google Drive backups

SubLedger sends a copy of your ledger to Drive only after you connect the backup service. Your public Pages site continues to run locally, and Cloudflare performs the automated backups. After each committed change, the app sends the latest plain JSON snapshot when online. Offline edits are read from device storage and sent when the app is next online. The daily Cloudflare schedule makes one dated file per week and keeps the latest three. It deletes the oldest only after confirming the new file in the backup folder.

## What the app can access

Use a dedicated Google Cloud OAuth app with only the `https://www.googleapis.com/auth/drive.file` scope. The service creates **SubLedger Backups** and a **Sync staging** subfolder to hold the current copy. The app never asks you to select existing Drive files. Google limits access to files the OAuth app creates or files you explicitly grant to that app. This is file-scoped access rather than a folder ACL, and the OAuth credential can create additional files. The worker itself only writes its staged file, copies it into the dedicated folder, and rotates files with its backup markers in that folder.

Google refresh credentials stay encrypted in the worker's storage. The device key only permits submitting a JSON snapshot or checking sync status. The service pairs to the first device that syncs. It does not return Drive credentials or file contents. Device and worker credentials are excluded from exported JSON. If you suspect a compromise, revoke the Google app under your Google Account's third-party connections and rotate the worker's device and setup keys.

## One-time setup

1. In Cloudflare **Workers & Pages**, create a Worker from the existing GitHub repository. Use the repository root, branch `main`, and deploy command `npx --yes wrangler@4.172.1 deploy --config cloud/wrangler.toml`. The config creates a Durable Object and a daily cron trigger. You can also run that command with Wrangler in an authenticated Cloudflare session. Note the HTTPS Worker address ending in `.workers.dev`. Keep Cloudflare's Git integration connected so future pushes update the service.
2. In a dedicated [Google Cloud project](https://console.cloud.google.com/), enable the **Google Drive API**. Configure the OAuth consent screen and create a **Web application** OAuth client. Add the exact redirect URI `https://YOUR-WORKER.workers.dev/oauth/callback`. Request only the Drive file scope. Use **In production** for ongoing use. Google can expire refresh tokens after seven days when an external OAuth app is in Testing.
3. In the Worker's **Settings → Variables and Secrets**, add these runtime secrets. Use a password manager to generate three distinct random keys with 32 or more letters, numbers, underscores, or hyphens. Keep secrets out of GitHub code and chat.

   | Secret | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | Google OAuth client ID |
   | `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
   | `BACKUP_ADMIN_TOKEN` | Random key reserved for the worker setup page |
   | `BACKUP_DEVICE_TOKEN` | Different random key for the SubLedger device |
   | `DRIVE_TOKEN_KEY` | Third random key used by the worker to protect its stored Google credentials |

4. Open the Worker's `/setup` page in Safari and enter the setup key. Select the Google account that should own the backup folder and grant the file-scope permission. Verify that **SubLedger Backups** appears in Drive.
5. Open SubLedger from its Home Screen icon so the service pairs with your installed app. Under **Settings → Google Drive backups**, enter the worker's base HTTPS address and the device key. A saved ledger should show **Last synced**. The daily job runs at **04:00 UTC** and writes at most one backup for each week beginning on a Monday. Check for the first dated file after the next run.

## Restore and reconnect

Open a dated JSON file in Drive, save it to Files, then use **Settings → Restore JSON**. The backup copy is in the same plain JSON format as the manual export. For a replacement phone, rotate the device key in the Cloudflare dashboard, authorize the same Google account again from the Worker's `/setup` page to reset the revision counter, and connect the replacement phone. Disconnecting a phone stops its uploads. To stop the scheduled backups too, revoke the Google authorization.

## Provider documentation

- [Google Drive API scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)
- [Cloudflare Workers Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

## Setup key troubleshooting

Set `BACKUP_ADMIN_TOKEN` as a **Secret** in the production Worker's **Settings → Variables and Secrets**. Confirm the version with the secret is deployed and use its production `.workers.dev/setup` URL. Paste the secret's value into the form. The Worker accepts 32 to 128 letters, numbers, hyphens or underscores. Use the admin key on the setup page and the device key in the installed app.
