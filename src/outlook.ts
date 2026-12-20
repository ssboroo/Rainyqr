import { randomBytes, createHash } from 'node:crypto';
import { validMailbox } from './mail.ts';

const random = () => randomBytes(32).toString('base64url');
const scope = 'https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Send';
const graph = 'https://graph.microsoft.com/v1.0/me';
const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function microsoft(env, origin: URL) {
  const { MS_TENANT_ID: tenant, MS_CLIENT_ID: client_id, MS_CLIENT_SECRET: secret } = env;
  const allowed = (env.MS_ADMIN_IDS || '').toLowerCase().split(',').map(x => x.trim());
  if (!guid.test(tenant) || !guid.test(client_id) || !secret || !allowed.every(x => guid.test(x)))
    throw Error('Configure MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MS_ADMIN_IDS');
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost') throw Error('Outlook requires HTTPS or localhost');
  const base = 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/';
  const redirect_uri = origin.origin + '/auth/callback';
  const pending = new Map<string, { verifier: string, until: number }>();
  const options = { httpOnly: true, secure: origin.protocol === 'https:', sameSite: 'lax' as const, path: '/auth' };
  return {
    start(_req, res) {
      for (const [id, item] of pending) if (item.until <= Date.now()) pending.delete(id);
      if (pending.size >= 2000) return res.sendStatus(429);
      const state = random(), verifier = random(), browser = random();
      pending.set(browser + state, { verifier, until: Date.now() + 300000 });
      res.cookie('rainy_flow', browser, { ...options, maxAge: 300000 });
      res.redirect(base + 'authorize?' + new URLSearchParams({
        client_id, redirect_uri, response_type: 'code', prompt: 'select_account', scope, state,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
      }));
    },
    async finish(req, res) {
      const browser = req.get('Cookie')?.match(/(?:^|;\s*)rainy_flow=([\w-]{43})(?:;|$)/)?.[1];
      const { state, code } = req.query;
      if (!browser || typeof state !== 'string') throw Error('Invalid callback');
      const id = browser + state;
      const flow = pending.get(id);
      pending.delete(id);
      res.clearCookie('rainy_flow', options);
      if (!flow || flow.until <= Date.now() || typeof code !== 'string' || !code) throw Error('Invalid flow');
      const response = await fetch(base + 'token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({ client_id, client_secret: secret, redirect_uri, code,
          grant_type: 'authorization_code', code_verifier: flow.verifier, scope })
      });
      if (!response.ok) throw Error('Token exchange failed');
      const { access_token: token, expires_in } = await response.json();
      if (!token || !Number.isInteger(expires_in) || expires_in <= 60) throw Error('Invalid token');
      const expires = Date.now() + Math.min(3600, expires_in - 60) * 1000;
      const me = await fetch(graph + '?$select=id,mail,userPrincipalName', {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000), redirect: 'error'
      });
      if (!me.ok) throw Error('Profile unavailable');
      const profile = await me.json();
      const address = profile.mail || profile.userPrincipalName;
      if (!allowed.includes(profile.id?.toLowerCase()) || !validMailbox(address)) throw Error('Access denied');
      return { token, address, expires };
    }
  };
}

export async function sendOutlook(token, to, subject, text, name, contentType, bytes) {
  const result = await fetch(graph + '/sendMail', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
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
