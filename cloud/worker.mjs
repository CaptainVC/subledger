import Ledger from '../src/Domain.js';
import { googleDrive, rotateWeekly, scope, token, weekOf } from './drive.mjs';

const encoder = new TextEncoder();
const maxBytes = 6500000;
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unbase64 = text => Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), char => char.charCodeAt(0));
const digest = text => crypto.subtle.digest('SHA-256', encoder.encode(text));
const strong = value => typeof value === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(value);
const validDevice = value => /^[a-f\d-]{32,36}$/i.test(value || '');
const match = async (first, second) => {
  if (!strong(first) || !strong(second)) return false;
  const [a,b] = await Promise.all([digest(first),digest(second)]);
  const right = new Uint8Array(b);
  return new Uint8Array(a).reduce((difference, byte, index) => difference | (byte ^ right[index]),0) === 0;
};
const headers = { 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const redirectUri = request => new URL('/oauth/callback',request.url).href;
const page = (body, status = 200) => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SubLedger backup setup</title>' +
  '<style>body{font:1rem system-ui;max-width:34rem;margin:3rem auto;padding:0 1rem}input,button{font:inherit;padding:.5rem;margin:.35rem 0}input{max-width:95%}</style>' +
  '<h1>SubLedger Drive backup</h1>' + body, { status, headers:{ ...headers, 'Content-Type':'text/html; charset=utf-8',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'" }});
const setupPage = (message = '', status = 200) => page((message ? '<p role="alert">' + message + '</p>' : '') +
  '<p>Enter your setup key to connect the dedicated backup folder to Google Drive.</p>' +
  '<form method="post"><label>Setup key <input type="password" name="key" required maxlength="128" autocomplete="off" autocapitalize="none" spellcheck="false"></label><br>' +
  '<button>Connect to Google Drive</button></form>' +
  '<p>After restoring a ledger to a new phone, reconnect here using the same Google account before pairing the new device.</p>',status);

async function seal(key, refresh) {
  if (!strong(key)) throw new Error('The backup encryption key is missing.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await crypto.subtle.importKey('raw',await digest(key),'AES-GCM',false,['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},secret,encoder.encode(refresh));
  return { iv:base64(iv), ciphertext:base64(new Uint8Array(ciphertext)) };
}

async function unseal(key, data) {
  const secret = await crypto.subtle.importKey('raw',await digest(key),'AES-GCM',false,['decrypt']);
  const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(data.iv)},secret,unbase64(data.ciphertext));
  return new TextDecoder().decode(plaintext);
}

async function readBounded(request, limit) {
  if (Number(request.headers.get('Content-Length')) > limit || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let received = 0, result = '';
  while (true) {
    const {done,value} = await reader.read();
    if (done) return result + decoder.decode();
    received += value.length;
    if (received > limit) { await reader.cancel(); return null; }
    result += decoder.decode(value,{stream:true});
  }
}

function publicCors(response, origin) {
  response.headers.set('Access-Control-Allow-Origin',origin);
  response.headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type, X-SubLedger-Device');
  response.headers.set('Vary','Origin');
  return response;
}

export class DriveBackup {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
    this.queue = Promise.resolve();
  }

  fetch(request) {
    const work = this.queue.then(() => this.handle(request));
    this.queue = work.catch(() => {});
    return work;
  }

  async drive(connection) {
    const refreshToken = await unseal(this.env.DRIVE_TOKEN_KEY,connection.refresh);
    const result = await token(this.env,{grant_type:'refresh_token',refresh_token:refreshToken});
    return googleDrive(result.access_token);
  }

  async handle(request) {
    const url = new URL(request.url);
    const cors = url.pathname === '/sync' || url.pathname === '/status';
    if (cors && request.headers.get('Origin') !== this.env.APP_ORIGIN) return json({error:'Origin not authorized.'},403);
    const respond = response => cors ? publicCors(response,this.env.APP_ORIGIN) : response;
    try {
      if (cors && request.method === 'OPTIONS') return respond(new Response(null,{status:204,headers}));
      if (url.pathname === '/setup' && request.method === 'GET') return setupPage();
      if (url.pathname === '/setup' && request.method === 'POST') return await this.authorize(request);
      if (url.pathname === '/oauth/callback' && request.method === 'GET') return await this.callback(request,url);
      if (url.pathname === '/weekly' && request.method === 'POST') return await this.weekly();
      if (!cors) return json({error:'Not found.'},404);
      const supplied = request.headers.get('Authorization')?.replace(/^Bearer /,'');
      if (!(await match(supplied,this.env.BACKUP_DEVICE_TOKEN))) return respond(json({error:'Invalid device key.'},401));
      const connection = await this.storage.get('connection');
      if (!connection) return respond(json({error:'Connect Google Drive on the service setup page first.'},409));
      const device = request.headers.get('X-SubLedger-Device');
      if (!validDevice(device)) return respond(json({error:'Invalid device identifier.'},400));
      if (connection.device && connection.device !== device) {
        return respond(json({error:'This service is paired to another device. Reconnect from the service setup page to pair again.'},409));
      }
      if (url.pathname === '/status' && request.method === 'GET') return respond(json(this.status(connection)));
      if (url.pathname === '/sync' && request.method === 'POST') return respond(await this.sync(request,connection,device));
      return respond(json({error:'Method not allowed.'},405));
    } catch (error) {
      const known = /^(Google |Use the same |The backup encryption key)/.test(error.message);
      return respond(json({ error:known ? error.message : 'Backup service could not complete the request.' },502));
    }
  }

  async authorize(request) {
    const secret = this.env.BACKUP_ADMIN_TOKEN;
    const admin = typeof secret === 'string' ? secret.trim() : '';
    if (!strong(admin)) return setupPage('Set BACKUP_ADMIN_TOKEN as a runtime secret on the production Worker. Use 32 to 128 letters, numbers, hyphens or underscores.',503);
    const body = await readBounded(request,2048);
    const supplied = body && new URLSearchParams(body).get('key')?.trim();
    if (!strong(supplied)) return setupPage('Enter the setup key using 32 to 128 letters, numbers, hyphens or underscores.',400);
    if (!(await match(supplied,admin))) return setupPage('The setup key does not match the production Worker’s BACKUP_ADMIN_TOKEN. Enter that secret’s value.',401);
    if (!strong(this.env.DRIVE_TOKEN_KEY) || !strong(this.env.BACKUP_DEVICE_TOKEN) ||
        this.env.DRIVE_TOKEN_KEY === supplied || this.env.BACKUP_DEVICE_TOKEN === supplied ||
        this.env.DRIVE_TOKEN_KEY === this.env.BACKUP_DEVICE_TOKEN) {
      return setupPage('Set BACKUP_ADMIN_TOKEN, BACKUP_DEVICE_TOKEN and DRIVE_TOKEN_KEY to three distinct random keys in the production Worker’s runtime secrets.',503);
    }
    if (!this.env.GOOGLE_CLIENT_ID?.trim() || !this.env.GOOGLE_CLIENT_SECRET?.trim()) {
      return setupPage('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the production Worker’s runtime secrets.',503);
    }
    const state = random(), verifier = random();
    await this.storage.put('oauth',{state,verifier,expires:Date.now() + 600000});
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.search = new URLSearchParams({
      client_id:this.env.GOOGLE_CLIENT_ID, redirect_uri:redirectUri(request), response_type:'code',
      scope, access_type:'offline', include_granted_scopes:'false', prompt:'consent select_account',
      state, code_challenge:base64(new Uint8Array(await digest(verifier))), code_challenge_method:'S256'
    });
    return new Response(null,{status:303,headers:{...headers,Location:auth.href}});
  }

  async callback(request,url) {
    const oauth = await this.storage.get('oauth');
    const code = url.searchParams.get('code');
    if (!code || !oauth || oauth.expires < Date.now() || !(await match(oauth.state,url.searchParams.get('state')))) {
      return json({error:'Google setup expired. Start again from the setup page.'},400);
    }
    await this.storage.delete('oauth');
    const result = await token(this.env,{
      grant_type:'authorization_code', code, code_verifier:oauth.verifier, redirect_uri:redirectUri(request)
    });
    if (result.scope?.trim() !== scope || !result.refresh_token) throw new Error('Google did not grant offline access with the limited backup permission.');
    const refresh = await seal(this.env.DRIVE_TOKEN_KEY,result.refresh_token);
    const drive = googleDrive(result.access_token);
    const connection = await this.storage.get('connection');
    let updated;
    if (connection) {
      try {
        const [folder,staging] = await Promise.all([drive.file(connection.folder),drive.file(connection.staging)]);
        if (folder.trashed || staging.trashed) throw new Error('Missing backup folder');
      } catch {
        throw new Error('Use the same Google account and restore the backup folder if it was moved to Trash.');
      }
      updated = {...connection,refresh,revision:-1,device:null};
    } else {
      const progress = await this.storage.get('provisioning') || {};
      const folder = progress.folder || (await drive.folder('SubLedger Backups')).id;
      await this.storage.put('provisioning',{folder,...progress});
      const privateFolder = progress.privateFolder || (await drive.folder('Sync staging',folder)).id;
      await this.storage.put('provisioning',{folder,privateFolder,...progress});
      const {id:staging} = await drive.stagingFile(privateFolder);
      updated = {refresh,folder,staging,revision:-1,syncedAt:null,week:null};
    }
    await this.storage.put('connection',updated);
    await this.storage.delete('provisioning');
    return page('<p>Drive is connected. In SubLedger, open <strong>Settings → Google Drive backups</strong> and enter the service address and your device key.</p>');
  }

  status(connection) {
    return { revision:connection.revision, syncedAt:connection.syncedAt, week:connection.week };
  }

  async sync(request,connection,device) {
    let data;
    try {
      const raw = await readBounded(request,maxBytes);
      if (!raw) return json({error:'Invalid or oversized ledger.'},400);
      const parsed = JSON.parse(raw);
      if (!Number.isSafeInteger(parsed?.revision) || parsed.revision < 1) return json({error:'Save a ledger before syncing.'},400);
      data = Ledger.migrate(parsed);
    } catch {
      return json({error:'Invalid ledger backup.'},400);
    }
    if (data.revision < connection.revision) return json({error:'A newer revision was already synced. Reconnect the service if you restored to a new device.'},409);
    if (data.revision > connection.revision) {
      const drive = await this.drive(connection);
      await drive.update(connection.staging,JSON.stringify(data));
      connection = {...connection,device,revision:data.revision,syncedAt:new Date().toISOString()};
      await this.storage.put('connection',connection);
    }
    return json(this.status(connection));
  }

  async weekly() {
    let connection = await this.storage.get('connection');
    const week = weekOf(Date.now());
    if (!connection?.syncedAt || connection.week === week) return json({ok:true});
    const drive = await this.drive(connection);
    await rotateWeekly(drive,connection.folder,connection.staging,week);
    connection = {...connection,week};
    await this.storage.put('connection',connection);
    return json({ok:true});
  }
}

const backup = env => env.BACKUPS.getByName('subledger');
export default {
  fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (!['/setup','/oauth/callback','/sync','/status'].includes(pathname)) return json({error:'Not found.'},404);
    return backup(env).fetch(request);
  },
  async scheduled(event, env) {
    const result = await backup(env).fetch('https://internal/weekly',{method:'POST'});
    if (!result.ok) throw new Error('Weekly Drive backup failed.');
  }
};
