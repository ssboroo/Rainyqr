import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';
import pg from 'pg';

export const password = 'Demo test password 2026!';
export function pdf() {
  const stream = 'BT /F1 26 Tf 72 720 Td (RAINY QR Secure demo) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let content = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(content.length).padStart(10, '0') + ' 00000 n \n');
    content += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  return Buffer.from(content + 'xref\n0 6\n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + content.length + '\n%%EOF\n');
}

export async function startServer(overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'rainyqr-'));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const url = 'http://127.0.0.1:' + port;
  const db = join(directory, 'test.sqlite');
  const databaseUrl = process.env.RAINY_TEST_DATABASE_URL;
  const admin = databaseUrl ? new pg.Pool({ connectionString: databaseUrl }) : null;
  const schema = 'rainy_test_' + randomBytes(12).toString('hex');
  const isolatedUrl = databaseUrl ? new URL(databaseUrl) : null;
  if (isolatedUrl && admin) {
    await admin.query('CREATE SCHEMA ' + schema);
    isolatedUrl.searchParams.set('options', '-c search_path=' + schema);
  }
  const salt = randomBytes(16);
  const child = spawn(process.execPath, ['src/server.ts'], {
    env: {
      ...process.env, HOST: '127.0.0.1', TRUST_PROXY: '', NODE_ENV: 'test', PORT: String(port),
      PUBLIC_ORIGIN: url, SQLITE_PATH: db, DATABASE_URL: isolatedUrl?.href || '', ORGANIZATION_LOGO_PNG: '',
      ADMIN_USERNAME: 'admin', QR_KEY: randomBytes(32).toString('hex'),
      ADMIN_PASSWORD_HASH: salt.toString('hex') + ':' + scryptSync(password, salt, 64).toString('hex'),
      ...overrides
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk; });
  async function close() {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await new Promise(resolve => child.once('exit', resolve));
    }
    if (admin) {
      try {
        await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
      } finally {
        await admin.end();
      }
    }
    await rm(directory, { recursive: true, force: true });
  }
  for (let tries = 0; tries < 100 && child.exitCode === null; tries++) {
    if (await fetch(url + '/healthz').then(res => res.ok).catch(() => false)) return { url, db, close, databaseUrl: isolatedUrl?.href };
    await delay(50);
  }
  await close();
  throw new Error('Server startup failed: ' + errors);
}
