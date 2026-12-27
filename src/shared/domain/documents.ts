export const documentTypes = [
  'pdf',
  'docx',
  'xlsx',
  'xls',
  'csv',
  'txt',
  'markdown',
  'image',
] as const;
export type DocumentType = (typeof documentTypes)[number];

export const typesByExtension: Record<string, DocumentType> = {
  pdf: 'pdf',
  docx: 'docx',
  xlsx: 'xlsx',
  xls: 'xls',
  csv: 'csv',
  txt: 'txt',
  md: 'markdown',
  markdown: 'markdown',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
};
export const supportedExtensions = Object.keys(typesByExtension);

/** Processing stages in order, followed by the states that end processing early. */
export const documentStatuses = [
  'selected',
  'imported',
  'extracted',
  'chunked',
  'embedded',
  'ready',
  'failed',
  'cancelled',
] as const;
export type DocumentStatus = (typeof documentStatuses)[number];

export const jobStatuses = ['queued', 'running', 'done', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof jobStatuses)[number];

export type CellValue = string | number | boolean | null;
export const columnTypes = ['number', 'date', 'boolean', 'text'] as const;

export interface TableColumn {
  name: string;
  type: (typeof columnTypes)[number];
  /** A currency sign or a percent sign that all numbers in the column share. */
  unit?: string;
}
