import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import app from '../pages/out/_worker.js';
import {openDb} from './local-db.mjs';

const origin = 'https://pages.example';
const pass = 'test-fixture-password';
const env = {
  DB: openDb(),
  LOGIN_DIGEST: createHash('sha256').update(pass).digest('hex'),
  SYNC_DIGEST: 'unused'
};
function request(path, options) {
  return app.fetch(new Request(origin + path, options), env);
}
function login(password) {
  return request('/login', {method: 'POST', headers: {origin}, body: new URLSearchParams({password})});
}
const gate = await request('/');
assert.equal(gate.status, 401);
assert.equal(gate.headers.get('referrer-policy'), 'same-origin');
const primary = await login(pass);
assert.equal(primary.status, 303);
const cookie = primary.headers.get('set-cookie').split(';')[0];
const home = await request('/', {headers: {cookie}});
assert.equal(home.status, 200);
assert.equal(home.headers.get('referrer-policy'), 'same-origin');
assert.equal((await request('/api/phone-login', {method:'POST', headers:{cookie,origin:'https://other.example'}})).status,403);
const issue = () => request('/api/phone-login', {method:'POST', headers:{cookie,origin}}).then(r=>r.json());
const first = await issue(), second = await issue();
assert.equal((await login(first.code)).status,401);
assert.equal((await login(second.code)).status,303);
assert.equal((await login(second.code)).status,401);
const expired = await issue();
await env.DB.prepare("UPDATE kv SET value=json_set(value,'$.expires',0) WHERE k='phone-login'").run();
assert.equal((await login(expired.code)).status,401);
const logout = await request('/logout',{method:'POST',headers:{cookie,origin}});
assert.equal(logout.status,303);
assert.equal((await request('/api/state',{headers:{cookie}})).status,401);
console.log('PASS Pages form origin policy, authenticated phone code issuance, replacement, single use, expiry and logout');
