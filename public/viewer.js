import { byId, date, size, request } from './common.js';

const token = location.pathname.split('/').at(-1);
const path = '/api/public/' + encodeURIComponent(token);
const message = byId('viewer-message');
const errors = {
  revoked: 'Энэ QR холбоос хүчингүй болсон байна.',
  expired: 'Энэ QR холбоосын хугацаа дууссан байна.',
  limit: 'Таталтын дээд хязгаарт хүрсэн байна.',
  integrity: 'Баримтын бүрэн бүтэн байдлыг баталгаажуулж чадсангүй.'
};

function failure(status) {
  message.textContent = errors[status] || 'Баримтыг нээж чадсангүй. QR холбоосоо шалгаад дахин оролдоно уу.';
  message.hidden = false;
}

request('/api/brand').then(brand => { byId('viewer-org').textContent = brand.organization; }).catch(() => {});

async function open() {
  try {
    const response = await fetch(path + '/open');
    const doc = await response.json();
    if (!response.ok) return failure(doc.status);
    byId('viewer-name').textContent = doc.name;
    byId('viewer-meta').textContent = [size(doc.size), 'Оруулсан ' + date(doc.created), doc.expires ? 'Хүчинтэй ' + date(doc.expires) : 'Хугацаагүй QR'].join(' · ');
    byId('viewer-open').href = path + '/preview';
    byId('viewer-frame').src = path + '/preview';
    byId('reader-document').hidden = false;
    message.hidden = true;
    const button = byId('viewer-download');
    button.onclick = async () => {
      button.disabled = true;
      message.hidden = true;
      try {
        const download = await fetch(path + '/download');
        if (!download.ok) return failure((await download.json().catch(() => ({}))).status);
        const url = URL.createObjectURL(await download.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = /\.pdf$/i.test(doc.name) ? doc.name : doc.name + '.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch {
        failure();
      } finally {
        button.disabled = false;
      }
    };
  } catch {
    failure();
  }
}
open();
