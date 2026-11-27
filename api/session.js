// Asks n8n to open Google Drive upload sessions for this report. n8n finds or creates
//   PRDOH Quarterly Report / Quarter_X_YYYY / Contractor Name
// and returns one upload link per file. The browser then sends each PDF straight to
// Google Drive, so there is no file size limit on this side.
const N8N_URL = process.env.N8N_SESSION_URL || 'https://n8n.byrdsonservices.com/webhook/section3-drive-session';
const SLOTS = ['business', 'workers', 'hours', 'signature'];
const EXTS = ['pdf', 'jpg', 'png'];
const MAX_PER_SLOT = 10;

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
  // files: [{ slot, ext }] in upload order. n8n answers with one link per file, keyed slot_1, slot_2, ...
  const count = {};
  const files = [];
  for (const f of Array.isArray(b.files) ? b.files.slice(0, 40) : []) {
    const slot = String((f && f.slot) || '');
    const ext = String((f && f.ext) || '').toLowerCase();
    if (!SLOTS.includes(slot) || !EXTS.includes(ext)) return res.status(400).json({ error: 'validation' });
    count[slot] = (count[slot] || 0) + 1;
    const max = slot === 'signature' ? 1 : MAX_PER_SLOT;
    if (count[slot] > max || (slot === 'signature' && ext !== 'png')) return res.status(400).json({ error: 'validation' });
    files.push({ slot, ext, key: slot + '_' + count[slot] });
  }
  if (![1, 2, 3, 4].includes(quarter) || !(year >= 2024 && year <= 2100) || !contractor || !files.length) {
    return res.status(400).json({ error: 'validation' });
  }

  const payload = { quarter, year, contractor, origin, files: files.map((f) => ({ slot: f.slot, ext: f.ext })) };
  try {
    let out;
    try { out = await askN8n(payload); } catch { out = await askN8n(payload); } // one retry
    for (const f of files) {
      if (!/^https:\/\/www\.googleapis\.com\/upload\/drive\//.test(String(out.sessions && out.sessions[f.key]))) {
        throw new Error('no session for ' + f.key);
      }
    }
    return res.status(200).json({ ok: true, folderId: out.folderId, folderUrl: out.folderUrl, sessions: out.sessions, names: out.names });
  } catch (e) {
    console.error('session failed', e);
    return res.status(502).json({ error: 'drive_unavailable' });
  }
}
