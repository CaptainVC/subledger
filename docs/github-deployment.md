# Deploy updates from GitHub

SubLedger is hosted in Google Apps Script. GitHub Actions builds and tests the source, then publishes a new version to the existing Apps Script deployment. Its `/exec` URL and backing Sheet are retained. Anyone using a Safari Home Screen shortcut gets the new version when they reopen or reload it.

## One-time setup

1. Deploy the first owner-only version in Google using the [deployment guide](operations.md) or [iPhone guide](iphone-setup.md). Verify that saving a test record writes to the private Sheet.
2. In [Apps Script user settings](https://script.google.com/home/usersettings), turn on the Google Apps Script API. In a Google Cloud project, enable the Google Apps Script API and create an OAuth client. Authorize it with the same Google account that deployed SubLedger using `https://www.googleapis.com/auth/script.projects` and `https://www.googleapis.com/auth/script.deployments`, requesting offline access. Google’s OAuth Playground can exchange an authorization code when configured with your own OAuth client and an authorized redirect URI of `https://developers.google.com/oauthplayground`. A refresh token issued to an external OAuth app in Testing can expire after seven days. Follow Google’s publishing and verification requirements for an enduring authorization.
3. In the private GitHub repository under **Settings → Secrets and variables → Actions**, add these repository variables and secrets.

| Type | Name | Value |
| --- | --- | --- |
| Variable | `APPS_SCRIPT_ID` | Script ID from Apps Script Project Settings |
| Variable | `APPS_SCRIPT_DEPLOYMENT_ID` | Existing web app deployment ID from Manage deployments |
| Secret | `GOOGLE_OAUTH_CLIENT_ID` | Deployment OAuth client ID |
| Secret | `GOOGLE_OAUTH_CLIENT_SECRET` | Deployment OAuth client secret |
| Secret | `GOOGLE_OAUTH_REFRESH_TOKEN` | Owner-account refresh token for the deployment scopes |

4. In GitHub Actions, open **Checks → Run workflow** on `main`. Verify the same iPhone URL serves the new version. Later pushes to `main` deploy automatically after tests pass. Pull requests run checks. Keep credentials in GitHub Actions secrets and keep the repository private.

Until the deployment ID is configured, the workflow runs the normal checks. Deployment uploads the four project files, creates a version and updates the existing web app. Keep deployment changes in Git so an editor-only source change does not get overwritten on the next publication. Roll back from Apps Script **Manage deployments** or revert the change on `main` and deploy again.
