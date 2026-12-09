# NORTHSTAR // AIM OS: deployment and test checklist

## 1. Backend (Google Apps Script)

- [ ] Create a new Google Sheet, then open **Extensions > Apps Script**.
- [ ] Paste `Code.gs` over the default file.
- [ ] In **Project Settings**, tick **Show "appsscript.json" manifest file**, then paste `appsscript.json` over it.
- [ ] In `CONFIG`, fill `SETUP_PIN` (6 digits), `APP_URL` (your GitHub Pages URL, see step 2) and `BACKUP_EMAIL`.
- [ ] Run `setupSheet` and allow the permissions. Copy the **ntfy topic** from the execution log.
- [ ] Delete the PIN from `CONFIG` and save.
- [ ] Run `runSelfTests`. All lines should say PASS.
- [ ] Run `setupTriggers`.
- [ ] **Deploy > New deployment > Web app**, Execute as **Me**, Who has access **Anyone**. Copy the URL ending in `/exec`.

## 2. Frontend (GitHub Pages)

- [ ] Create a repository and upload these to its root, keeping the `js/` folder:
      `index.html`, `style.css`, `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `make-icons.html`, `js/`
- [ ] Do **not** upload `Code.gs` with your PIN or email filled in.
- [ ] **Settings > Pages > Deploy from a branch > main / (root)**.
- [ ] The URL will be `https://USERNAME.github.io/REPO/`. It must match `APP_URL`. If you change `APP_URL`, run `setupSheet` again.

## 3. Phone

- [ ] Open the URL in Chrome (Android) or Safari (iPhone), enter the `/exec` URL and PIN.
- [ ] Add to Home Screen.
- [ ] Install the **ntfy** app, tap **+**, subscribe to your topic. Allow notifications and turn off battery restriction for ntfy.
- [ ] In Apps Script run `testNotification`. The phone should receive it.

## 4. Test on the phone

- [ ] Add a task, tick it. The status shows `Synced` and the row appears in `Daily_Tasks`.
- [ ] Airplane mode, add a task, close and reopen the app. The task is still there. Go online: it appears in the sheet once.
- [ ] Save an audit with "Kal ka pehla kaam". Edit and save again: still one row in `Evening_Audit`.
- [ ] Next morning the hero screen shows that first task.
- [ ] After 8:30 PM the main button opens the audit.
- [ ] Settings > Export backup downloads a file.

## 5. Updating later

- **Backend:** paste the new code, save, then **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**. The URL stays the same. A "New deployment" would create a different URL.
- **Frontend:** upload the changed files **and** change `VERSION` in `sw.js` (for example `northstar-v2` to `northstar-v3`). The app then shows "Update available, tap to refresh".
- **Locked out:** run `unlock`. **New PIN:** add `function tmp() { changePin('123456'); }`, run it, delete it.
- **Topic leaked:** run `rotateNtfyTopic` and subscribe to the new topic.

## Sleep time update (if you already deployed the first version)

1. Replace `Code.gs`, run `setupSheet` once (adds the `Sleep_Time` column, old data stays), then deploy a **New version** as in section 5. Your PIN is already saved, so leave it empty.
2. Then upload `sw.js` and the `js/` folder to GitHub.

## Notes

- Notifications arrive within about 15 minutes of 6:30 AM and 9:30 PM PKT.
- A day counts for the streak with 1 completed task or a submitted audit, for every day type.
- `js/dom.js` is a small shared helper added beyond the original file list.
