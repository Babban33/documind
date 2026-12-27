import type { ExtractedRow, ExtractedTable } from '../shared/domain/extraction';
import type { ExtractionContext } from './extractor';
import { describeColumns, findRegion, type Grid, sendPart, withoutCells } from './grid';

const rowsInPart = 500;

export interface FoundTable extends Pick<ExtractedTable, 'name' | 'location' | 'confirmed'> {
  grid: Grid;
  /** The place and the exact text of each row in the document. */
  sources: Pick<ExtractedRow, 'sourceRow' | 'excerpt'>[];
}

/** Sends a table from the text of a document. Layouts that only look like tables are left out. */
export async function emitTable(
  { grid, sources, ...table }: FoundTable,
  progress: number,
  context: ExtractionContext,
): Promise<void> {
  const region = findRegion(grid);
  if (!region || region.lastColumn === region.firstColumn) return;
  // Without column names, one row is only a line of text.
  if (region.rows.length < (region.headerRow === undefined ? 2 : 1)) return;

  const columns = describeColumns(grid, region);
  await sendPart(context, {
    progress,
    table: {
      ...table,
      columns: columns.map(withoutCells),
    },
  });
  for (let start = 0; start < region.rows.length; start += rowsInPart) {
    const rows = region.rows.slice(start, start + rowsInPart).map((row, offset): ExtractedRow => ({
      sourceRow: null,
      ...sources[row],
      cells: columns.map(({ cells }) => cells[start + offset] ?? null),
    }));
    await sendPart(context, { progress, rows });
  }
}
