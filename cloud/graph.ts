import {Buffer} from 'node:buffer';
export const scope = 'https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send';
const graph = 'https://graph.microsoft.com/v1.0/me';
export function validMailbox(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(value) &&
    !value.includes('..') && value.split('@')[0].length <= 64;
}

export const base = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
export async function exchange({MS_CLIENT_ID:client_id,MS_CLIENT_SECRET:secret}, redirect_uri, code, verifier) {
  const response = await fetch(base + 'token', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id, client_secret: secret, redirect_uri, code,
      grant_type: 'authorization_code', code_verifier: verifier, scope })
  });
  if (!response.ok) throw Error('Token exchange failed');
  const { access_token: token, expires_in } = await response.json();
  if (!token || !Number.isInteger(expires_in) || expires_in <= 60) throw Error('Invalid token');
  const expires = Date.now() + Math.min(3600, expires_in - 60) * 1000;
  const me = await fetch(graph + '?$select=id,mail,userPrincipalName', {
    headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000), redirect: 'manual'
  });
  if (!me.ok) throw Error('Profile unavailable');
  const profile = await me.json();
  const address = profile.mail || profile.userPrincipalName;
  if (typeof profile.id !== 'string' || !profile.id.trim() || !validMailbox(address)) throw Error('Access denied');
  return { token, address, expires, owner: 'ms:' + profile.id };
}
export async function sendOutlook(token, to, subject, text, name, contentType, bytes) {
  const result = await fetch(graph + '/sendMail', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: {
      subject, body: { contentType: 'Text', content: text },
      toRecipients: [{ emailAddress: { address: to } }],
      attachments: [{ '@odata.type': '#microsoft.graph.fileAttachment', name, contentType,
        contentBytes: Buffer.from(bytes).toString('base64') }]
    }, saveToSentItems: true })
  });
  return result.status;
}
