import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Outlook login, shared library and delegated delivery', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rainy-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const logo = join(dir, 'brand.png');
  writeFileSync(logo, Buffer.from('89504e470d0a1a0a', 'hex'));
  const admin = randomUUID(), second = randomUUID(), origin = 'http://localhost:8080';
  Object.assign(process.env, { AUTH_MODE:'outlook', MS_CLIENT_ID:randomUUID(), MS_TENANT_ID:randomUUID(),
    MS_CLIENT_SECRET:'fixture', QR_KEY:randomBytes(32).toString('hex'),
    SQLITE_PATH:':memory:', DATABASE_URL:'', NODE_ENV:'test', HOST:'127.0.0.1', PORT:'0',
    PUBLIC_ORIGIN:origin, ORGANIZATION_LOGO_PNG:logo, SMTP_HOST:'' });
  const { server } = await import('../src/server.ts');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  const local = 'http://127.0.0.1:' + server.address().port;
  const http = fetch;
  let challenge, sent, bearer, status = 202;
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    if (url.endsWith('/token')) {
      assert.equal(createHash('sha256').update(request.body.get('code_verifier')).digest('base64url'), challenge);
      return Response.json({access_token:request.body.get('code'), expires_in:3600});
    }
    assert.ok(url.startsWith('https://graph.microsoft.com/v1.0/me'));
    bearer = request.headers.Authorization.slice(7);
    if (url.endsWith('/sendMail')) {
      sent = JSON.parse(request.body).message;
      return new Response(null, {status});
    }
    return Response.json({id:bearer,userType:bearer === 'guest' ? 'Guest' : 'Member',mail:bearer+'@example.org'});
  });
  const get = (path, cookie = '') => http(local+path,{redirect:'manual',headers:{cookie}});
  const cookieOf = r => r.headers.get('set-cookie').split(';')[0];
  async function login(id, tamper = false) {
    const start = await get('/auth/outlook');
    const params = new URL(start.headers.get('location')).searchParams;
    challenge = params.get('code_challenge');
    const callback = '/auth/callback?code='+id+'&state='+ (tamper ? 'invalid' : params.get('state'));
    const result = await get(callback,cookieOf(start));
    assert.equal((await get(callback,cookieOf(start))).headers.get('location'),'/?login=failed');
    return result;
  }
  assert.equal((await login('guest')).headers.get('location'),'/?login=failed');
  assert.equal((await login(admin,true)).headers.get('location'),'/?login=failed');
  let cookie, csrf;
  const post = (path, body) => {
    const json = !(body instanceof FormData);
    return http(local+'/api/admin/'+path,{method:'POST',headers:{cookie,origin,'X-CSRF-Token':csrf,
      ...(json ? {'Content-Type':'application/json'} : {})},body:json ? JSON.stringify(body) : body});
  };
  async function enter(id) {
    const result = await login(id);
    assert.equal(result.headers.get('location'),'/');
    cookie = result.headers.getSetCookie().find(x=>x.startsWith('rainy_session=')).split(';')[0];
    const state = await (await get('/api/admin/state',cookie)).json();
    assert.equal(state.mailFrom,id+'@example.org');
    assert.equal(state.demoEnds,null);
    assert.ok(!state.token);
    csrf = state.csrf;
  }
  await enter(randomUUID());
  await enter(admin);
  let path;
  const pdf = '%PDF-1.7\nfixture\n%%EOF';
  for (let i=0;i<6;i++) {
    const form = new FormData();
    form.append('pdf',new Blob([pdf],{type:'application/pdf'}),'file.pdf');
    const r = await post('documents',form);
    assert.equal(r.status,201);
    path = 'documents/'+(await r.json()).id+'/email';
  }
  const to = 'reader@example.org';
  assert.equal((await post(path,{to:'invalid'})).status,400);
  assert.equal((await post(path,{to,delivery:'pdf'})).status,204);
  assert.equal(bearer,admin);
  assert.equal(Buffer.from(sent.attachments[0].contentBytes,'base64').toString(),pdf);
  assert.equal(sent.toRecipients[0].emailAddress.address,to);
  assert.equal((await post('logout',{})).status,204);
  assert.equal((await post(path,{to})).status,401);
  await enter(second);
  assert.equal((await post(path,{to,delivery:'qr'})).status,204);
  assert.equal(bearer,second);
  assert.equal(sent.attachments[0].contentType,'image/png');
  assert.match(sent.body.content,/\/d\//);
  status = 403;
  assert.equal((await post(path,{to})).status,502);
});
