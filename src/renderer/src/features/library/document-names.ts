import type { DocumentStatus, DocumentType } from '@shared/domain/documents';

export const typeNames: Record<DocumentType, string> = {
  pdf: 'PDF',
  docx: 'Word',
  xlsx: 'Excel',
  xls: 'Excel 97–2003',
  csv: 'CSV',
  txt: 'Text',
  markdown: 'Markdown',
  image: 'Image',
};

export const statusNames: Record<DocumentStatus, string> = {
  selected: 'Waiting',
  imported: 'Stored',
  extracted: 'Text read',
  chunked: 'Keyword search ready',
  embedded: 'Finishing',
  ready: 'Ready',
  failed: 'Failed',
  cancelled: 'Stopped',
};
