# Deploy SubLedger with an iPhone

This route uses a standalone Apps Script project so you can create the spreadsheet in the Google Sheets app. Safari must be able to load and edit the desktop version of Google’s Apps Script editor.

1. Create a blank spreadsheet called **SubLedger** in Google Sheets. Keep sharing **Restricted**. Use **Share → Copy link**. Its ID is the string between `/d/` and the next slash in the link.
2. In Safari, open [Google Apps Script](https://script.google.com/home), sign in to the same Google account, and use the page menu to **Request Desktop Website**. Rotate to landscape. Choose **New project** and name it **SubLedger**.
3. In **Project Settings**, enable **Show appsscript.json manifest file in editor**. Under **Script Properties**, add `SHEET_ID` with the spreadsheet ID from step 1.
4. Download the iPhone bundle. In Files, tap the ZIP to extract it. The bundle contains text copies of the four project files for copying. Its compact Index file uses Safari 16.4 or later and loads the pinned Chart.js and Lucide libraries from jsDelivr with integrity checking. The full build bundles those libraries and is used for GitHub Actions deployments. In the Apps Script editor, put `Server.gs.txt` into a script file named **Server**, `Domain.gs.txt` into **Domain**, and `Index.html.txt` into an HTML file named **Index**. Replace the contents of **appsscript.json** with `appsscript.json.txt`.
5. In the server script file, add the following temporary function. Save, choose **initializeSubLedger** next to **Run**, and click **Run**. Authorize with the same Google account. After **Execution completed**, remove the temporary function and save again.

   ```javascript
   function initializeSubLedger() {
     setupStandalone_();
   }
   ```
6. Choose **Deploy → New deployment → Web app**. Use **Execute as: Me** and **Who has access: Only myself**. Copy the URL ending in `/exec`.
7. Open the URL in Safari and add one test subscription. Reload and confirm it’s still there. Open the Sheet in the Google Sheets app and check for the **SubLedger** tab. In Safari use **Share → Add to Home Screen** to pin the app.

If the Apps Script editor menus or source editor are unusable in mobile Safari, the deploy step needs a browser that can operate the desktop editor. Once deployed, the `/exec` app opens directly on iPhone.


## Update an existing iPhone deployment

For a frontend-only release, replace the contents of **Index.html** with the new compact `Index.html.txt` and save. Choose **Deploy → Manage deployments → Edit → New version → Deploy** on the existing web app. Reopen or reload the same `/exec` link. The phone layout opens on **Subscriptions** with a weekly, monthly and yearly spending switch. The moon icon switches to dark appearance.

From Safari, choose **Share → Add to Home Screen**. Enable **Open as Web App** if Safari offers it. The Home Screen icon uses the same deployment URL on future updates.
