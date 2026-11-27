// One list of fields, used by the Quickbase setup script and by the app.
// The app finds fields by LABEL at run time, so only the table ID is configured.
// Do not rename these labels in Quickbase without changing them here.

export const TABLE_NAME = 'Section 3 Reports';

// Choices must not contain commas (Quickbase splits choice lists on commas).
export const PERIODS = [
  'Periodo 1: Enero - Marzo',
  'Periodo 2: Abril - Junio',
  'Periodo 3: Julio - Septiembre',
  'Periodo 4: Octubre - Diciembre',
];

export const FIELDS = {
  contractor: { label: 'Contractor Name', fieldType: 'text' },
  period: { label: 'Reporting Period', fieldType: 'text-multiple-choice', choices: PERIODS },
  year: { label: 'Reporting Year', fieldType: 'numeric' },
  repName: { label: 'Authorized Representative', fieldType: 'text' },
  phone: { label: 'Phone', fieldType: 'phone' },
  email: { label: 'Email', fieldType: 'email' },
  totalWorkers: { label: 'Total Workers', fieldType: 'numeric' },
  casesWorked: { label: 'Cases Worked', fieldType: 'numeric' },
  certName: { label: 'Certification Signed By', fieldType: 'text' },
  certAccepted: { label: 'Certification Accepted', fieldType: 'checkbox' },
  driveFolder: { label: 'Drive Folder', fieldType: 'url' },
  linkBusiness: { label: 'Section 3 Business Self-Certification', fieldType: 'url' },
  linkWorkers: { label: 'Section 3 Worker Self-Certifications', fieldType: 'url' },
  linkHours: { label: 'Section 3 Hours Report', fieldType: 'url' },
  signature: { label: 'Signature', fieldType: 'url', optional: true },
  filesUploaded: { label: 'Files Uploaded', fieldType: 'text-multi-line', optional: true },
  vendorRid: { label: 'Vendor Record ID (from link)', fieldType: 'numeric' },
  linkCode: { label: 'Link Code (from link)', fieldType: 'text' },
  language: { label: 'Form Language', fieldType: 'text' },
  status: {
    label: 'Review Status',
    fieldType: 'text-multiple-choice',
    choices: ['Pending Review', 'Accepted', 'Returned'],
  },
};
