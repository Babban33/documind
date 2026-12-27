import type { ReactNode } from 'react';
import type { CellValue, TableColumn } from '@shared/domain/documents';
import {
  type CellReference,
  type ColumnSummary,
  isIdentifier,
  type TableItem,
  type TableSummary,
} from '@shared/domain/tables';
import { type Column, Table } from '../../components/table';
import { formatCell, formatNumber, formatRounded, formatValue } from '../../lib/format';
import { useOpenSource } from './use-open-source';

interface TableStatisticsProps {
  table: TableItem;
  summary: TableSummary;
}

interface Entry extends ColumnSummary {
  index: number;
  column: TableColumn;
}

/** Describes every column. The columns with numbers come first. */
export function TableStatistics({ table, summary }: TableStatisticsProps) {
  const { openRow, openColumn } = useOpenSource(table);
  const entries = table.columns.flatMap((column, index): Entry[] => {
    const found = summary.columns[index];
    return found ? [{ ...found, index, column }] : [];
  });
  const link = ({ value, row }: CellReference, { index, column }: Entry) => (
    <button
      type="button"
      title="Show this cell in the document"
      onClick={() => openRow(row, index)}
      className="underline decoration-border-strong underline-offset-2 hover:decoration-current"
    >
      {formatValue(value, column)}
    </button>
  );
  const name: Column<Entry> = {
    header: 'Column',
    cell: ({ column, index }) => (
      <button
        type="button"
        title="Show this column in the document"
        onClick={() => openColumn(index)}
        className="rounded-sm text-left font-medium underline-offset-2 hover:underline"
      >
        {column.name}
      </button>
    ),
  };
  const count = (of: (entry: Entry) => ReactNode, header: string): Column<Entry> => ({
    header,
    cell: of,
    align: 'right',
  });
  const number = (
    header: string,
    of: (values: NumberValues) => number | null,
    format = formatRounded,
  ) =>
    count((entry) => {
      // Order numbers and years have a lowest and a highest value, but no useful average.
      const isUseful = entry.values?.kind === 'number' && !isIdentifier(entry.column);
      const value = isUseful ? of(entry.values as NumberValues) : null;
      return typeof value === 'number' ? formatValue(value, entry.column, format) : (value ?? '');
    }, header);
  type NumberValues = Extract<ColumnSummary['values'], { kind: 'number' }>;
  const extreme = (header: string, key: 'minimum' | 'maximum') =>
    count(
      (entry) =>
        entry.values && key in entry.values
          ? link((entry.values as Record<typeof key, CellReference>)[key], entry)
          : null,
      header,
    );
  const gaps: Column<Entry>[] = [
    count(({ values }) => formatNumber(values?.count ?? 0), 'Values'),
    count(({ blank }) => formatNumber(blank), 'Empty'),
  ];

  const numbers = entries.filter(({ values }) => values?.kind === 'number');
  const dates = entries.filter(({ values }) => values?.kind === 'date');
  const texts = entries.filter(
    ({ values }) => values?.kind === 'text' || values?.kind === 'boolean',
  );
  const mixed = entries.filter(({ column }) => column.hasMixedUnits);
  const others = entries.filter(({ other }) => other > 0);
  const { totalRows } = summary;

  return (
    <div className="flex flex-col gap-6">
      {numbers.length > 0 && (
        <Section title="Numbers">
          <Table
            caption="Numbers"
            rowKey={({ index }) => index}
            rows={numbers}
            columns={[
              name,
              number('Total', ({ sum }) => sum, formatNumber),
              number('Average', ({ average }) => average),
              number('Median', ({ median }) => median),
              extreme('Lowest', 'minimum'),
              extreme('Highest', 'maximum'),
              number('Spread', ({ deviation }) => deviation),
              ...gaps,
            ]}
          />
          <p className="max-w-prose text-text-muted">
            The spread is the standard deviation: how far the values usually are from the average.
          </p>
        </Section>
      )}
      {dates.length > 0 && (
        <Section title="Dates">
          <Table
            caption="Dates"
            rowKey={({ index }) => index}
            rows={dates}
            columns={[name, extreme('First', 'minimum'), extreme('Last', 'maximum'), ...gaps]}
          />
        </Section>
      )}
      {texts.length > 0 && (
        <Section title="Text">
          <Table
            caption="Text"
            rowKey={({ index }) => index}
            rows={texts}
            columns={[
              name,
              count(
                ({ values }) =>
                  values && 'distinct' in values ? formatNumber(values.distinct) : null,
                'Different values',
              ),
              {
                header: 'Most frequent',
                cell: ({ values }) =>
                  values && 'frequent' in values ? describeFrequent(values.frequent) : null,
              },
              ...gaps,
            ]}
          />
        </Section>
      )}
      <Notes
        lines={[
          totalRows.length === 1 &&
            'One row with totals is left out, so that nothing counts twice.',
          totalRows.length > 1 &&
            `${formatNumber(totalRows.length)} rows with totals are left out, so that nothing counts twice.`,
          ...mixed.map(
            ({ column }) => `"${column.name}" mixes different units, so it has no statistics.`,
          ),
          ...others.map(({ column, other }) =>
            other === 1
              ? `One value in "${column.name}" has another type and is left out.`
              : `${formatNumber(other)} values in "${column.name}" have another type and are left out.`,
          ),
        ]}
      />
    </div>
  );
}

function describeFrequent(frequent: { value: CellValue; count: number }[]): string {
  // Values that are all different say nothing about the column.
  if (frequent.every(({ count }) => count === 1)) return 'All are different';
  return frequent
    .slice(0, 3)
    .map(({ value, count }) => `${formatCell(value)} (${formatNumber(count)})`)
    .join(', ');
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Notes({ lines }: { lines: (string | false)[] }) {
  const shown = lines.filter((line) => line !== false);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-text-muted">
      {shown.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
