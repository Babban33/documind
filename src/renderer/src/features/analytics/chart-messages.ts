import { buildSurface, chartBlock } from '@shared/a2ui';
import type { TableItem } from '@shared/domain/tables';

/** Shows a calculated chart with a link to its table in the document. */
export function chartMessages(
  chart: Parameters<typeof chartBlock>[0],
  { documentId, documentName, folderPath, versionNumber, location }: TableItem,
) {
  const source = { documentId, documentName, folderPath, versionNumber, location, excerpt: '' };
  return buildSurface('chart', [chartBlock(chart, source)]);
}
