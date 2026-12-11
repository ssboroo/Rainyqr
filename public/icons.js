const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  file: 'M13 3H5v18h14V9l-6-6v6h6 M8 13h8 M8 17h6',
  qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h3v3h3v3 M15 21h2 M21 15v1',
  history: 'M4 9a8 8 0 1 1 0 6 M4 4v5h5 M12 8v5l3 2',
  lock: 'M6 11h12v10H6z M8 11V7a4 4 0 1 1 8 0v4 M12 15v2',
  settings: 'M5 3v18 M12 3v18 M19 3v18 M3 8h4 M10 15h4 M17 6h4',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  download: 'M12 3v12 M8 11l4 4 4-4 M4 16v5h16v-5',
  plus: 'M12 5v14 M5 12h14',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01'
};
const namespace = 'http://www.w3.org/2000/svg';
export function icon(name) {
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', name === 'more' ? '2.8' : '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
for (const target of document.querySelectorAll('[data-icon]')) target.prepend(icon(target.dataset.icon));
