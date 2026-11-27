// Staff submissions app: one endpoint, many actions (?a=...).
// Every action except "login" and "verify" needs a staff session. A session is only
// issued when the caller presents a Quickbase temporary token, which Quickbase gives
// only to a signed-in user who has access to the Section 3 Reports table.
import { qb, fieldMap, save, query } from '../lib/qb.js';
import { sign, verify, sessionFromCookie } from '../lib/auth.js';
import {
  REPORTS_TABLE, DOCS_TABLE, CASES_TABLE, CANOPY_TABLE, CANOPY,
  FIELDS, DOC_FIELDS, CASE_FIELDS, PERIODS, CHECKLIST,
} from '../lib/schema.js';

const N8N_SESSION = process.env.N8N_SESSION_URL || 'https://n8n.byrdsonservices.com/webhook/section3-drive-session';
const N8N_MAIL = process.env.N8N_MAIL_URL || 'https://n8n.byrdsonservices.com/webhook/section3-email-zip';
const N8N_FILE = process.env.N8N_FILE_URL || 'https://n8n.byrdsonservices.com/webhook/section3-drive-file';
const SESSION_HOURS = 10;
// When GOOGLE_CLIENT_ID is set in Vercel, staff must also sign in with a company Google account.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_DOMAIN = process.env.GOOGLE_DOMAIN || 'byrdsonservices.com';
const FOLDERS = { checklist: '_Reporte Trimestral', photos: '_Case Progress Photos' };

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const driveId = (v) => (/^[A-Za-z0-9_-]{20,80}$/.test(String(v || '')) ? String(v) : null);
const idFromLink = (url) => { const m = /\/d\/([A-Za-z0-9_-]{20,80})/.exec(String(url || '')); return m ? m[1] : null; };
const fileLink = (id) => 'https://drive.google.com/file/d/' + id + '/view';
const num = (v) => Number(v);
const esc = (s) => String(s).replace(/'/g, "\\'");

function bad(res, code, error) { return res.status(code).json({ error }); }

function period(req) {
  const src = req.method === 'GET' ? req.query : { ...req.query, ...(req.body || {}) };
  const y = num(src.y); const q = num(src.q);
  if (!(y >= 2024 && y <= 2100) || ![1, 2, 3, 4].includes(q)) return null;
  return { y, q };
}

// ---------- data readers ----------

async function loadReports(y, q) {
  const F = await fieldMap(REPORTS_TABLE, FIELDS);
  const select = [3, 1, ...Object.values(F)];
  const where = y ? `{${F.year}.EX.${y}}AND{${F.period}.EX.'${esc(PERIODS[q - 1])}'}` : '{3.GT.0}';
  const rows = await query(REPORTS_TABLE, where, select);
  return rows.map((r) => {
    const files = [];
    const listed = String((F.filesUploaded && r[F.filesUploaded]) || '');
    for (const line of listed.split(/\r?\n/)) {
      const m = /^(business|workers|hours)\s+(\d+):\s*(\S+)/.exec(line.trim());
      const id = m && idFromLink(m[3]);
      if (id) files.push({ slot: m[1], n: Number(m[2]), id, url: fileLink(id) });
    }
    if (!files.length) {
      for (const [slot, key] of [['business', 'linkBusiness'], ['workers', 'linkWorkers'], ['hours', 'linkHours']]) {
        const id = idFromLink(r[F[key]]);
        if (id) files.push({ slot, n: 1, id, url: fileLink(id) });
      }
    }
    const sigId = F.signature ? idFromLink(r[F.signature]) : null;
    return {
      rid: r[3],
      created: r[1],
      contractor: clean(r[F.contractor]),
      year: num(r[F.year]),
      quarter: PERIODS.indexOf(r[F.period]) + 1,
      rep: clean(r[F.repName]),
      phone: clean(r[F.phone], 40),
      email: clean(r[F.email], 120),
      totalWorkers: r[F.totalWorkers],
      casesWorked: r[F.casesWorked],
      status: clean(r[F.status], 40),
      folder: clean(r[F.driveFolder], 300),
      signature: sigId ? fileLink(sigId) : '',
      files,
    };
  });
}

async function loadDocs(y, q) {
  const D = await fieldMap(DOCS_TABLE, DOC_FIELDS);
  const rows = await query(DOCS_TABLE, `{${D.year}.EX.${y}}AND{${D.quarter}.EX.${q}}`, [3, 1, ...Object.values(D)]);
  return rows.filter((r) => r[D.removed] !== true).map((r) => ({
    rid: r[3], created: r[1], item: r[D.item], fileName: r[D.fileName], fileId: r[D.fileId], url: r[D.link], by: r[D.by],
  })).sort((a, b) => String(b.created).localeCompare(String(a.created)));
}

async function loadCases(y, q, includeRemoved) {
  const C = await fieldMap(CASES_TABLE, CASE_FIELDS);
  const rows = await query(CASES_TABLE, `{${C.year}.EX.${y}}AND{${C.quarter}.EX.${q}}`, [3, ...Object.values(C)]);
  const all = rows.map((r) => ({
    rid: r[3], caseId: clean(r[C.caseId], 60), scope: clean(r[C.scope], 80), goal: clean(r[C.goal], 80),
    photoId: driveId(r[C.photoId]) || '', photoUrl: r[C.photoLink] || '', source: r[C.source] || '', removed: r[C.removed] === true,
  }));
  return includeRemoved ? all : all.filter((c) => !c.removed);
}

// Cases from Canopy - Construction for one quarter:
//   Current Milestone Goal is not blank; Activity Status is not Inactive or On Hold;
//   "Project Complete" only when the goal was updated inside the quarter (Puerto Rico time, UTC-4).
async function canopyCases(y, q) {
  const where = `{${CANOPY.goal}.XEX.''}AND{${CANOPY.status}.XEX.'Inactive'}AND{${CANOPY.status}.XEX.'On Hold'}`;
  const rows = await query(CANOPY_TABLE, where, [CANOPY.caseId, CANOPY.status, CANOPY.scope, CANOPY.goal, CANOPY.goalUpdated]);
  const start = Date.UTC(y, (q - 1) * 3, 1, 4);
  const end = Date.UTC(y, q * 3, 1, 4);
  const out = [];
  for (const r of rows) {
    const goal = clean(r[CANOPY.goal], 80);
    const status = clean(r[CANOPY.status], 40).toLowerCase().replace(/\s+/g, '');
    if (!goal || status === 'inactive' || status === 'onhold') continue;
    if (goal.toLowerCase() === 'project complete') {
      const t = Date.parse(r[CANOPY.goalUpdated]);
      if (!(t >= start && t < end)) continue;
    }
    out.push({ caseId: clean(r[CANOPY.caseId], 60), scope: clean(r[CANOPY.scope], 80), goal });
  }
  return out;
}

async function syncCases(y, q, by) {
  const C = await fieldMap(CASES_TABLE, CASE_FIELDS);
  const [have, fresh] = await Promise.all([loadCases(y, q, true), canopyCases(y, q)]);
  const byId = new Map(have.map((c) => [c.caseId.toLowerCase(), c]));
  const rows = [];
  for (const c of fresh) {
    const old = byId.get(c.caseId.toLowerCase());
    if (!old) {
      rows.push({ [C.year]: y, [C.quarter]: q, [C.caseId]: c.caseId, [C.scope]: c.scope, [C.goal]: c.goal, [C.source]: 'Canopy', [C.by]: by });
    } else if (old.source !== 'Manual' && (old.scope !== c.scope || old.goal !== c.goal)) {
      rows.push({ 3: old.rid, [C.scope]: c.scope, [C.goal]: c.goal });
    }
  }
  for (let i = 0; i < rows.length; i += 200) await save(CASES_TABLE, rows.slice(i, i + 200));
  return rows.length;
}

function sortCases(list) {
  return list.sort((a, b) => a.goal.localeCompare(b.goal) || a.caseId.localeCompare(b.caseId));
}

// Every Drive file a staff member may download for a quarter.
async function allowedFileIds(y, q) {
  const [reports, docs, cases] = await Promise.all([loadReports(y, q), loadDocs(y, q), loadCases(y, q, false)]);
  const ids = new Set();
  reports.forEach((r) => r.files.forEach((f) => ids.add(f.id)));
  docs.forEach((d) => d.fileId && ids.add(d.fileId));
  cases.forEach((c) => c.photoId && ids.add(c.photoId));
  return ids;
}

// ---------- actions ----------

const actions = {

  async periods(req, res) {
    const reports = await loadReports();
    const map = new Map();
    const touch = (y, q) => {
      const k = y + '-' + q;
      if (!map.has(k)) map.set(k, { y, q, submissions: 0, contractors: new Set() });
      return map.get(k);
    };
    for (const r of reports) {
      if (!r.year || !r.quarter) continue;
      const p = touch(r.year, r.quarter);
      p.submissions += 1;
      p.contractors.add(r.contractor.toLowerCase());
    }
    // Always show the current quarter and the one before it (the usual reporting quarter).
    const now = new Date(Date.now() - 4 * 3600 * 1000);
    const cy = now.getUTCFullYear(); const cq = Math.floor(now.getUTCMonth() / 3) + 1;
    touch(cy, cq);
    touch(cq === 1 ? cy - 1 : cy, cq === 1 ? 4 : cq - 1);
    const list = [...map.values()].map((p) => ({ y: p.y, q: p.q, submissions: p.submissions, contractors: p.contractors.size }))
      .sort((a, b) => b.y - a.y || b.q - a.q);
    return res.status(200).json({ ok: true, periods: list });
  },

  async period(req, res) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const [reports, docs, cases] = await Promise.all([loadReports(p.y, p.q), loadDocs(p.y, p.q), loadCases(p.y, p.q, false)]);
    reports.sort((a, b) => a.contractor.localeCompare(b.contractor) || String(b.created).localeCompare(String(a.created)));
    return res.status(200).json({
      ok: true, y: p.y, q: p.q, reports, docs,
      cases: { total: cases.length, withPhoto: cases.filter((c) => c.photoId).length },
    });
  },

  // Short-lived download links for files that belong to this quarter.
  async sign(req, res) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const want = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 500) : [];
    const allowed = await allowedFileIds(p.y, p.q);
    const exp = Date.now() + 20 * 60 * 1000;
    const urls = {};
    for (const id of want) {
      if (!allowed.has(id)) continue;
      urls[id] = N8N_FILE + '?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(sign({ kind: 'file', id, exp }));
    }
    return res.status(200).json({ ok: true, urls });
  },

  // Ask n8n to open Drive upload links for staff documents or case photos.
  async upload_links(req, res) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const b = req.body || {};
    const folder = FOLDERS[b.folder];
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const origin = req.headers.origin || '';
    if (!folder) return bad(res, 400, 'bad_folder');
    if (!host || origin !== 'https://' + host) return bad(res, 403, 'bad_origin');
    const files = [];
    for (const f of Array.isArray(b.files) ? b.files.slice(0, 30) : []) {
      const ext = String((f && f.ext) || '').toLowerCase();
      const name = clean(f && f.name, 110);
      if (!['pdf', 'jpg', 'png', 'zip'].includes(ext) || !name) return bad(res, 400, 'bad_file');
      files.push({ slot: 'doc', ext, name });
    }
    if (!files.length) return bad(res, 400, 'no_files');
    const r = await fetch(N8N_SESSION, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quarter: p.q, year: p.y, contractor: folder, origin, files }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) return bad(res, 502, 'drive_unavailable');
    const links = files.map((f, i) => ({ url: j.sessions['doc_' + (i + 1)], name: j.names['doc_' + (i + 1)] }));
    if (links.some((l) => !/^https:\/\/www\.googleapis\.com\/upload\/drive\//.test(String(l.url)))) return bad(res, 502, 'drive_unavailable');
    return res.status(200).json({ ok: true, folderId: j.folderId, links });
  },

  // Record a checklist document. Uploaded items keep every file that is added;
  // generated items (merge, case progress) keep only the newest.
  async doc_save(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const b = req.body || {};
    const item = CHECKLIST.find((c) => c.item === b.item);
    const id = driveId(b.fileId);
    if (!item || !id) return bad(res, 400, 'bad_doc');
    const D = await fieldMap(DOCS_TABLE, DOC_FIELDS);
    const old = (await loadDocs(p.y, p.q)).filter((d) => d.item === item.item);
    if (old.length && item.kind !== 'upload') await save(DOCS_TABLE, old.map((d) => ({ 3: d.rid, [D.removed]: true })));
    const [rid] = await save(DOCS_TABLE, [{
      [D.year]: p.y, [D.quarter]: p.q, [D.item]: item.item, [D.fileName]: clean(b.fileName, 200),
      [D.link]: fileLink(id), [D.fileId]: id, [D.by]: s.u || '',
    }]);
    return res.status(200).json({ ok: true, rid });
  },

  // Email the quarter's checklist zip to the signed-in staff member (company mailbox only).
  // n8n sends the email. It takes the recipient and the text from "verify_mail" below, never from the caller.
  async email_zip(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const b = req.body || {};
    const id = driveId(b.fileId);
    const to = clean(s.u, 120).toLowerCase();
    if (!id) return bad(res, 400, 'bad_file');
    if (!/^[^@\s,;<>]+@[a-z0-9.-]+$/.test(to) || !to.endsWith('@' + GOOGLE_DOMAIN)) return bad(res, 400, 'no_company_email');
    const files = (Array.isArray(b.files) ? b.files : []).slice(0, 60).map((n) => clean(n, 160)).filter(Boolean);
    const t = sign({ kind: 'mail', id, to, y: p.y, q: p.q, files, exp: Date.now() + 5 * 60 * 1000 });
    const r = await fetch(N8N_MAIL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) return bad(res, 502, 'email_failed');
    return res.status(200).json({ ok: true, to, attached: j.attached === true });
  },

  async doc_remove(req, res) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const rid = num(req.body && req.body.rid);
    const doc = (await loadDocs(p.y, p.q)).find((d) => d.rid === rid);
    if (!doc) return bad(res, 404, 'not_found');
    const D = await fieldMap(DOCS_TABLE, DOC_FIELDS);
    await save(DOCS_TABLE, [{ 3: rid, [D.removed]: true }]);
    return res.status(200).json({ ok: true });
  },

  // Case list for the Case Progress report. The first open of a quarter loads it from Canopy.
  async cases(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    let all = await loadCases(p.y, p.q, true);
    let loaded = 0;
    if (!all.length) { loaded = await syncCases(p.y, p.q, s.u || ''); all = await loadCases(p.y, p.q, true); }
    return res.status(200).json({ ok: true, loadedFromCanopy: loaded, cases: sortCases(all.filter((c) => !c.removed)) });
  },

  async cases_sync(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const changed = await syncCases(p.y, p.q, s.u || '');
    return res.status(200).json({ ok: true, changed, cases: sortCases(await loadCases(p.y, p.q, false)) });
  },

  async case_add(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const b = req.body || {};
    const caseId = clean(b.caseId, 60);
    if (!caseId) return bad(res, 400, 'bad_case');
    const C = await fieldMap(CASES_TABLE, CASE_FIELDS);
    let scope = clean(b.scope, 80); let goal = clean(b.goal, 80);
    if (!scope || !goal) {
      const hit = await query(CANOPY_TABLE, `{${CANOPY.caseId}.EX.'${esc(caseId)}'}`, [CANOPY.scope, CANOPY.goal]);
      if (hit[0]) { scope = scope || clean(hit[0][CANOPY.scope], 80); goal = goal || clean(hit[0][CANOPY.goal], 80); }
    }
    const old = (await loadCases(p.y, p.q, true)).find((c) => c.caseId.toLowerCase() === caseId.toLowerCase());
    if (old) {
      await save(CASES_TABLE, [{ 3: old.rid, [C.removed]: false, [C.scope]: scope || old.scope, [C.goal]: goal || old.goal, [C.by]: s.u || '' }]);
    } else {
      await save(CASES_TABLE, [{ [C.year]: p.y, [C.quarter]: p.q, [C.caseId]: caseId, [C.scope]: scope, [C.goal]: goal, [C.source]: 'Manual', [C.by]: s.u || '' }]);
    }
    return res.status(200).json({ ok: true, cases: sortCases(await loadCases(p.y, p.q, false)) });
  },

  async case_remove(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const rid = num(req.body && req.body.rid);
    const row = (await loadCases(p.y, p.q, true)).find((c) => c.rid === rid);
    if (!row) return bad(res, 404, 'not_found');
    const C = await fieldMap(CASES_TABLE, CASE_FIELDS);
    await save(CASES_TABLE, [{ 3: rid, [C.removed]: true, [C.by]: s.u || '' }]);
    return res.status(200).json({ ok: true });
  },

  async case_photo(req, res, s) {
    const p = period(req); if (!p) return bad(res, 400, 'bad_period');
    const rid = num(req.body && req.body.rid);
    const id = driveId(req.body && req.body.fileId);
    const row = (await loadCases(p.y, p.q, true)).find((c) => c.rid === rid);
    if (!row || !id) return bad(res, 400, 'bad_photo');
    const C = await fieldMap(CASES_TABLE, CASE_FIELDS);
    await save(CASES_TABLE, [{ 3: rid, [C.photoId]: id, [C.photoLink]: fileLink(id), [C.by]: s.u || '' }]);
    return res.status(200).json({ ok: true });
  },
};

export default async function handler(req, res) {
  const a = String((req.query && req.query.a) || '');
  res.setHeader('Cache-Control', 'no-store');
  try {
    // n8n calls this before it hands out a file. No session: the signed pass is the proof.
    if (a === 'verify') {
      const p = verify(req.query.t);
      return res.status(200).json({ ok: !!(p && p.kind === 'file' && p.id === req.query.id) });
    }

    // n8n calls this before it sends a checklist zip. The answer carries the recipient and the email text.
    if (a === 'verify_mail') {
      const p = verify(req.query.t);
      if (!p || p.kind !== 'mail') return res.status(200).json({ ok: false });
      const html = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const label = 'Quarter ' + p.q + ' ' + p.y;
      const list = (p.files || []).map((n) => '<li>' + html(n) + '</li>').join('');
      return res.status(200).json({
        ok: true, id: p.id, to: p.to,
        subject: 'Section 3 Quarterly Report documents, ' + label,
        fileName: 'Section 3 Quarterly Report ' + label + '.zip',
        html: '<p>Here are the Section 3 Quarterly Report checklist documents for ' + html(label) + '.</p>'
          + (list ? '<p>The zip file contains:</p><ul>' + list + '</ul>' : '')
          + '<p style="color:#6a7b8c;font-size:12px">You asked for this email from the Section 3 Quarterly Reports page.</p>',
      });
    }

    if (a === 'login') {
      if (req.method !== 'POST') return bad(res, 405, 'post_only');
      const pass = clean(req.body && req.body.pass, 4000);
      if (!pass) return bad(res, 400, 'no_pass');
      try {
        // Quickbase accepts this token only for a signed-in user with access to the table.
        await qb('GET', '/fields?tableId=' + REPORTS_TABLE, undefined, 'QB-TEMP-TOKEN ' + pass);
      } catch (e) {
        return bad(res, 401, 'pass_rejected');
      }
      const u = clean(req.body && req.body.user, 120);
      const cookie = sign({ kind: 'session', u, exp: Date.now() + SESSION_HOURS * 3600 * 1000 });
      res.setHeader('Set-Cookie', `s3staff=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`);
      return res.status(200).json({ ok: true, user: u });
    }

    if (a === 'logout') {
      res.setHeader('Set-Cookie', 's3staff=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return res.status(200).json({ ok: true });
    }

    const s = sessionFromCookie(req);
    if (!s) return bad(res, 401, 'sign_in_required');

    if (a === 'session_info') {
      return res.status(200).json({
        ok: true, user: s.u || '', checklist: CHECKLIST,
        google: { required: !!GOOGLE_CLIENT_ID, done: s.g === true, clientId: GOOGLE_CLIENT_ID, domain: GOOGLE_DOMAIN },
      });
    }

    // Second step: a Google sign-in from the company domain, checked with Google.
    if (a === 'google') {
      if (req.method !== 'POST') return bad(res, 405, 'post_only');
      if (!GOOGLE_CLIENT_ID) return bad(res, 400, 'google_not_set_up');
      const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(clean(req.body && req.body.credential, 5000)));
      const t = await r.json().catch(() => ({}));
      const email = clean(t.email, 120).toLowerCase();
      const good = r.ok && t.aud === GOOGLE_CLIENT_ID && String(t.email_verified) === 'true'
        && Number(t.exp) * 1000 > Date.now() && (t.hd === GOOGLE_DOMAIN || email.endsWith('@' + GOOGLE_DOMAIN));
      if (!good) return bad(res, 403, 'google_account_not_allowed');
      const cookie = sign({ kind: 'session', u: email, g: true, exp: Date.now() + SESSION_HOURS * 3600 * 1000 });
      res.setHeader('Set-Cookie', `s3staff=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`);
      return res.status(200).json({ ok: true, user: email });
    }
    if (GOOGLE_CLIENT_ID && s.g !== true) return bad(res, 401, 'google_required');
    const fn = actions[a];
    if (!fn) return bad(res, 404, 'unknown_action');
    const readOnly = ['periods', 'period', 'cases'].includes(a);
    if (!readOnly && req.method !== 'POST') return bad(res, 405, 'post_only');
    return await fn(req, res, s);
  } catch (e) {
    console.error('admin ' + a + ' failed', e);
    return res.status(e.code === 'CONFIG' ? 503 : 502).json({ error: e.code === 'CONFIG' ? 'not_configured' : 'quickbase_error', detail: String(e.message || e).slice(0, 300) });
  }
}
