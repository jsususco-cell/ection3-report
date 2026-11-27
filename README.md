# Section 3 and M/WBE quarterly report form

Public form for Byrdson Services contractors. Replaces the Jotform. Each submission becomes one record in the Quickbase table "Section 3 Reports", with the PDFs attached.

## How it works

1. The contractor fills in the form (Spanish or English).
2. The browser uploads the PDFs straight to private Vercel Blob storage.
3. `api/submit.js` creates the Quickbase record, moves each PDF into its file field, then deletes it from Blob storage.

The Quickbase token lives only in Vercel environment variables. The public never touches Quickbase.

## Vercel settings

| Setting | Value |
|---|---|
| Storage | A **private** Blob store connected to this project (adds `BLOB_READ_WRITE_TOKEN`) |
| `QB_REALM` | `byrdsonservices.quickbase.com` |
| `QB_USER_TOKEN` | Quickbase user token with add, modify and view on the table |
| `QB_TABLE_ID` | ID of the "Section 3 Reports" table |

Redeploy after changing environment variables.

## Quickbase table

`lib/schema.js` is the one list of fields. The app finds fields by label, so do not rename them in Quickbase without changing that file.

To create the table (safe to re-run, it only adds what is missing):

```
QB_REALM=byrdsonservices.quickbase.com QB_USER_TOKEN=... QB_APP_ID=buskqh26r npm run setup:quickbase
```

## Personal links

`/?n=Contractor%20Name&v=<vendor record id>&c=<link code>` prefills the contractor name and stores the vendor record ID and code on the report, so it can be matched to the vendor in Quickbase. Add `&lang=en` to open in English.

## Limits

- PDF only, up to 100 MB per file.
- Files over 24 MB are too large to attach to Quickbase through its API. They stay in private Blob storage and the record's "File Notes" field says so.
