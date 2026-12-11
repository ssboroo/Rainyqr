import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SMTPServer } from 'smtp-server';
import { password, pdf, startServer } from './support.js';

test('company SMTP sends PDF share link and QR attachment over trusted STARTTLS', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rainy-smtp-'));
  const cert = join(directory, 'cert.pem');
  const key = join(directory, 'key.pem');
  let receiver;
  let app;
  let delivery;
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
      '-keyout', key, '-out', cert], { stdio: 'ignore' });
    receiver = new SMTPServer({
      key: await readFile(key), cert: await readFile(cert), authOptional: true,
      onData(stream, session, callback) {
        const chunks = [];
        stream.on('data', chunk => chunks.push(chunk));
        stream.on('end', () => {
          delivery = { secure: session.secure, to: session.envelope.rcptTo[0].address, raw: Buffer.concat(chunks).toString() };
          callback();
        });
      }
    });
    await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
    app = await startServer({
      SMTP_HOST: 'localhost', SMTP_PORT: String(receiver.server.address().port),
      SMTP_FROM: 'documents@example.test', SMTP_USER: '', SMTP_PASSWORD: '',
      NODE_EXTRA_CA_CERTS: cert
    });
    const base = app.url + '/api/admin';
    const headers = { Origin: app.url, 'Content-Type': 'application/json' };
    const send = (path, data, extra = {}) => fetch(base + path, {
      method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(data)
    });
    const login = await send('/login', { username: 'admin', password });
    assert.equal(login.status, 200);
    const session = { Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': (await login.json()).csrf };
    const data = new FormData();
    data.set('pdf', new Blob([pdf()], { type: 'application/pdf' }), 'share.pdf');
    const uploaded = await fetch(base + '/documents', { method: 'POST', headers: { Origin: app.url, ...session }, body: data });
    assert.equal(uploaded.status, 201);
    const path = '/documents/' + (await uploaded.json()).id;
    assert.equal((await send(path + '/email', { to: 'visitor@example.test' })).status, 401);
    assert.equal((await send(path + '/email', { to: 'visitor@example.test,other@example.test' }, session)).status, 400);
    assert.equal((await send(path + '/email', { to: 'visitor@example.test', message: 'Your document' }, session)).status, 204);
    assert.equal(delivery.secure, true);
    assert.equal(delivery.to, 'visitor@example.test');
    assert.match(delivery.raw, /documents@example\.test/);
    assert.match(delivery.raw.replace(/=\r\n/g, ''), /\/d\/[\w-]{43}/);
    assert.match(delivery.raw, /rainy-qr\.png/);
    const dashboard = await (await fetch(base + '/state', { headers: session })).json();
    assert.ok(dashboard.logs.some(entry => entry.action === 'email' && entry.success));
    await send(path + '/link', { action: 'revoke' }, session);
    assert.equal((await send(path + '/email', { to: 'visitor@example.test' }, session)).status, 409);
  } finally {
    if (app) await app.close();
    if (receiver?.server.listening) await new Promise(resolve => receiver.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
