// One list of tables and fields, used by the Quickbase setup script and by the app.
// The app finds fields by LABEL at run time. Do not rename these labels in Quickbase
// without changing them here.

export const QB_REALM = process.env.QB_REALM || 'byrdsonservices.quickbase.com';
export const REPORTS_TABLE = process.env.QB_TABLE_ID || 'bwiriq29p'; // Section 3 Reports
export const DOCS_TABLE = 'bwirm9zew'; // Section 3 Quarter Documents
export const CASES_TABLE = 'bwirnaerh'; // Section 3 Case Progress
export const CANOPY_TABLE = 'buskqh3ge'; // Canopy - Construction (read only)
export const CANOPY = { caseId: 7, status: 23, scope: 52, goal: 144, goalUpdated: 145 };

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

// Staff checklist for each quarter. "kind" decides the button the staff app shows.
export const CHECKLIST = [
  { item: 'Supporting Documents (merged)', title: 'Subcontractors Supporting Documents_Section 3 Autocertifications and Working Hours', kind: 'merge' },
  { item: 'PRDOH Quarterly Report', title: 'PRDOH Quarterly Report', kind: 'upload' },
  { item: 'Case Progress', title: 'Case Progress', kind: 'cases' },
  { item: 'Evidencia de Asistencia a la Capacitacion Mandatoria', title: 'Evidencia de Asistencia a la Capacitacion Mandatoria', kind: 'upload' },
  { item: 'Minuta Reunion de Reporte Trimestral', title: 'Minuta Reunion de Reporte Trimestral', kind: 'upload' },
];

export const DOC_FIELDS = {
  year: { label: 'Year' },
  quarter: { label: 'Quarter' },
  item: { label: 'Checklist Item' },
  fileName: { label: 'File Name' },
  link: { label: 'Drive Link' },
  fileId: { label: 'Drive File ID' },
  by: { label: 'Uploaded By' },
  removed: { label: 'Removed' },
};

export const CASE_FIELDS = {
  year: { label: 'Year' },
  quarter: { label: 'Quarter' },
  caseId: { label: 'Case ID' },
  scope: { label: 'Scope Type' },
  goal: { label: 'Current Milestone Goal' },
  photoLink: { label: 'Photo Link' },
  photoId: { label: 'Photo File ID' },
  source: { label: 'Source' },
  removed: { label: 'Removed' },
  by: { label: 'Updated By' },
};
