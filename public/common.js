export const byId = id => document.getElementById(id);
const dateParts = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export function date(value) {
  const parts = Object.fromEntries(dateParts.formatToParts(Number(value)).map(({ type, value }) => [type, value]));
  return parts.year + '.' + parts.month + '.' + parts.day + ' ' + parts.hour + ':' + parts.minute;
}
export const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
export async function request(path, init = {}) {
  const response = await fetch(path, init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.error || 'Үйлдлийг гүйцэтгэж чадсангүй.');
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
