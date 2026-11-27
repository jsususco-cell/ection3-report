// One-time setup: creates the "Section 3 Reports" table in Quickbase and prints its ID.
// Safe to run again: it reuses the table if it exists and only adds missing fields.
//
//   QB_REALM=byrdsonservices.quickbase.com QB_USER_TOKEN=... QB_APP_ID=buskqh26r npm run setup:quickbase
//
import { TABLE_NAME, FIELDS } from '../lib/schema.js';

const { QB_USER_TOKEN, QB_APP_ID } = process.env;
const QB_REALM = process.env.QB_REALM || 'byrdsonservices.quickbase.com';
if (!QB_REALM || !QB_USER_TOKEN || !QB_APP_ID) {
  console.error('Set QB_REALM, QB_USER_TOKEN and QB_APP_ID first.');
  process.exit(1);
}

async function qb(method, path, body) {
  const r = await fetch('https://api.quickbase.com/v1' + path, {
    method,
    headers: {
      'QB-Realm-Hostname': QB_REALM,
      Authorization: 'QB-USER-TOKEN ' + QB_USER_TOKEN,
      'Content-Type': 'application/json',
      'User-Agent': 'byrdson-section3-setup',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

const tables = await qb('GET', '/tables?appId=' + QB_APP_ID);
let table = tables.find((t) => t.name.trim().toLowerCase() === TABLE_NAME.toLowerCase());
if (table) {
  console.log('Table already exists:', table.id);
} else {
  table = await qb('POST', '/tables?appId=' + QB_APP_ID, {
    name: TABLE_NAME,
    singleRecordName: 'Section 3 Report',
    pluralRecordName: 'Section 3 Reports',
    description: 'Quarterly Section 3 and M/WBE compliance reports submitted by contractors through the Vercel form.',
  });
  console.log('Created table:', table.id);
}

const existing = await qb('GET', '/fields?tableId=' + table.id);
const have = new Set(existing.map((f) => f.label.trim().toLowerCase()));
for (const def of Object.values(FIELDS)) {
  if (have.has(def.label.toLowerCase())) continue;
  const multi = def.fieldType === 'text-multi-line';
  const body = { label: def.label, fieldType: multi ? 'text' : def.fieldType };
  if (multi) body.properties = { numLines: 6 };
  if (def.choices) body.properties = { choices: def.choices };
  if (def.fieldType === 'numeric') body.properties = { decimalPlaces: 0 };
  const f = await qb('POST', '/fields?tableId=' + table.id, body);
  console.log('  added field', f.id, def.label);
}

console.log('\nDone. Set this in Vercel:  QB_TABLE_ID=' + table.id);
