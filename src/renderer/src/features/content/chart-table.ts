import type { ComponentProps } from '@shared/a2ui';
import { formatNumber } from '../../lib/format';

/** The values of a chart as a table, for people who cannot use the picture. */
export function chartTable({
  data,
  xLabel = 'Name',
  yLabel = 'Value',
}: ComponentProps<'Chart'>): Pick<ComponentProps<'DataTable'>, 'columns' | 'rows'> {
  switch (data.kind) {
    case 'pie':
      return {
        columns: [
          { name: xLabel, type: 'text' },
          { name: yLabel, type: 'number' },
        ],
        rows: data.slices.map(({ name, value }) => [name, value]),
      };
    case 'scatter':
      return {
        columns: [
          { name: 'Series', type: 'text' },
          { name: xLabel, type: 'number' },
          { name: yLabel, type: 'number' },
        ],
        rows: data.series.flatMap(({ name, points }) => points.map(([x, y]) => [name, x, y])),
      };
    case 'histogram':
      return {
        columns: [
          { name: xLabel, type: 'text' },
          { name: 'Count', type: 'number' },
        ],
        rows: data.bins.map(({ from, to, count }) => [binLabel(from, to), count]),
      };
    default:
      return {
        columns: [
          { name: xLabel, type: 'text' },
          ...data.series.map(({ name }) => ({ name, type: 'number' as const })),
        ],
        rows: data.labels.map((label, index) => [
          label,
          ...data.series.map(({ values }) => values[index] ?? null),
        ]),
      };
  }
}

export const binLabel = (from: number, to: number) =>
  `${formatNumber(from)} to ${formatNumber(to)}`;
