import { microsoft, sendOutlook } from './outlook.ts';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import QRCode from 'qrcode';
import { createHash, createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mailer, mailFrom, organization, validMailbox } from './mail.ts';
import { openDatabase } from './db.ts';

const app = express();
const env = process.env;
const origin = new URL(env.PUBLIC_ORIGIN || 'http://localhost:8080');
const outlook = env.AUTH_MODE === 'outlook' ? microsoft(env, origin) : null;
if (env.AUTH_MODE && !outlook && env.AUTH_MODE !== 'demo') throw Error('Invalid AUTH_MODE');
const production = env.NODE_ENV === 'production';
if (origin.href !== origin.origin + '/' || !['https:', 'http:'].includes(origin.protocol)) throw new Error('Set PUBLIC_ORIGIN to an origin.');
if (production && origin.protocol !== 'https:') throw new Error('Production requires HTTPS.');
if (!/^[a-f\d]{64}$/i.test(env.QR_KEY || '')) throw new Error('Set QR_KEY to 32 random bytes in hex.');
if (!outlook && !/^[a-f\d]{32}:[a-f\d]{128}$/i.test(env.ADMIN_PASSWORD_HASH || '')) throw new Error('Set ADMIN_PASSWORD_HASH.');
const key = Buffer.from(env.QR_KEY!, 'hex');
const [salt, passwordHash] = (env.ADMIN_PASSWORD_HASH || '').split(':').map(value => Buffer.from(value, 'hex'));
const time = 24 * 60 * 60 * 1000;
const maxPDF = 10 * 1024 * 1024;
const publicPath = fileURLToPath(new URL('../public/', import.meta.url));
const brand = readFileSync(env.ORGANIZATION_LOGO_PNG || publicPath + 'brand.png');
if (brand.length > 1024 * 1024 || brand.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Use a PNG logo up to 1 MB.');
const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');
const transaction = await openDatabase();
const secure = origin.protocol === 'https:';
const sessions = new Map<string, { csrf: string; expires: number; token?: string; address?: string; owner?: string }>();

function seal(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, cipher.update(token), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

function unseal(value: string) {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString();
}

function rate(window: number, max: number) {
  const counts = new Map<string, { end: number; count: number }>();
  setInterval(() => {
    for (const [ip, entry] of counts) if (entry.end <= Date.now()) counts.delete(ip);
  }, window).unref();
  return (req, res, next) => {
    const ip = req.ip || '';
    let entry = counts.get(ip);
    if (!entry || entry.end <= Date.now()) {
      if (counts.size >= 10000 && !counts.has(ip)) return res.status(429).json({ error: 'Түр хүлээгээд дахин оролдоно уу.' });
      counts.set(ip, entry = { end: Date.now() + window, count: 0 });
    }
    if (++entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.end - Date.now()) / 1000)));
      return res.status(429).json({ error: 'Түр хүлээгээд дахин оролдоно уу.' });
    }
    next();
  };
}

function event(query, req, name: string, action: string, success: boolean, owner = req.res.locals.owner || 'legacy') {
  return query('INSERT INTO events (id, occurred, document_name, action, success, ip, agent, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', randomUUID(), Date.now(), name, action, Number(success), (req.ip || '').slice(0, 64), (req.get('User-Agent') || '').slice(0, 240), owner);
}

function linkStatus(link) {
  if (!link || link.revoked) return 'revoked';
  if (link.expires != null && Number(link.expires) <= Date.now()) return 'expired';
  if (link.max_downloads != null && link.downloads >= link.max_downloads) return 'limit';
  return 'active';
}

function readOptions(body) {
  const expires = body?.expires ? Date.parse(body.expires) : null;
  const max = body?.maxDownloads === undefined || body.maxDownloads === null || body.maxDownloads === '' ? null : Number(body.maxDownloads);
  if (expires !== null && (!Number.isSafeInteger(expires) || expires <= Date.now())) return null;
  if (max !== null && (!Number.isInteger(max) || max < 1 || max > 1000000)) return null;
  return { expires, max };
}

function nameOf(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(0, 180).toWellFormed() : '';
}

function newLink(query, id, options) {
  const token = randomToken();
  return query('INSERT INTO links (document_id, hash, sealed, expires, max_downloads) VALUES (?, ?, ?, ?, ?) ON CONFLICT (document_id) DO UPDATE SET hash=excluded.hash, sealed=excluded.sealed, expires=excluded.expires, max_downloads=excluded.max_downloads, downloads=0, revoked=0', id, hash(token), seal(token), options.expires, options.max);
}

function sessionId(req) {
  return req.get('Cookie')?.match(/(?:^|;\s*)rainy_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
}

setInterval(() => {
  for (const [id, session] of sessions) if (session.expires <= Date.now()) sessions.delete(id);
}, 60000).unref();

app.disable('x-powered-by');
if (env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: { directives: { frameSrc: ["'self'"], frameAncestors: ["'self'"], upgradeInsecureRequests: secure ? [] : null } },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: secure ? undefined : false,
  xFrameOptions: { action: 'sameorigin' }
}));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (secure && !req.secure) return res.status(400).send('HTTPS шаардлагатай.');
  next();
});
app.use(rate(60000, 240));
app.use(express.json({ limit: '8kb' }));
app.use('/api/admin', (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) && req.get('Origin') !== origin.origin) {
    return res.status(403).json({ error: 'Хүсэлтийн эх сурвалж буруу байна.' });
  }
  next();
});

const cookie = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
if (outlook) {
  app.get('/auth/outlook', rate(60000, 20), outlook.start);
  app.get('/auth/callback', async (req, res) => {
    try {
      const account = await outlook.finish(req, res);
      await transaction(q => event(q, req, account.address, 'login', true, account.owner));
      sessions.delete(hash(sessionId(req) || ''));
      const id = randomToken();
      sessions.set(hash(id), { ...account, csrf: randomToken() });
      res.cookie('rainy_session', id, { ...cookie, sameSite: 'lax', maxAge: account.expires - Date.now() });
      return res.redirect(303, '/');
    } catch {
      await transaction(q => event(q, req, 'Outlook', 'login', false));
      return res.redirect(303, '/?login=failed');
    }
  });
}
if (!outlook) app.post('/api/admin/login', rate(15 * 60000, 10), async (req, res) => {
  const password = req.body?.password;
  const user = req.body?.username;
  if (typeof password !== 'string' || password.length > 128) return res.status(400).json({ error: 'Нэвтрэх мэдээллээ шалгана уу.' });
  const candidate = await promisify(scrypt)(password, salt, 64) as Buffer;
  const success = timingSafeEqual(candidate, passwordHash) && user === (env.ADMIN_USERNAME || 'admin');
  await transaction(query => event(query, req, '—', 'login', success));
  if (!success) return res.status(401).json({ error: 'Нэвтрэх мэдээлэл буруу байна.' });
  sessions.delete(hash(sessionId(req) || ''));
  const id = randomToken();
  const csrf = randomToken();
  sessions.set(hash(id), { csrf, expires: Date.now() + 8 * 3600000 });
  res.cookie('rainy_session', id, { ...cookie, maxAge: 8 * 3600000 }).json({ csrf });
});

app.use('/api/admin', (req, res, next) => {
  const id = hash(sessionId(req) || '');
  const session = sessions.get(id);
  if (!session || session.expires <= Date.now()) return res.status(401).json({ error: 'Админ эрхээр нэвтэрнэ үү.' });
  if (!['GET', 'HEAD'].includes(req.method) && req.get('X-CSRF-Token') !== session.csrf) return res.status(403).json({ error: 'Хүсэлтийн хамгаалалтын код буруу байна.' });
  if (outlook && !session.owner) return res.sendStatus(401);
  res.locals.owner = session.owner || 'legacy';
  res.locals.session = session;
  res.locals.sessionId = id;
  next();
});
app.use('/api/admin/documents/:id', async (req, res, next) => {
  const [owned] = await transaction(q => q('SELECT id FROM documents WHERE id=? AND owner_id=?', req.params.id, res.locals.owner));
  if (!owned) return res.status(404).json({ error: 'Баримт олдсонгүй.' });
  next();
});
app.post('/api/admin/logout', (_req, res) => {
  sessions.delete(res.locals.sessionId);
  res.clearCookie('rainy_session', cookie).sendStatus(204);
});
app.get('/api/admin/state', async (_req, res) => {
  const owner = res.locals.owner;
  const state = await transaction(async query => {
    const [demo] = await query('SELECT started FROM demo WHERE id=1');
    const documents = await query('SELECT d.id, d.name, d.size, d.checksum, d.created, l.expires, l.max_downloads, l.downloads, l.revoked, a.opens AS access_count, a.downloads AS download_count FROM documents d JOIN links l ON l.document_id=d.id LEFT JOIN document_activity a ON a.document_id=d.id WHERE d.owner_id=? ORDER BY d.created DESC', owner);
    const logs = await query('SELECT id, occurred, document_name, action, success, ip, agent FROM events WHERE owner_id=? ORDER BY occurred DESC, id DESC LIMIT 100', owner);
    if (outlook) for (const log of logs) { log.ip = '—'; log.agent = '—'; }
    const totals = await query("SELECT action, COUNT(*) AS count FROM events WHERE owner_id=? AND success=1 AND action IN ('open','download') GROUP BY action", owner);
    const today = Math.floor(Date.now() / time);
    const activity = await query(
      "SELECT occurred / 86400000 AS day, action, COUNT(*) AS count FROM events WHERE owner_id=? AND occurred>=? AND success=1 AND action IN ('open','download') GROUP BY occurred / 86400000, action",
      owner, (today - 29) * time
    );
    return { activity: activity.map(row => ({ day: Number(row.day), action: row.action, count: Number(row.count) })), outlook: !!outlook, mailFrom: outlook ? res.locals.session.address : mailer ? mailFrom : null, csrf: res.locals.session.csrf, demoEnds: outlook ? null : Number(demo.started) + 30 * time, documents: documents.map(doc => ({ ...doc, status: linkStatus(doc) })), logs, totals: Object.fromEntries(totals.map(row => [row.action, Number(row.count)])) };
  });
  res.json(state);
});

const upload = multer({ defParamCharset: "utf8", storage: multer.memoryStorage(), limits: { fileSize: maxPDF, files: 1, fields: 2, parts: 4, fieldSize: 256 } });
app.post('/api/admin/documents', rate(60000, 12), upload.single('pdf'), async (req, res) => {
  const file = req.file;
  const options = readOptions(req.body);
  if (!options) return res.status(400).json({ error: 'Хугацаа эсвэл таталтын хязгаар буруу байна.' });
  const name = nameOf(file?.originalname);
  if (!name || !/\.pdf$/i.test(name) || file.mimetype !== 'application/pdf' ||
      !/^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(file.buffer.subarray(0, 12).toString('latin1')) ||
      !/%%EOF\s*$/.test(file.buffer.subarray(-1024).toString('latin1'))) {
    return res.status(400).json({ error: 'Хүчинтэй PDF файл сонгоно уу.' });
  }
  const result = await transaction(async query => {
    const [demo] = await query('SELECT started FROM demo WHERE id=1');
    if (!outlook && Date.now() >= Number(demo.started) + 30 * time) return { status: 403, error: 'Demo хугацаа дууссан.' };
    const [count] = await query('SELECT COUNT(*) AS total FROM documents WHERE owner_id=?', res.locals.owner);
    if (!outlook && Number(count.total) >= 5) return { status: 409, error: 'Demo-д тав хүртэл PDF хадгална.' };
    const id = randomUUID();
    await query('INSERT INTO documents (id,name,size,checksum,pdf,created,owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)', id, name, file.size, hash(file.buffer), file.buffer, Date.now(), res.locals.owner);
    await query('INSERT INTO document_activity (document_id) VALUES (?)', id);
    await newLink(query, id, options);
    await event(query, req, name, 'upload', true);
    return { status: 201, id };
  });
  res.status(result.status).json(result);
});

app.patch('/api/admin/documents/:id', async (req, res) => {
  const name = nameOf(req.body?.name);
  if (!name) return res.status(400).json({ error: 'Баримтын нэр оруулна уу.' });
  const found = await transaction(async query => {
    const [doc] = await query('SELECT id FROM documents WHERE id=?', req.params.id);
    if (!doc) return false;
    await query('UPDATE documents SET name=? WHERE id=?', name, doc.id);
    await event(query, req, name, 'rename', true);
    return true;
  });
  res.sendStatus(found ? 204 : 404);
});

app.delete('/api/admin/documents/:id', async (req, res) => {
  const found = await transaction(async query => {
    const [doc] = await query('SELECT name FROM documents WHERE id=?', req.params.id);
    if (!doc) return false;
    await query('DELETE FROM documents WHERE id=?', req.params.id);
    await event(query, req, doc.name, 'delete', true);
    return true;
  });
  res.sendStatus(found ? 204 : 404);
});

const qrOptions = { width: 560, margin: 4, errorCorrectionLevel: 'M' as const, color: { dark: '#111f36', light: '#ffffff' } };
const linkURL = link => new URL('/d/' + unseal(link.sealed), origin).href;

app.get('/api/admin/documents/:id/link', async (req, res) => {
  const [link] = await transaction(query => query('SELECT * FROM links WHERE document_id=?', req.params.id));
  if (!link || linkStatus(link) !== 'active') return res.status(404).json({ error: 'Идэвхтэй QR олдсонгүй.' });
  const url = linkURL(link);
  res.json({ url, png: await QRCode.toDataURL(url, qrOptions) });
});

app.post('/api/admin/documents/:id/email', rate(60000, 5), async (req, res) => {
  if (!outlook && !mailer) return res.status(503).json({ error: 'Байгууллагын имэйл илгээгч тохируулагдаагүй байна.' });
  const { to, message } = req.body || {};
  if (!validMailbox(to) || (message !== undefined && (typeof message !== 'string' || message.length > 1000))) {
    return res.status(400).json({ error: 'Нэг имэйл хаяг, 1000 хүртэл тэмдэгттэй зурвас оруулна уу.' });
  }
  const attach = outlook && req.body?.delivery === 'pdf';
  const [doc] = await transaction(query => query(
    'SELECT d.name, d.checksum, ' + (attach ? 'd.pdf, ' : '') + 'l.* FROM documents d JOIN links l ON l.document_id=d.id WHERE d.id=?', req.params.id
  ));
  if (linkStatus(doc) !== 'active') return res.status(409).json({ error: 'Идэвхтэй QR шаардлагатай.' });
  if (attach && doc.pdf.length > 2800000) return res.status(413).json({ error: '2.8 МБ-аас том PDF-г QR холбоосоор илгээнэ үү.' });
  if (attach && hash(Buffer.from(doc.pdf)) !== doc.checksum) return res.status(409).json({ error: 'Файлын бүрэн бүтэн байдал алдагдсан.' });
  const url = linkURL(doc);
  const text = attach ? [message?.trim(), organization + ' · ' + doc.name].filter(Boolean).join('\n\n') : [message?.trim(), organization + ' · ' + doc.name, url, 'Энэ QR холбоосыг авсан хүн бүр баримтыг үзэх боломжтой.'].filter(Boolean).join('\n\n');
  let accepted = false;
  try {
    if (outlook) {
      const status = await sendOutlook(res.locals.session.token, to, 'PDF баримт · ' + doc.name, text,
        attach ? doc.name : 'rainy-qr.png', attach ? 'application/pdf' : 'image/png',
        attach ? doc.pdf : await QRCode.toBuffer(url, qrOptions));
      accepted = status === 202;
      if (status === 401) sessions.delete(res.locals.sessionId);
    } else {
    const result = await mailer.sendMail({
      from: { name: organization, address: mailFrom },
      to: { name: '', address: to },
      subject: 'PDF баримт · ' + doc.name,
      text,
      attachments: [{ filename: 'rainy-qr.png', content: await QRCode.toBuffer(url, qrOptions), contentType: 'image/png' }]
    });
    accepted = result.accepted.length === 1;
    }
  } catch (error) {
    console.error('Mail send failed', error.code || error.name);
  }
  try {
    await transaction(query => event(query, req, outlook ? res.locals.session.address + ' · ' + doc.name : doc.name, 'email', accepted));
  } catch (error) {
    console.error('Mail audit failed', error.code || error.name);
  }
  if (!accepted) return res.status(502).json({ error: outlook ? 'Outlook илгээлтийг баталгаажуулсангүй. Илгээсэн хавтсаа шалгаад дахин нэвтэрнэ үү.' : 'SMTP сервер имэйлийг хүлээн авсан эсэхийг баталгаажуулж чадсангүй.' });
  res.sendStatus(204);
});

app.post('/api/admin/documents/:id/link', async (req, res) => {
  const action = req.body?.action;
  const options = readOptions(req.body);
  if (!['revoke', 'rotate', 'settings'].includes(action) || (action !== 'revoke' && !options)) {
    return res.status(400).json({ error: 'QR тохиргоог шалгана уу.' });
  }
  const status = await transaction(async query => {
    const [doc] = await query('SELECT name FROM documents WHERE id=?', req.params.id);
    if (!doc) return 404;
    const [demo] = await query('SELECT started FROM demo WHERE id=1');
    if (!outlook && action !== 'revoke' && Date.now() >= Number(demo.started) + 30 * time) return 403;
    if (action === 'revoke') await query('UPDATE links SET revoked=1 WHERE document_id=?', req.params.id);
    if (action === 'rotate') await newLink(query, req.params.id, options);
    if (action === 'settings') await query('UPDATE links SET expires=?, max_downloads=? WHERE document_id=?', options!.expires, options!.max, req.params.id);
    await event(query, req, doc.name, action, true);
    return 204;
  });
  if (status === 403) return res.status(403).json({ error: 'Demo хугацаа дууссан.' });
  res.sendStatus(status);
});

function sendPDF(res, doc, action) {
  const name = /\.pdf$/i.test(doc.name) ? doc.name : doc.name + '.pdf';
  const encoded = encodeURIComponent(name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16));
  const bytes = Buffer.from(doc.pdf);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': (action === 'download' ? 'attachment' : 'inline') + "; filename=\"document.pdf\"; filename*=UTF-8''" + encoded,
    'Content-Length': String(bytes.length),
    'Accept-Ranges': 'none'
  });
  res.end(bytes);
}

app.get('/api/admin/documents/:id/preview', async (req, res) => {
  const [doc] = await transaction(query => query('SELECT name, pdf, checksum FROM documents WHERE id=?', req.params.id));
  if (!doc) return res.sendStatus(404);
  if (hash(Buffer.from(doc.pdf)) !== doc.checksum) return res.sendStatus(409);
  sendPDF(res, doc, 'preview');
});

app.head('/api/public/:token/:action', (_req, res) => res.sendStatus(405));
app.get('/api/public/:token/:action', rate(60000, 120), async (req, res) => {
  const { token, action } = req.params;
  if (!['open', 'preview', 'download'].includes(action)) return res.sendStatus(404);
  const result = await transaction(async query => {
    const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
    const [doc] = valid ? await query('SELECT d.id, d.owner_id, d.name, d.size, d.created, d.checksum, l.expires, l.max_downloads, l.downloads, l.revoked FROM links l JOIN documents d ON l.document_id=d.id WHERE l.hash=?', hash(token)) : [];
    res.locals.owner = doc?.owner_id || 'legacy';
    const status = linkStatus(doc);
    if (status !== 'active') {
      await event(query, req, doc?.name || '—', action, false);
      return { status, code: doc ? 410 : 404 };
    }
    if (action === 'open') {
      await query('INSERT INTO document_activity (document_id, opens) VALUES (?, 1) ON CONFLICT (document_id) DO UPDATE SET opens=document_activity.opens+1', doc.id);
      await event(query, req, doc.name, action, true);
      return { code: 200, name: doc.name, size: doc.size, created: Number(doc.created), expires: doc.expires };
    }
    const [{ pdf }] = await query('SELECT pdf FROM documents WHERE id=?', doc.id);
    if (hash(Buffer.from(pdf)) !== doc.checksum) {
      await event(query, req, doc.name, action, false);
      return { code: 409, status: 'integrity' };
    }
    if (action === 'download') {
      await query('UPDATE links SET downloads=downloads+1 WHERE document_id=?', doc.id);
      await query('INSERT INTO document_activity (document_id, downloads) VALUES (?, 1) ON CONFLICT (document_id) DO UPDATE SET downloads=document_activity.downloads+1', doc.id);
    }
    await event(query, req, doc.name, action, true);
    return { code: 200, name: doc.name, pdf };
  });
  if (result.pdf) return sendPDF(res, result, action);
  res.status(result.code).json(result);
});

app.get('/logo', (_req, res) => res.type('png').send(brand));
app.get('/api/brand', (_req, res) => res.json({ organization: organization, outlook: !!outlook }));
app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.get('/d/:token', (_req, res) => res.sendFile(publicPath + 'viewer.html'));
const assetPath = fileURLToPath(new URL('../node_modules/', import.meta.url));
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  app.get('/pdf-renderer/' + file, (_req, res) => res.sendFile(assetPath + 'pdfjs-dist/legacy/build/' + file));
}
app.use('/pdf-renderer/fonts', express.static(assetPath + 'pdfjs-dist/standard_fonts'));
app.use('/pdf-renderer/cmaps', express.static(assetPath + 'pdfjs-dist/cmaps'));
app.use('/inter', express.static(assetPath + '@fontsource/inter/files'));
app.use(express.static(publicPath, { etag: false }));
app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Нэг PDF файл сонгоно уу. Дээд хэмжээ 10 MB.' });
  if (error.status === 400 || error.status === 413) return res.status(error.status).json({ error: 'Хүсэлтийн өгөгдлийг шалгана уу.' });
  console.error('Request failed', error.code || error.name);
  res.status(500).json({ error: 'Серверт алдаа гарлаа.' });
});
export const server = app.listen(Number(env.PORT || 8080), env.HOST || '127.0.0.1');
