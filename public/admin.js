import { byId, date, size, request } from './common.js';

const upload = byId('upload-dialog');
const manage = byId('manage-dialog');
const feedback = byId('feedback');
const labels = {
  open: 'QR нээсэн', preview: 'PDF үзсэн', download: 'PDF татсан', login: 'Админ нэвтрэлт',
  email: 'Имэйл илгээсэн', upload: 'PDF оруулсан', rename: 'Нэр сольсон', delete: 'PDF устгасан',
  revoke: 'QR хүчингүй болгосон', rotate: 'QR сольсон', settings: 'QR тохиргоо',
  active: 'Идэвхтэй', revoked: 'Хүчингүй', expired: 'Хугацаа дууссан', limit: 'Таталтын хязгаарт хүрсэн'
};
let state;
let selected;
let toastTimeout;

function inform(message, dialog) {
  if (dialog?.open) {
    dialog.querySelector('.message').textContent = message;
    return;
  }
  feedback.textContent = message;
  feedback.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { feedback.hidden = true; }, 4500);
}

function api(path, method = 'GET', body) {
  const headers = {};
  if (state?.csrf) headers['X-CSRF-Token'] = state.csrf;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  return request('/api/admin' + path, { method, headers, body });
}

function addCell(row, text) {
  const cell = row.insertCell();
  cell.textContent = text;
  return cell;
}

async function refresh() {
  state = await api('/state');
  byId('login').hidden = true;
  byId('dashboard').hidden = false;
  const expired = state.demoEnds <= Date.now();
  byId('demo-info').textContent = (expired ? 'Demo хугацаа дууссан. Шинэ QR үүсгэх боломжгүй. ' :
    'Demo хүчинтэй хугацаа ' + date(state.demoEnds) + '. ') + 'Демо орчинд нууц баримт ашиглахгүй байхыг анхаарна уу.';
  byId('add').disabled = expired || state.documents.length >= 5;
  byId('pdf-total').textContent = state.documents.length;
  byId('qr-total').textContent = state.documents.filter(doc => doc.status === 'active').length;
  byId('open-total').textContent = state.totals.open || 0;
  byId('download-total').textContent = state.totals.download || 0;
  byId('capacity').textContent = state.documents.length + ' / 5 PDF';
  const rows = byId('document-rows');
  rows.replaceChildren();
  byId('empty-documents').hidden = state.documents.length > 0;
  for (const doc of state.documents) {
    const row = rows.insertRow();
    const name = addCell(row, doc.name);
    name.className = 'document-name';
    addCell(row, size(doc.size));
    addCell(row, date(doc.created));
    const status = document.createElement('span');
    status.className = 'pill ' + (doc.status === 'active' ? 'positive' : '');
    status.textContent = labels[doc.status];
    row.insertCell().append(status);
    const button = document.createElement('button');
    button.textContent = 'Удирдах';
    button.addEventListener('click', () => run(() => showDocument(doc.id), manage));
    row.insertCell().append(button);
  }
  const events = byId('event-rows');
  events.replaceChildren();
  byId('empty-events').hidden = state.logs.length > 0;
  for (const entry of state.logs) {
    const row = events.insertRow();
    const values = [date(entry.occurred), entry.document_name, labels[entry.action], entry.success ? 'Амжилттай' : 'Амжилтгүй', entry.ip, entry.agent];
    for (const value of values) addCell(row, value || '—');
  }
}

function options(form) {
  const values = new FormData(form);
  const expires = values.get('expires');
  return { expires: expires ? new Date(expires).toISOString() : null, maxDownloads: values.get('maxDownloads') };
}

async function showDocument(id) {
  const doc = state.documents.find(item => item.id === id);
  selected = id;
  manage.querySelector('.message').textContent = '';
  byId('managed-info').textContent = [size(doc.size), labels[doc.status], doc.downloads + ' таталт'].join(' · ');
  byId('checksum').textContent = doc.checksum;
  byId('admin-preview').href = '/api/admin/documents/' + id + '/preview';
  byId('rename-form').elements.name.value = doc.name;
  const form = byId('settings-form');
  const expiry = doc.expires ? new Date(Number(doc.expires)) : null;
  form.elements.expires.value = expiry ? new Date(expiry.getTime() - expiry.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  form.elements.maxDownloads.value = doc.max_downloads ?? '';
  for (const button of form.querySelectorAll('button')) button.disabled = state.demoEnds <= Date.now();
  byId('revoke').disabled = doc.status === 'revoked';
  byId('qr-title').textContent = doc.name;
  byId('email-form').reset();
  byId('email-form').hidden = !state.mailFrom;
  byId('mail-from').textContent = state.mailFrom ? 'Илгээгч · ' + state.mailFrom : 'Байгууллагын SMTP тохиргоо шаардлагатай.';
  const area = byId('qr-area');
  area.hidden = true;
  if (!manage.open) manage.showModal();
  if (doc.status === 'active') {
    const link = await api('/documents/' + id + '/link');
    if (selected !== id || !manage.open) return;
    byId('qr-image').src = link.png;
    byId('qr-open').href = link.url;
    byId('qr-download').href = link.png;
    const message = 'PDF баримт · ' + doc.name;
    byId('share-viber').href = 'viber://forward?text=' + encodeURIComponent(message + '\n' + link.url);
    byId('share-telegram').href = 'https://t.me/share/url?' + new URLSearchParams({ url: link.url, text: message });
    area.hidden = false;
  }
}

async function run(action, dialog) {
  try {
    await action();
  } catch (error) {
    if (error.status === 401 && state) {
      state = null;
      if (upload.open) upload.close();
      if (manage.open) manage.close();
      byId('dashboard').hidden = true;
      byId('login').hidden = false;
    }
    inform(error.message, dialog);
  }
}

async function updateLink(action, values = {}) {
  const id = selected;
  await api('/documents/' + id + '/link', 'POST', { action, ...values });
  await refresh();
  await showDocument(id);
  inform('QR төлөв шинэчлэгдлээ.', manage);
}

function submit(id, action, dialog) {
  byId(id).addEventListener('submit', event => {
    event.preventDefault();
    const button = event.submitter;
    if (button) button.disabled = true;
    run(() => action(event.currentTarget, button), dialog).finally(() => {
      if (button && button.closest('form')?.id !== 'settings-form') button.disabled = false;
      if (button && button.closest('form')?.id === 'settings-form') button.disabled = state?.demoEnds <= Date.now();
    });
  });
}

submit('login-form', async form => {
  await api('/login', 'POST', Object.fromEntries(new FormData(form)));
  form.reset();
  await refresh();
});
submit('upload-form', async form => {
  const data = new FormData(form);
  const values = options(form);
  data.set('expires', values.expires || '');
  const result = await api('/documents', 'POST', data);
  upload.close();
  form.reset();
  await refresh();
  await showDocument(result.id);
}, upload);
submit('rename-form', async form => {
  await api('/documents/' + selected, 'PATCH', { name: form.elements.name.value });
  await refresh();
  await showDocument(selected);
  inform('Нэр хадгалагдлаа.', manage);
}, manage);
submit('settings-form', async (form, button) => {
  if (button.value === 'rotate' && !confirm('Өмнөх QR холбоосыг хүчингүй болгож шинээр үүсгэх үү?')) return;
  await updateLink(button.value, options(form));
}, manage);
byId('revoke').onclick = () => {
  if (confirm('Энэ QR холбоосыг хүчингүй болгох уу?')) run(() => updateLink('revoke'), manage);
};
byId('delete').onclick = () => {
  if (confirm('PDF болон QR холбоосыг устгах уу?')) run(async () => {
    await api('/documents/' + selected, 'DELETE');
    manage.close();
    await refresh();
  }, manage);
};
submit('email-form', async form => {
  const id = selected;
  await api('/documents/' + id + '/email', 'POST', Object.fromEntries(new FormData(form)));
  if (id === selected) {
    form.reset();
    inform('Имэйлийг SMTP сервер хүлээн авлаа.', manage);
  }
}, manage);
byId('qr-card-download').onclick = () => run(async () => {
  const qr = byId('qr-image');
  const logo = byId('qr-company').previousElementSibling;
  await qr.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 840 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 720, 840);
  ctx.fillStyle = '#111f36';
  ctx.fillRect(0, 0, 720, 110);
  if (logo.complete && logo.naturalWidth) {
    const scale = 60 / Math.max(logo.naturalWidth, logo.naturalHeight);
    ctx.drawImage(logo, 32, 25, logo.naturalWidth * scale, logo.naturalHeight * scale);
  }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px system-ui';
  ctx.fillText(byId('qr-company').textContent, 112, 67, 570);
  ctx.fillStyle = '#111f36';
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px system-ui';
  ctx.fillText(byId('qr-title').textContent, 360, 170, 640);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, 80, 190, 560, 560);
  ctx.fillStyle = '#536780';
  ctx.font = '25px system-ui';
  ctx.fillText('Камераар уншуулж PDF нээнэ үү', 360, 792, 640);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('QR карт үүсгэж чадсангүй.');
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: 'rainy-qr-card.png' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}, manage);
byId('copy-link').onclick = () => run(async () => {
  try {
    await navigator.clipboard.writeText(byId('qr-open').href);
    inform('Холбоос хуулагдлаа.', manage);
  } catch {
    window.prompt('Холбоосыг хуулна уу', byId('qr-open').href);
  }
}, manage);
byId('refresh').onclick = () => run(refresh);
byId('add').onclick = () => {
  upload.querySelector('.message').textContent = '';
  upload.showModal();
};
byId('logout').onclick = () => run(async () => {
  await api('/logout', 'POST', {});
  location.reload();
});
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
request('/api/brand').then(brand => { byId('organization').textContent = brand.organization; byId('qr-company').textContent = brand.organization; }).catch(() => {});
refresh().catch(error => {
  byId('login').hidden = false;
  if (error.status !== 401) inform(error.message);
});
