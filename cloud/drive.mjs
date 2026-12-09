export const scope = 'https://www.googleapis.com/auth/drive.file';
const oauthEndpoint = 'https://oauth2.googleapis.com/token';
const driveEndpoint = 'https://www.googleapis.com/drive/v3/files';
const uploadEndpoint = 'https://www.googleapis.com/upload/drive/v3/files';
const fields = 'id,name,parents,appProperties,createdTime';
const kind = 'subledgerBackup';

export async function token(env, parameters) {
  const response = await fetch(oauthEndpoint, {
    method:'POST', body:new URLSearchParams({
      ...parameters, client_id:env.GOOGLE_CLIENT_ID, client_secret:env.GOOGLE_CLIENT_SECRET
    }),
    signal:AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('Google authorization failed. Reconnect through the backup service setup page.');
  const result = await response.json();
  if ((result.scope && result.scope.trim() !== scope) || !result.access_token) {
    throw new Error('Google returned an unexpected backup permission.');
  }
  return result;
}

export function googleDrive(accessToken) {
  async function request(url, method = 'GET', payload, mime = 'application/json') {
    const response = await fetch(url, {
      method, headers:{ Authorization:'Bearer ' + accessToken, 'Content-Type':mime },
      body:payload === undefined ? undefined : mime === 'application/json' ? JSON.stringify(payload) : payload,
      signal:AbortSignal.timeout(25000)
    });
    if (!response.ok) throw new Error('Google Drive request failed (HTTP ' + response.status + ').');
    return response.status === 204 ? undefined : response.json();
  }

  return {
    folder: (name, parent) => request(driveEndpoint + '?fields=id', 'POST', {
      name, mimeType:'application/vnd.google-apps.folder', ...(parent ? { parents:[parent] } : {})
    }),
    file: id => request(driveEndpoint + '/' + encodeURIComponent(id) + '?fields=id,trashed'),
    stagingFile: parent => request(driveEndpoint + '?fields=id', 'POST',
      { name:'latest.json', mimeType:'application/json', parents:[parent] }),
    update: (id, json) => request(uploadEndpoint + '/' + encodeURIComponent(id) + '?uploadType=media&fields=id',
      'PATCH', json, 'application/json; charset=utf-8'),
    copies: async parent => {
      const files = [];
      const query = new URLSearchParams({
        q:"'" + parent + "' in parents and trashed = false and appProperties has { key='" + kind + "' and value='weekly' }",
        fields:'nextPageToken,files(' + fields + ')', pageSize:'100'
      });
      while (true) {
        const result = await request(driveEndpoint + '?' + query);
        files.push(...(result.files || []));
        if (!result.nextPageToken) return files;
        query.set('pageToken',result.nextPageToken);
      }
    },
    copy: (id, parent, week) => request(driveEndpoint + '/' + encodeURIComponent(id) + '/copy?fields=' + fields,
      'POST', { name:'subledger-weekly-' + week + '.json', parents:[parent], appProperties:{[kind]:'weekly',week} }),
    remove: id => request(driveEndpoint + '/' + encodeURIComponent(id), 'DELETE')
  };
}

export function weekOf(timestamp) {
  const date = new Date(timestamp);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0,10);
}

export async function rotateWeekly(drive, folder, staging, week) {
  const isBackup = file => file.id && file.parents?.includes(folder) &&
    file.appProperties?.[kind] === 'weekly' && /^\d{4}-\d{2}-\d{2}$/.test(file.appProperties.week);
  const existing = (await drive.copies(folder)).filter(isBackup);
  if (!existing.some(file => file.appProperties?.week === week)) {
    const created = await drive.copy(staging, folder, week);
    if (!isBackup(created)) throw new Error('Google Drive did not confirm the new backup.');
    existing.push(created);
  }
  existing.sort((a,b) => (b.appProperties?.week || '').localeCompare(a.appProperties?.week || '') ||
    (b.createdTime || '').localeCompare(a.createdTime || '') || b.id.localeCompare(a.id));
  const kept = new Set();
  for (const file of existing) {
    const date = file.appProperties.week;
    if (kept.size === 3 || kept.has(date)) await drive.remove(file.id);
    else kept.add(date);
  }
}
