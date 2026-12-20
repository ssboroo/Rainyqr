import { icon } from './icons.js';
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

const pages = {
  overview: ['Хяналтын самбар', 'Баримт, QR хандалт болон таталтын ерөнхий төлөв.'],
  documents: ['Баримт бичиг', 'PDF сан болон баримтын хандалтыг удирдах.'],
  qr: ['QR удирдлага', 'Баримтын QR холбоосыг үүсгэх, түгээх, хүчингүй болгох.'],
  activity: ['Хандалтын бүртгэл', 'PDF болон админ үйлдлийн түүх.'],
  security: ['Аюулгүй байдал', 'Холболт, хуваалцсан хандалт ба бүрэн бүтэн байдлын төлөв.'],
  settings: ['Тохиргоо', 'Байгууллагын мэдээлэл, илгээгч болон графикийн сонголт.']
};
const storageKey = 'rainy-chart-period';
const nav = document.querySelector('.sidebar nav');
const menuToggle = byId('menu-toggle');
const defaultPeriod = byId('default-period');
const period = byId('chart-period');
try {
  if (localStorage.getItem(storageKey) === '30') period.value = defaultPeriod.value = '30';
} catch {}

function route() {
  const hash = location.hash.slice(1);
  const page = Object.hasOwn(pages, hash) ? hash : 'overview';
  byId('breadcrumb').textContent = pages[page][0];
  byId('page-title').textContent = pages[page][0];
  byId('page-description').textContent = pages[page][1];
  for (const panel of document.querySelectorAll('[data-page]')) panel.hidden = !panel.dataset.page.split(' ').includes(page);
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  menuToggle.setAttribute('aria-expanded', 'false');
  byId('sidebar').classList.remove('menu-open');
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
menuToggle.onclick = () => {
  const open = byId('sidebar').classList.toggle('menu-open');
  menuToggle.setAttribute('aria-expanded', String(open));
};
route();

function drawChart() {
  if (!state) return;
  const plot = byId('chart');
  const rows = byId('chart-rows');
  plot.replaceChildren();
  rows.replaceChildren();
  const today = Math.floor(Date.now() / 86400000);
  const days = Array.from({ length: Number(period.value) }, (_, index) => {
    const key = today - Number(period.value) + index + 1;
    const stamp = new Date(key * 86400000).toISOString().slice(0, 10);
    const items = state.activity.filter(item => item.day === key);
    return { stamp, open: items.find(item => item.action === 'open')?.count || 0, download: items.find(item => item.action === 'download')?.count || 0 };
  });
  const peak = Math.max(1, ...days.flatMap(day => [day.open, day.download]));
  plot.classList.toggle('dense', days.length > 7);
  for (const [index, day] of days.entries()) {
    const series = document.createElement('div');
    series.className = 'chart-day';
    series.title = day.stamp + ' · ' + day.open + ' хандалт · ' + day.download + ' таталт';
    const bars = document.createElement('div');
    bars.className = 'chart-bars';
    for (const action of ['open', 'download']) {
      const bar = document.createElement('span');
      bar.className = 'bar ' + action;
      bar.style.setProperty('--height', (day[action] / peak * 100) + '%');
      bars.append(bar);
    }
    const label = document.createElement('span');
    label.className = 'chart-label';
    if (days.length <= 7 || [1, 10, 19, 28].includes(index)) label.textContent = day.stamp.slice(5).replace('-', '.');
    series.append(bars, label);
    plot.append(series);
    const row = rows.insertRow();
    for (const value of [day.stamp, day.open, day.download]) addCell(row, value);
  }
  plot.setAttribute('aria-label', period.value + ' хоногийн хандалт ба таталт. Тоон мэдээлэл хэсгээс дэлгэрэнгүй харна уу.');
}
period.onchange = drawChart;
defaultPeriod.onchange = () => {
  period.value = defaultPeriod.value;
  try { localStorage.setItem(storageKey, defaultPeriod.value); } catch {}
  drawChart();
  inform('Графикийн үндсэн хугацааг хадгаллаа.');
};

function renderDocuments() {
  if (!state) return;
  const rows = byId('document-rows');
  const query = byId('document-search').value.trim().toLocaleLowerCase();
  const documents = state.documents.filter(doc => doc.name.toLocaleLowerCase().includes(query));
  rows.replaceChildren();
  const empty = byId('empty-documents');
  empty.hidden = documents.length > 0;
  empty.textContent = query ? 'Хайлтад тохирох баримт олдсонгүй.' : 'Эхний PDF баримтаа оруулна уу.';
  for (const doc of documents) {
    const row = rows.insertRow();
    const name = addCell(row, doc.name);
    name.className = 'document-name';
    name.prepend(icon('file'));
    addCell(row, size(doc.size));
    addCell(row, date(doc.created));
    const status = document.createElement('span');
    status.className = 'pill ' + (doc.status === 'active' ? 'positive' : 'status-' + doc.status);
    status.textContent = labels[doc.status];
    row.insertCell().append(status);
    addCell(row, doc.access_count ?? '—');
    addCell(row, doc.download_count ?? '—');
    const actions = document.createElement('details');
    actions.className = 'row-actions';
    const trigger = document.createElement('summary');
    trigger.setAttribute('aria-label', doc.name + ' үйлдлүүд');
    trigger.append(icon('more'));
    const menu = document.createElement('div');
    menu.className = 'row-menu';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Удирдах';
    button.addEventListener('click', () => {
      actions.open = false;
      run(() => showDocument(doc.id), manage);
    });
    const preview = document.createElement('a');
    preview.textContent = 'PDF үзэх';
    preview.target = '_blank';
    preview.rel = 'noopener';
    preview.href = '/api/admin/documents/' + doc.id + '/preview';
    menu.append(button, preview);
    actions.append(trigger, menu);
    row.insertCell().append(actions);
  }
}
byId('document-search').oninput = renderDocuments;
document.addEventListener('click', event => {
  for (const menu of document.querySelectorAll('.row-actions[open]')) if (!menu.contains(event.target)) menu.open = false;
});
byId('qr-select-form').onsubmit = event => {
  event.preventDefault();
  const id = byId('qr-select').value;
  if (id) run(() => showDocument(id), manage);
};

async function refresh() {
  state = await api('/state');
  byId('login').hidden = true;
  byId('dashboard').hidden = false;
  byId('loading').hidden = true;
  document.querySelector('.demo').textContent = state.outlook ? 'Outlook' : 'FREE DEMO';
  byId('demo-info').hidden = state.outlook;
  const expired = !state.outlook && state.demoEnds <= Date.now();
  byId('demo-info').textContent = (expired ? 'Демо хугацаа дууссан. Шинэ QR үүсгэх боломжгүй. ' :
    'Демо хүчинтэй хугацаа ' + date(state.demoEnds) + '. ') + 'Демо орчинд нууц баримт ашиглахгүй байхыг анхаарна уу.';
  byId('add').disabled = expired || (!state.outlook && state.documents.length >= 5);
  byId('pdf-total').textContent = state.documents.length;
  byId('qr-total').textContent = state.documents.filter(doc => doc.status === 'active').length;
  byId('open-total').textContent = state.totals.open || 0;
  byId('download-total').textContent = state.totals.download || 0;
  byId('capacity').textContent = state.outlook ? state.documents.length + ' PDF' : state.documents.length + ' / 5 PDF · Баримт тус бүрийн тоолуур шинэчлэлтээс хойших мэдээлэл.';
  byId('settings-email').textContent = state.mailFrom || 'Тохируулаагүй';
  byId('connection-status').textContent = location.protocol === 'https:' ? 'HTTPS холболт идэвхтэй' : 'HTTP холболт · Локал';
  const select = byId('qr-select');
  const previous = select.value;
  select.replaceChildren(new Option('Баримт сонгоно уу', ''), ...state.documents.map(doc => new Option(doc.name + ' · ' + labels[doc.status], doc.id)));
  if (state.documents.some(doc => doc.id === previous)) select.value = previous;
  byId('qr-select-action').disabled = !state.documents.length;
  renderDocuments();
  drawChart();
  const events = byId('event-rows');
  events.replaceChildren();
  const timeline = byId('timeline');
  timeline.replaceChildren();
  byId('empty-events').hidden = byId('empty-timeline').hidden = state.logs.length > 0;
  for (const [index, entry] of state.logs.entries()) {
    const row = events.insertRow();
    const values = [date(entry.occurred), entry.document_name, labels[entry.action] || entry.action, entry.success ? 'Амжилттай' : 'Амжилтгүй', entry.ip, entry.agent];
    for (const value of values) addCell(row, value || '—');
    if (index >= 5) continue;
    const item = document.createElement('li');
    const title = document.createElement('strong');
    const meta = document.createElement('span');
    title.textContent = values[2];
    meta.textContent = [entry.document_name === '—' ? '' : entry.document_name, values[0]].filter(Boolean).join(' · ');
    item.append(title, meta);
    timeline.append(item);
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
  for (const button of form.querySelectorAll('button')) button.disabled = !state.outlook && state.demoEnds <= Date.now();
  byId('revoke').disabled = doc.status === 'revoked';
  byId('qr-title').textContent = doc.name;
  byId('email-form').reset();
  byId('delivery-options').hidden = !state.outlook;
  byId('delivery').disabled = !state.outlook;
  byId('delivery').options[0].disabled = doc.size > 2800000;
  byId('delivery').value = doc.size > 2800000 ? 'qr' : 'pdf';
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
      if (button && button.closest('form')?.id === 'settings-form') button.disabled = !state?.outlook && state?.demoEnds <= Date.now();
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
    const delivery = byId('delivery').value;
    form.reset();
    byId('delivery').value = delivery;
    inform(state.outlook ? 'Outlook илгээх хүсэлтийг хүлээн авлаа.' : 'Имэйлийг SMTP сервер хүлээн авлаа.', manage);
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
  ctx.fillStyle = '#101722';
  ctx.fillRect(0, 0, 720, 110);
  if (logo.complete && logo.naturalWidth) {
    const scale = 60 / Math.max(logo.naturalWidth, logo.naturalHeight);
    ctx.drawImage(logo, 32, 25, logo.naturalWidth * scale, logo.naturalHeight * scale);
  }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px system-ui';
  ctx.fillText(byId('qr-company').textContent, 112, 67, 570);
  ctx.fillStyle = '#101722';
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
byId('outlook-login').onclick = () => location.assign('/auth/outlook');
request('/api/brand').then(brand => {
  byId('outlook-login').hidden = !brand.outlook;
  byId('login-form').hidden = !!brand.outlook;
  if (new URLSearchParams(location.search).get('login') === 'failed') {
    inform('Нэвтэрч чадсангүй. Outlook эсвэл Microsoft 365 хаягаа сонгоно уу.');
    history.replaceState(null, '', '/');
  }
   byId('organization').textContent = brand.organization; byId('settings-org').textContent = brand.organization; byId('qr-company').textContent = brand.organization; }).catch(() => {});
refresh().catch(error => {
  byId('loading').hidden = true;
  byId('login').hidden = false;
  if (error.status !== 401) inform(error.message);
});
