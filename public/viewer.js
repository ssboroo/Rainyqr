import './icons.js';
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

async function renderPreview() {
  const status = byId('preview-status');
  const canvas = byId('pdf-page');
  const previous = byId('page-previous');
  const next = byId('page-next');
  try {
    const pdfjs = await import('/pdf-renderer/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf-renderer/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({
      url: path + '/preview',
      disableRange: true,
      disableAutoFetch: true,
      disableStream: true,
      useWasm: false,
      isEvalSupported: false,
      enableXfa: false,
      standardFontDataUrl: '/pdf-renderer/fonts/',
      cMapUrl: '/pdf-renderer/cmaps/',
      cMapPacked: true
    }).promise;
    let current = 1;
    async function render(number) {
      previous.disabled = next.disabled = true;
      current = number;
      try {
        const page = await doc.getPage(number);
        const desiredWidth = Math.min(940, Math.max(280, canvas.parentElement.clientWidth - 32));
        const unscaled = page.getViewport({ scale: 1 });
        const density = Math.min(window.devicePixelRatio || 1, 2);
        const scale = Math.min(desiredWidth * density / unscaled.width, 2400 / unscaled.height, 2400 / unscaled.width);
        const viewport = page.getViewport({ scale });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
        canvas.hidden = false;
        status.hidden = true;
        byId('page-number').textContent = number + ' / ' + doc.numPages;
        byId('preview-controls').hidden = doc.numPages <= 1;
      } catch {
        canvas.hidden = true;
        status.hidden = false;
        status.textContent = 'Энэ хуудсыг дүрсэлж чадсангүй. PDF-г шинэ цонхонд нээнэ үү.';
      } finally {
        previous.disabled = number <= 1;
        next.disabled = number >= doc.numPages;
      }
    }
    previous.onclick = () => render(current - 1);
    next.onclick = () => render(current + 1);
    await render(current);
  } catch {
    status.textContent = 'PDF дүрслэлийг ачаалж чадсангүй. PDF-г шинэ цонхонд нээнэ үү.';
  }
}

async function open() {
  try {
    const response = await fetch(path + '/open');
    const doc = await response.json();
    if (!response.ok) return failure(doc.status);
    byId('viewer-name').textContent = doc.name;
    byId('viewer-meta').textContent = [size(doc.size), 'Оруулсан ' + date(doc.created), doc.expires ? 'Хүчинтэй ' + date(doc.expires) : 'Хугацаагүй QR'].join(' · ');
    byId('viewer-open').href = path + '/preview';
    byId('reader-document').hidden = false;
    message.hidden = true;
    void renderPreview();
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
