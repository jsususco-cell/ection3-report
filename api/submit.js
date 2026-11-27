// Saves one Section 3 report to Quickbase.
// 1. Create the record with the typed answers.
// 2. Move each uploaded PDF from private Blob storage into its Quickbase file field
//    (one request per file), then delete it from Blob storage.
// The Quickbase token stays on the server. The public never touches Quickbase.
import { get, del } from '@vercel/blob';
import { fieldMap, upsert } from '../lib/qb.js';
import { PERIODS } from '../lib/schema.js';

// Quickbase accepts files as base64 inside the request. Above this size the file
// stays in private storage and the record says so, so staff can ask for it another way.
const MAX_QB_FILE_BYTES = 24 * 1024 * 1024;

const FILE_SLOTS = [
  { key: 'fileBusiness', slot: 'business', required: true, name: 'Autocertificacion_Negocio' },
  { key: 'fileWorkers', slot: 'workers', required: true, name: 'Autocertificaciones_Trabajadores' },
  { key: 'fileHours', slot: 'hours', required: false, name: 'Reporte_Horas' },
];

const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const wholeNumber = (v) => (/^\d{1,6}$/.test(String(v).trim()) ? Number(v) : null);

async function readBlob(url) {
  const result = await get(url, { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200) throw new Error('Uploaded file not found in storage');
  const chunks = [];
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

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
  for (const f of FILE_SLOTS) {
    const url = files[f.slot];
    if (f.required && !url) errors.push(f.key);
    if (url && !/^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/section3\//.test(String(url))) errors.push(f.key);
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
    };
    const vendorRid = wholeNumber(b.vendor);
    if (vendorRid) values[F.vendorRid] = vendorRid;
    if (clean(b.code, 40)) values[F.linkCode] = clean(b.code, 40);

    const rid = await upsert(values);

    const notes = [];
    const stamp = `${year}_P${PERIODS.indexOf(period) + 1}`;
    for (const f of FILE_SLOTS) {
      const url = files[f.slot];
      if (!url) continue;
      try {
        const buf = await readBlob(url);
        if (buf.length > MAX_QB_FILE_BYTES) {
          notes.push(`${f.name}: ${(buf.length / 1048576).toFixed(1)} MB, too large to attach. Held in Vercel Blob storage: ${url}`);
          continue;
        }
        await upsert({ [F[f.key]]: { fileName: `${f.name}_${stamp}.pdf`, data: buf.toString('base64') } }, rid);
        await del(url);
      } catch (e) {
        notes.push(`${f.name}: could not attach (${String(e.message || e).slice(0, 200)}). Held in Vercel Blob storage: ${url}`);
      }
    }
    if (notes.length) await upsert({ [F.fileNotes]: notes.join('\n') }, rid);

    return res.status(200).json({ ok: true, reference: rid, filesHeld: notes.length });
  } catch (e) {
    console.error('submit failed', e);
    const status = e.code === 'CONFIG' ? 503 : 502;
    return res.status(status).json({ error: e.code === 'CONFIG' ? 'not_configured' : 'save_failed' });
  }
}
