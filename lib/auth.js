// Signed passes for the staff app. The signing key is derived from the Quickbase token
// that is already set in Vercel, so there is no extra secret to manage.
import crypto from 'node:crypto';

function key() {
  const t = process.env.QB_USER_TOKEN;
  if (!t) { const e = new Error('Missing environment variable: QB_USER_TOKEN'); e.code = 'CONFIG'; throw e; }
  return crypto.createHash('sha256').update('section3-staff|' + t).digest();
}
const b64 = (s) => Buffer.from(s).toString('base64url');

export function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', key()).update(body).digest('base64url');
  return body + '.' + mac;
}

export function verify(tokenStr) {
  const [body, mac] = String(tokenStr || '').split('.');
  if (!body || !mac) return null;
  const want = crypto.createHmac('sha256', key()).update(body).digest('base64url');
  const a = Buffer.from(mac); const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch { return null; }
}

export function sessionFromCookie(req) {
  const m = /(?:^|;\s*)s3staff=([^;]+)/.exec(req.headers.cookie || '');
  const p = m && verify(m[1]);
  return p && p.kind === 'session' ? p : null;
}
