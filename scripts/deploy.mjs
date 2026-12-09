import { readFile } from 'node:fs/promises';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error('Missing deployment configuration ' + name);
  return value;
}

async function request(url, operation, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(operation + ' failed with HTTP ' + response.status);
  return response.json();
}

const scriptId = encodeURIComponent(required('APPS_SCRIPT_ID'));
const deploymentId = encodeURIComponent(required('APPS_SCRIPT_DEPLOYMENT_ID'));
const auth = await request('https://oauth2.googleapis.com/token', 'Google authorization', {
  method: 'POST',
  body: new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: required('GOOGLE_OAUTH_CLIENT_ID'),
    client_secret: required('GOOGLE_OAUTH_CLIENT_SECRET'),
    refresh_token: required('GOOGLE_OAUTH_REFRESH_TOKEN')
  })
});
if (!auth.access_token) throw new Error('Google did not return an access token.');

const project = 'https://script.googleapis.com/v1/projects/' + scriptId;
const deployment = project + '/deployments/' + deploymentId;
const headers = { Authorization: 'Bearer ' + auth.access_token, 'Content-Type': 'application/json' };
const api = (url, operation, method = 'GET', payload) => request(url, operation, {
  method, headers, body: payload === undefined ? undefined : JSON.stringify(payload)
});
const existing = await api(deployment, 'Read deployment');
if (!existing.entryPoints?.some(entry => entry.entryPointType === 'WEB_APP')) {
  throw new Error('The configured deployment must be an existing web app.');
}

const files = await Promise.all([
  ['appsscript', 'JSON', 'appsscript.json'],
  ['Server', 'SERVER_JS', 'Server.gs'],
  ['Domain', 'SERVER_JS', 'Domain.gs'],
  ['Index', 'HTML', 'Index.html']
].map(async ([name, type, file]) => ({
  name, type, source: await readFile(new URL('../dist/gas/' + file, import.meta.url), 'utf8')
})));
const manifest = JSON.parse(files[0].source);
if (manifest.webapp?.access !== 'MYSELF' || manifest.webapp?.executeAs !== 'USER_DEPLOYING') {
  throw new Error('The build must declare an owner-only web app.');
}

const description = 'SubLedger ' + (process.env.GITHUB_SHA?.slice(0, 12) || 'release');
await api(project + '/content', 'Upload project files', 'PUT', { files });
const version = await api(project + '/versions', 'Create project version', 'POST', { description });
if (!Number.isInteger(version.versionNumber)) throw new Error('Google did not return the created version.');
await api(deployment, 'Update existing deployment', 'PUT', {
  deploymentConfig: { versionNumber: version.versionNumber, manifestFileName: 'appsscript', description }
});
console.log('Updated SubLedger to Apps Script version ' + version.versionNumber + '.');
