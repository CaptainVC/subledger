import test from 'node:test';
import assert from 'node:assert/strict';
import Ledger from '../src/Domain.js';
import app, { DriveBackup } from '../cloud/worker.mjs';
import { rotateWeekly, scope, token } from '../cloud/drive.mjs';

const owner = 'https://captainvc.github.io';
const workerUrl = 'https://backup.example.workers.dev';
const env = {
  APP_ORIGIN:owner, GOOGLE_CLIENT_ID:'test-client', GOOGLE_CLIENT_SECRET:'test-secret',
  BACKUP_ADMIN_TOKEN:'A'.repeat(43), BACKUP_DEVICE_TOKEN:'B'.repeat(43), DRIVE_TOKEN_KEY:'C'.repeat(43)
};
const json = data => Response.json(data);
const ledger = revision => JSON.stringify({ ...Ledger.blank(),revision });

test('worker authorizes only Drive file scope and accepts uploads without granting reads', async t => {
  const db = new Map();
  const storage = {
    get: async key => db.get(key),
    put: async (key,value) => db.set(key,value),
    delete: async key => db.delete(key)
  };
  const worker = new DriveBackup({storage},env);
  const binding = { ...env, BACKUPS:{getByName:() => ({fetch:(input,init) => worker.fetch(new Request(input,init))})} };
  const files = [];
  const weekly = [];
  let uploaded;
  t.mock.method(globalThis,'fetch',async (url, options) => {
    const endpoint = new URL(url);
    if (endpoint.hostname === 'oauth2.googleapis.com') {
      assert.equal(options.body.get('client_id'),env.GOOGLE_CLIENT_ID);
      if (options.body.get('grant_type') === 'authorization_code') {
        assert.ok(options.body.get('code_verifier'));
        return json({scope,access_token:'drive-access',refresh_token:'private-refresh-token'});
      }
      assert.equal(options.body.get('refresh_token'),'private-refresh-token');
      return json({scope,access_token:'drive-access'});
    }
    assert.equal(options.headers.Authorization,'Bearer drive-access');
    if (endpoint.pathname === '/drive/v3/files' && options.method === 'POST') {
      const item = { ...JSON.parse(options.body),id:'file-' + files.length };
      files.push(item);
      return json({id:item.id});
    }
    if (endpoint.pathname === '/upload/drive/v3/files/file-2') {
      uploaded = options.body;
      return json({id:'file-2'});
    }
    if (endpoint.pathname === '/drive/v3/files' && options.method === 'GET') {
      assert.match(endpoint.searchParams.get('q'),/'file-0' in parents/);
      return json({files:weekly});
    }
    if (endpoint.pathname === '/drive/v3/files/file-2/copy') {
      const item = {id:'weekly-' + weekly.length, ...JSON.parse(options.body)};
      weekly.push(item);
      return json(item);
    }
    throw new Error('Unexpected request to ' + endpoint.pathname);
  });
  const request = (path, options) => app.fetch(new Request(workerUrl + path, options),binding);
  const device = { Origin:owner,'X-SubLedger-Device':'1'.repeat(32),Authorization:'Bearer ' + env.BACKUP_DEVICE_TOKEN,'Content-Type':'application/json' };
  assert.equal((await request('/weekly',{method:'POST'})).status,404);
  assert.equal((await request('/sync',{method:'POST',headers:{...device,Origin:'https://other.example'},body:ledger(1)})).status,403);
  assert.equal((await request('/status',{headers:{Origin:owner}})).status,401);
  assert.equal((await request('/status',{headers:device})).status,409);
  const denied = await request('/setup',{method:'POST',body:new URLSearchParams({key:env.BACKUP_DEVICE_TOKEN})});
  assert.equal(denied.status,401);
  const setup = await request('/setup',{method:'POST',body:new URLSearchParams({key:' ' + env.BACKUP_ADMIN_TOKEN + '\n'})});
  assert.equal(setup.status,303);
  const authorization = new URL(setup.headers.get('Location'));
  assert.equal(authorization.searchParams.get('scope'),scope);
  assert.equal(authorization.searchParams.get('include_granted_scopes'),'false');
  assert.equal(authorization.searchParams.get('access_type'),'offline');
  const callback = '/oauth/callback?code=mock&state=' + authorization.searchParams.get('state');
  assert.equal((await request(callback)).status,200);
  assert.equal((await request(callback)).status,400);
  assert.equal(files[0].name,'SubLedger Backups');
  assert.deepEqual(files[1].parents,['file-0']);
  assert.deepEqual(files[2].parents,['file-1']);
  assert.ok(!JSON.stringify(db.get('connection')).includes('private-refresh-token'));

  assert.equal((await request('/sync',{method:'POST',headers:device,body:'{}'})).status,400);
  const sync = await request('/sync',{method:'POST',headers:device,body:ledger(2)});
  assert.equal(sync.status,200);
  assert.equal(sync.headers.get('Access-Control-Allow-Origin'),owner);
  assert.equal(JSON.parse(uploaded).revision,2);
  assert.equal((await request('/status',{headers:{...device,'X-SubLedger-Device':'2'.repeat(32)}})).status,409);
  assert.equal((await request('/sync',{method:'POST',headers:device,body:ledger(1)})).status,409);
  await app.scheduled({},binding);
  await app.scheduled({},binding);
  assert.equal(weekly.length,1);
  const status = await (await request('/status',{headers:device})).json();
  assert.deepEqual(Object.keys(status).sort(),['revision','syncedAt','week']);
  assert.equal(status.revision,2);
  assert.equal((await request('/data',{headers:device})).status,404);
});

test('setup distinguishes missing runtime configuration, key format and a mismatched key', async () => {
  const setup = (variables,key) => new DriveBackup({storage:{}},variables).fetch(
    new Request(workerUrl + '/setup',{method:'POST',body:new URLSearchParams({key})})
  );
  const missing = await setup({...env,BACKUP_ADMIN_TOKEN:undefined},env.BACKUP_ADMIN_TOKEN);
  assert.equal(missing.status,503);
  assert.match(await missing.text(),/runtime secret on the production Worker/);
  const invalid = await setup(env,'too short');
  assert.equal(invalid.status,400);
  assert.match(await invalid.text(),/32 to 128/);
  const mismatch = await setup(env,'D'.repeat(43));
  assert.equal(mismatch.status,401);
  const body = await mismatch.text();
  assert.match(body,/does not match/);
  assert.ok(!body.includes(env.BACKUP_ADMIN_TOKEN));
});

test('rotation creates the new backup before deleting and leaves unrelated files alone', async () => {
  const events = [];
  const file = (id,week,parent = 'backups') => ({
    id,parents:[parent],appProperties:{subledgerBackup:'weekly',week}
  });
  const existing = [
    file('a','2026-11-16'), file('b','2026-11-23'), file('c','2026-11-30'),
    file('different-folder','2026-11-02','outside'), {id:'other',parents:['backups']}
  ];
  const drive = {
    copies: async folder => { assert.equal(folder,'backups'); return [...existing]; },
    copy: async (id,folder,week) => { events.push('copy'); return file('d',week,folder); },
    remove: async id => events.push('delete:' + id)
  };
  await assert.rejects(rotateWeekly({...drive,copy:async () => {throw new Error('Upload failed');}},'backups','latest','2026-12-07'));
  assert.deepEqual(events,[]);
  await rotateWeekly(drive,'backups','latest','2026-12-07');
  assert.deepEqual(events,['copy','delete:a']);
  existing.push(file('d','2026-12-07'));
  events.length = 0;
  await rotateWeekly(drive,'backups','latest','2026-12-07');
  assert.deepEqual(events,['delete:a']);
});


test('Google tokens with broader Drive permission are rejected', async t => {
  t.mock.method(globalThis,'fetch',async () => json({
    scope:scope + ' https://www.googleapis.com/auth/drive', access_token:'mock-token'
  }));
  await assert.rejects(token(env,{grant_type:'authorization_code'}),/unexpected backup permission/);
});
