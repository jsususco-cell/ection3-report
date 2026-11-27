// Saves one Section 3 report to Quickbase. The PDFs are already in Google Drive
// (see api/session.js); the record stores links to the folder and to each file.
// The Quickbase token stays on the server. The public never touches Quickbase.
import { fieldMap, upsert } from '../lib/qb.js';
import { PERIODS } from '../lib/schema.js';

const FILE_SLOTS = [
  { key: 'linkBusiness', slot: 'business', required: true },
  { key: 'linkWorkers', slot: 'workers', required: true },
  { key: 'linkHours', slot: 'hours', required: false },
];

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const wholeNumber = (v) => (/^\d{1,6}$/.test(String(v).trim()) ? Number(v) : null);
const driveId = (v) => (/^[A-Za-z0-9_-]{20,80}$/.test(String(v || '')) ? String(v) : null);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};

  // Spam trap: a hidden field real people never fill in.
  if (clean(b.website)) return res.status(200).json({ ok: true });

  const errors = [];
  const contractor = clean(b.contractor);
  const period = clean(b.period);
  const year = wholeNumber(b.year);
  const repName = clean(b.repName);
  const phone = clean(b.phone, 40);
  const email = clean(b.email, 120);
  const totalWorkers = wholeNumber(b.totalWorkers);
  const casesWorked = wholeNumber(b.casesWorked);
  const certName = clean(b.certName);
  const files = b.files && typeof b.files === 'object' ? b.files : {};
  const folderId = driveId(b.folderId);

  if (!contractor) errors.push('contractor');
  if (!PERIODS.includes(period)) errors.push('period');
  if (!year || year < 2024 || year > 2100) errors.push('year');
  if (!repName) errors.push('repName');
  if (phone.replace(/\D/g, '').length < 10) errors.push('phone');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('email');
  if (totalWorkers === null) errors.push('totalWorkers');
  if (casesWorked === null) errors.push('casesWorked');
  if (!certName) errors.push('certName');
  if (b.certAccepted !== true) errors.push('certAccepted');
  if (!folderId) errors.push('folder');
  for (const f of FILE_SLOTS) {
    const id = files[f.slot];
    if (f.required && !id) errors.push(f.key);
    if (id && !driveId(id)) errors.push(f.key);
  }
  if (errors.length) return res.status(400).json({ error: 'validation', fields: errors });

  try {
    const F = await fieldMap();
    const values = {
      [F.contractor]: contractor,
      [F.period]: period,
      [F.year]: year,
      [F.repName]: repName,
      [F.phone]: phone,
      [F.email]: email,
      [F.totalWorkers]: totalWorkers,
      [F.casesWorked]: casesWorked,
      [F.certName]: certName,
      [F.certAccepted]: true,
      [F.language]: b.lang === 'en' ? 'English' : 'Español',
      [F.status]: 'Pending Review',
      [F.driveFolder]: 'https://drive.google.com/drive/folders/' + folderId,
    };
    for (const f of FILE_SLOTS) {
      if (files[f.slot]) values[F[f.key]] = 'https://drive.google.com/file/d/' + files[f.slot] + '/view';
    }
    const vendorRid = wholeNumber(b.vendor);
    if (vendorRid) values[F.vendorRid] = vendorRid;
    if (clean(b.code, 40)) values[F.linkCode] = clean(b.code, 40);

    const rid = await upsert(values);
    return res.status(200).json({ ok: true, reference: rid });
  } catch (e) {
    console.error('submit failed', e);
    // The files are already safe in Drive even when Quickbase is not reachable.
    const status = e.code === 'CONFIG' ? 503 : 502;
    return res.status(status).json({ error: e.code === 'CONFIG' ? 'not_configured' : 'save_failed', filesSaved: true });
  }
}
