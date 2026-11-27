import { QB_REALM, REPORTS_TABLE, FIELDS } from './schema.js';

function token() {
  const t = process.env.QB_USER_TOKEN;
  if (!t) {
    const e = new Error('Missing environment variable: QB_USER_TOKEN');
    e.code = 'CONFIG';
    throw e;
  }
  return t;
}

// auth: optional "QB-TEMP-TOKEN xxx" to act as the signed-in Quickbase user instead of the app token.
export async function qb(method, path, body, auth) {
  const r = await fetch('https://api.quickbase.com/v1' + path, {
    method,
    headers: {
      'QB-Realm-Hostname': QB_REALM,
      Authorization: auth || 'QB-USER-TOKEN ' + token(),
      'Content-Type': 'application/json',
      'User-Agent': 'byrdson-section3-form',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!r.ok) {
    const e = new Error('Quickbase ' + r.status + ': ' + ((json && (json.description || json.message)) || text.slice(0, 300)));
    e.code = 'QB';
    e.status = r.status;
    throw e;
  }
  return json;
}

const maps = new Map();

// Map our field keys to Quickbase field IDs by label, per table.
export async function fieldMap(tableId = REPORTS_TABLE, defs = FIELDS) {
  if (maps.has(tableId)) return maps.get(tableId);
  const fields = await qb('GET', '/fields?tableId=' + tableId);
  const byLabel = new Map(fields.map((f) => [f.label.trim().toLowerCase(), f.id]));
  const map = {};
  const missing = [];
  for (const [key, def] of Object.entries(defs)) {
    const id = byLabel.get(def.label.toLowerCase());
    if (id) map[key] = id; else if (!def.optional) missing.push(def.label);
  }
  if (missing.length) {
    const e = new Error('Quickbase table ' + tableId + ' is missing fields: ' + missing.join(', '));
    e.code = 'CONFIG';
    throw e;
  }
  maps.set(tableId, map);
  return map;
}

// Create or update records. rows: [{ fid: value, ... }], include 3 (Record ID) to update.
// Success is judged by the returned record IDs, never by the processed count.
export async function save(tableId, rows) {
  if (!rows.length) return [];
  const data = rows.map((values) => {
    const row = {};
    for (const [fid, value] of Object.entries(values)) row[fid] = { value };
    return row;
  });
  const res = await qb('POST', '/records', { to: tableId, data, fieldsToReturn: [3] });
  const meta = (res && res.metadata) || {};
  const ids = [...(meta.createdRecordIds || []), ...(meta.updatedRecordIds || []), ...(meta.unchangedRecordIds || [])];
  if (ids.length < rows.length) {
    const e = new Error('Quickbase did not save every record: ' + JSON.stringify(meta.lineErrors || meta).slice(0, 400));
    e.code = 'QB';
    throw e;
  }
  return ids;
}

// Create or update one record in Section 3 Reports. Returns the record ID.
export async function upsert(values, rid) {
  const ids = await save(REPORTS_TABLE, [rid ? { ...values, 3: rid } : values]);
  return ids[0];
}

// Query records. Returns plain objects keyed by field ID.
export async function query(tableId, where, select) {
  const out = [];
  let skip = 0;
  for (;;) {
    const res = await qb('POST', '/records/query', { from: tableId, where, select, options: { skip, top: 1000 } });
    for (const rec of res.data || []) {
      const o = {};
      for (const [fid, cell] of Object.entries(rec)) o[fid] = cell && cell.value;
      out.push(o);
    }
    const m = res.metadata || {};
    skip += (res.data || []).length;
    if (!(res.data || []).length || skip >= (m.totalRecords || 0)) break;
  }
  return out;
}
