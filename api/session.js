// Asks n8n to open Google Drive upload sessions for this report. n8n finds or creates
//   PRDOH Quarterly Report / Quarter_X_YYYY / Contractor Name
// and returns one upload link per file. The browser then sends each PDF straight to
// Google Drive, so there is no file size limit on this side.
const N8N_URL = process.env.N8N_SESSION_URL || 'https://n8n.byrdsonservices.com/webhook/section3-drive-session';
const SLOTS = ['business', 'workers', 'hours'];

async function askN8n(payload) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(N8N_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) throw new Error('n8n ' + r.status);
    return j;
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const origin = req.headers.origin || '';
  if (!host || origin !== 'https://' + host) return res.status(403).json({ error: 'bad_origin' });

  const quarter = Number(b.quarter);
  const year = Number(b.year);
  const contractor = String(b.contractor || '').trim().slice(0, 120);
  const files = Array.isArray(b.files) ? b.files.filter((s) => SLOTS.includes(s)) : [];
  if (![1, 2, 3, 4].includes(quarter) || !(year >= 2024 && year <= 2100) || !contractor || !files.length) {
    return res.status(400).json({ error: 'validation' });
  }

  const payload = { quarter, year, contractor, origin, files };
  try {
    let out;
    try { out = await askN8n(payload); } catch { out = await askN8n(payload); } // one retry
    for (const s of files) {
      if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\//.test(String(out.sessions && out.sessions[s]))) {
        throw new Error('no session for ' + s);
      }
    }
    return res.status(200).json({ ok: true, folderId: out.folderId, folderUrl: out.folderUrl, sessions: out.sessions, names: out.names });
  } catch (e) {
    console.error('session failed', e);
    return res.status(502).json({ error: 'drive_unavailable' });
  }
}
