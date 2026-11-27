import { FIELDS } from './schema.js';

function cfg() {
  const realm = process.env.QB_REALM;
  const token = process.env.QB_USER_TOKEN;
  const tableId = process.env.QB_TABLE_ID;
  const missing = [];
  if (!realm) missing.push('QB_REALM');
  if (!token) missing.push('QB_USER_TOKEN');
  if (!tableId) missing.push('QB_TABLE_ID');
  if (missing.length) {
    const e = new Error('Missing environment variables: ' + missing.join(', '));
    e.code = 'CONFIG';
    throw e;
  }
  return { realm, token, tableId };
}

export async function qb(method, path, body) {
  const { realm, token } = cfg();
  const r = await fetch('https://api.quickbase.com/v1' + path, {
    method,
    headers: {
      'QB-Realm-Hostname': realm,
      Authorization: 'QB-USER-TOKEN ' + token,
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
    throw e;
  }
  return json;
}

let cachedMap = null;

// Map our field keys to Quickbase field IDs by label.
export async function fieldMap() {
  if (cachedMap) return cachedMap;
  const { tableId } = cfg();
  const fields = await qb('GET', '/fields?tableId=' + tableId);
  const byLabel = new Map(fields.map((f) => [f.label.trim().toLowerCase(), f.id]));
  const map = {};
  const missing = [];
  for (const [key, def] of Object.entries(FIELDS)) {
    const id = byLabel.get(def.label.toLowerCase());
    if (id) map[key] = id; else if (!def.optional) missing.push(def.label);
  }
  if (missing.length) {
    const e = new Error('Quickbase table is missing fields: ' + missing.join(', '));
    e.code = 'CONFIG';
    throw e;
  }
  cachedMap = map;
  return map;
}

// Create or update one record. Returns the record ID.
// Success is judged by the returned record IDs, never by the processed count.
export async function upsert(values, rid) {
  const { tableId } = cfg();
  const row = {};
  for (const [fid, value] of Object.entries(values)) row[fid] = { value };
  if (rid) row[3] = { value: rid };
  const res = await qb('POST', '/records', { to: tableId, data: [row], fieldsToReturn: [3] });
  const meta = (res && res.metadata) || {};
  const ids = [...(meta.createdRecordIds || []), ...(meta.updatedRecordIds || []), ...(meta.unchangedRecordIds || [])];
  if (!ids.length) {
    const e = new Error('Quickbase did not save the record: ' + JSON.stringify(meta.lineErrors || meta).slice(0, 400));
    e.code = 'QB';
    throw e;
  }
  return ids[0];
}
