export const byId = id => document.getElementById(id);
export const date = value => new Intl.DateTimeFormat('mn-MN', {
  dateStyle: 'medium', timeStyle: 'short'
}).format(Number(value));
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
