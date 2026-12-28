import { eq } from 'drizzle-orm';
import { DataTables } from '../../../src/core/analysis/data-tables';
import { dataRows, dataTables, documentVersions } from '../../../src/core/db/schema';
import type { CellValue, TableColumn } from '../../../src/shared/domain/documents';
import type { SourceLocation } from '../../../src/shared/domain/location';
import { setUpSearch } from './search-set-up';

export const textColumn = (name: string): TableColumn => ({ name, type: 'text' });
export const numberColumn = (name: string, unit?: string): TableColumn => ({
  name,
  type: 'number',
  ...(unit ? { unit } : {}),
});

/** A library to which a test can add tables without files. */
export function setUpTables<
  Set extends Pick<ReturnType<typeof setUpSearch>, 'db' | 'library' | 'add'>,
>(set: Set) {
  const { db, library, add } = set;
  const tables = new DataTables(db, library);
  const addTable = (
    columns: TableColumn[],
    rows: CellValue[][],
    { confirmed = true, name = 'Sales', documentName = 'sales.xlsx', documentId = 0 } = {},
  ) => {
    const owner = documentId || add({ name: documentName, pages: ['Text'] });
    const { versionId } = db
      .select({ versionId: documentVersions.id })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, owner))
      .get() ?? { versionId: 0 };
    const location: SourceLocation = { kind: 'cells', sheet: 'S', range: 'B1:D9' };
    const { tableId } = db
      .insert(dataTables)
      .values({
        versionId,
        ordinal: 0,
        name,
        location,
        columns,
        rowCount: rows.length,
        confirmed,
      })
      .returning({ tableId: dataTables.id })
      .get();
    for (const [position, cells] of rows.entries()) {
      db.insert(dataRows)
        .values({ tableId, position, sourceRow: position + 2, cells })
        .run();
    }
    return tableId;
  };
  return { ...set, tables, addTable };
}
