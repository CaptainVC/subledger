# Deploy SubLedger with an iPhone

This route uses a standalone Apps Script project so you can create the spreadsheet in the Google Sheets app. Safari must be able to load and edit the desktop version of Google’s Apps Script editor.

1. Create a blank spreadsheet called **SubLedger** in Google Sheets. Keep sharing **Restricted**. Use **Share → Copy link**. Its ID is the string between `/d/` and the next slash in the link.
2. In Safari, open [Google Apps Script](https://script.google.com/home), sign in to the same Google account, and use the page menu to **Request Desktop Website**. Rotate to landscape. Choose **New project** and name it **SubLedger**.
3. In **Project Settings**, enable **Show appsscript.json manifest file in editor**. Under **Script Properties**, add `SHEET_ID` with the spreadsheet ID from step 1.
4. Download the iPhone bundle. In Files, tap the ZIP to extract it. The bundle contains text copies of the four project files for copying. Its compact Index file uses Safari 16.4 or later and loads the pinned Chart.js and Lucide libraries from jsDelivr with integrity checking. The full build bundles those libraries and is used for GitHub Actions deployments. In the Apps Script editor, put `Server.gs.txt` into a script file named **Server**, `Domain.gs.txt` into **Domain**, and `Index.html.txt` into an HTML file named **Index**. Replace the contents of **appsscript.json** with `appsscript.json.txt`.
5. Save. Select **setupStandalone_** in the function dropdown, click **Run**, and authorize Google’s permissions with the same account.
6. Choose **Deploy → New deployment → Web app**. Use **Execute as: Me** and **Who has access: Only myself**. Copy the URL ending in `/exec`.
7. Open the URL in Safari and add one test subscription. Reload and confirm it’s still there. Open the Sheet in the Google Sheets app and check for the **SubLedger** tab. In Safari use **Share → Add to Home Screen** to pin the app.

If the Apps Script editor menus or source editor are unusable in mobile Safari, the deploy step needs a browser that can operate the desktop editor. Once deployed, the `/exec` app opens directly on iPhone.
