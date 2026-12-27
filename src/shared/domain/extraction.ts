import type { CellValue, TableColumn } from './documents';
import type { SourceLocation, TextBox } from './location';

/** Text of one page, section, sheet block or image. */
export interface ExtractedSegment {
  text: string;
  location: SourceLocation;
  boxes?: TextBox[];
}

export interface ExtractedTable {
  name: string;
  location: SourceLocation;
  columns: TableColumn[];
  /** Whether the rows are certain, as in a spreadsheet, or were guessed from the layout. */
  confirmed: boolean;
}

export interface ExtractedRow {
  /** Number of the row, paragraph or line in the document. */
  sourceRow: number | null;
  /** The text of the row in the document. Sheets do not need it, because their cells have names. */
  excerpt?: string;
  cells: CellValue[];
}

/** A part of the result. Parts arrive in document order. */
export interface ExtractionPart {
  /** From 0 to 1. */
  progress: number;
  segments?: ExtractedSegment[];
  /** Starts a table. The rows that follow belong to it. */
  table?: ExtractedTable;
  rows?: ExtractedRow[];
}

export interface ExtractionResult {
  /** Pages, sheets or similar units. */
  unitCount: number | null;
  /** Pages that look like images and need text recognition. */
  pagesToRecognise: number[];
}
