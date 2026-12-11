import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import pg from 'pg';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { password, pdf, startServer } from './support.js';

test('real PDF and QR lifecycle, admin protection, limits and audit history', async t => {
  const server = await startServer();
  t.after(server.close);
  let session = {};
  const call = (path, init) => fetch(server.url + path, init);
  const admin = (path, method = 'GET', body, extra = {}) => call('/api/admin' + path, {
    method,
    headers: {
      Origin: server.url, ...session,
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...extra
    },
    body: body && !(body instanceof FormData) ? JSON.stringify(body) : body
  });
  const upload = (value = pdf(), type = 'application/pdf', fields = {}) => {
    const data = new FormData();
    data.set('pdf', new Blob([value], { type }), 'sample.pdf');
    for (const [key, val] of Object.entries(fields)) data.set(key, val);
    return admin('/documents', 'POST', data);
  };
  const sqlite = server.databaseUrl ? null : new DatabaseSync(server.db);
  const postgres = server.databaseUrl ? new pg.Pool({ connectionString: server.databaseUrl }) : null;
  t.after(() => postgres ? postgres.end() : sqlite.close());
  async function sql(statement, ...args) {
    if (postgres) {
      let index = 0;
      return (await postgres.query(statement.replace(/\?/g, () => '$' + ++index), args)).rows[0];
    }
    const query = sqlite.prepare(statement);
    return statement.startsWith('SELECT') ? query.get(...args) : query.run(...args);
  }
  assert.equal((await admin('/state')).status, 401);
  assert.equal((await admin('/documents/unknown/preview')).status, 401);
  assert.equal((await call('/data/rainy.sqlite')).status, 404);
  assert.equal((await call('/api/public/' + 'a'.repeat(43) + '/download')).status, 404);
  assert.equal((await call('/api/public/invalid/open')).status, 404);
  assert.equal((await admin('/login', 'POST', { username: 'admin', password }, { Origin: 'https://elsewhere.invalid' })).status, 403);
  assert.equal((await admin('/login', 'POST', { username: 'admin', password: 'incorrect' })).status, 401);
  const login = await admin('/login', 'POST', { username: 'admin', password });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly.*SameSite=Strict/);
  session = { Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': (await login.json()).csrf };
  assert.equal((await admin('/documents/unknown', 'DELETE', undefined, { 'X-CSRF-Token': 'invalid' })).status, 403);
  assert.equal((await upload(Buffer.from('<script>bad</script>'))).status, 400);
  assert.equal((await upload(pdf(), 'text/html')).status, 400);
  assert.equal((await upload(Buffer.alloc(10 * 1024 * 1024 + 1))).status, 413);

  const uploaded = await upload(pdf(), 'application/pdf', { maxDownloads: '1' });
  assert.equal(uploaded.status, 201);
  const { id } = await uploaded.json();
  const path = '/documents/' + id;
  const link = async () => (await admin(path + '/link')).json();
  const route = url => '/api/public/' + new URL(url).pathname.split('/').pop();
  const { url, png } = await link();
  const token = url.split('/').pop();
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  const stored = await sql('SELECT hash, sealed FROM links');
  assert.equal(stored.hash, createHash('sha256').update(token).digest('hex'));
  assert.ok(!stored.sealed.includes(token));
  const decoded = PNG.sync.read(Buffer.from(png.split(',')[1], 'base64'));
  assert.equal(jsQR(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height).data, url);
  const record = (await (await admin('/state')).json()).documents[0];
  assert.equal(record.checksum, createHash('sha256').update(pdf()).digest('hex'));
  assert.equal((await call(new URL(url).pathname)).status, 200);
  const metadata = await call(route(url) + '/open');
  assert.equal(metadata.headers.get('referrer-policy'), 'no-referrer');
  assert.match(metadata.headers.get('cache-control'), /no-store/);
  assert.equal((await metadata.json()).name, 'sample.pdf');
  const preview = await call(route(url) + '/preview');
  assert.equal(preview.headers.get('content-type'), 'application/pdf');
  assert.match(preview.headers.get('content-disposition'), /^inline/);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdf());
  assert.equal((await call(route(url) + '/download', { method: 'HEAD' })).status, 405);
  const downloads = await Promise.all(Array.from({ length: 4 }, () => call(route(url) + '/download')));
  assert.deepEqual(downloads.map(res => res.status).sort(), [200, 410, 410, 410]);
  const downloaded = downloads.find(res => res.ok);
  assert.match(downloaded.headers.get('content-disposition'), /^attachment/);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf());

  const update = (action, fields) => admin(path + '/link', 'POST', { action, ...fields });
  assert.equal((await update('settings', { maxDownloads: 4 })).status, 204);
  assert.equal((await link()).url, url);
  assert.equal((await update('rotate', { expires: new Date(Date.now() + 60000).toISOString() })).status, 204);
  const rotated = (await link()).url;
  assert.notEqual(rotated, url);
  assert.equal((await call(route(url) + '/preview')).status, 404);
  await sql('UPDATE links SET expires=?', Date.now() - 1);
  assert.equal((await (await call(route(rotated) + '/open')).json()).status, 'expired');
  assert.equal((await update('rotate')).status, 204);
  const fresh = (await link()).url;
  await sql('UPDATE documents SET pdf=?', Buffer.from('tampered'));
  assert.equal((await call(route(fresh) + '/download')).status, 409);
  assert.equal((await admin(path + '/preview')).status, 409);
  await sql('UPDATE documents SET pdf=?', pdf());
  assert.equal((await update('revoke')).status, 204);
  assert.equal((await (await call(route(fresh) + '/download')).json()).status, 'revoked');
  assert.equal((await admin(path, 'PATCH', { name: '<img onerror=alert(1)>' })).status, 204);
  assert.equal((await admin(path + '/preview')).status, 200);
  for (let i = 0; i < 4; i++) assert.equal((await upload()).status, 201);
  assert.equal((await upload()).status, 409);
  const state = await (await admin('/state')).json();
  assert.equal(state.documents.length, 5);
  assert.equal(state.totals.download, 1);
  assert.deepEqual(Object.fromEntries(state.activity.map(row => [row.action, row.count])), { open: 1, download: 1 });
  const counters = state.documents.find(doc => doc.id === id);
  assert.equal(counters.access_count, 1);
  assert.equal(counters.download_count, 1);
  assert.ok(state.logs.some(entry => entry.action === 'download' && entry.success === 0 && entry.ip));
  await sql('UPDATE demo SET started=?', Date.now() - 31 * 86400000);
  assert.equal((await upload()).status, 403);
  assert.equal((await update('rotate')).status, 403);
  assert.equal((await (await admin('/state')).json()).documents.length, 5);
  assert.equal((await admin(path, 'DELETE')).status, 204);
  assert.equal((await admin(path + '/preview')).status, 404);
  assert.equal((await admin('/logout', 'POST', {})).status, 204);
  assert.equal((await admin('/state')).status, 401);
  for (let index = 0; index < 8; index++) {
    assert.equal((await admin('/login', 'POST', { username: 'admin', password: 'wrong' })).status, 401);
  }
  assert.equal((await admin('/login', 'POST', { username: 'admin', password })).status, 429);
});
