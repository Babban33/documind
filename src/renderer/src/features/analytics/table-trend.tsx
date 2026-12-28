import { useMemo, useState } from 'react';
import type {
  TableItem,
  TableSummary,
  Trend,
  TrendPeriod,
  TrendRequest,
} from '@shared/domain/tables';
import { Select } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { type Column, Table } from '../../components/table';
import {
  formatCell,
  formatNumber,
  formatPercent,
  formatRounded,
  formatValue,
} from '../../lib/format';
import { Surface } from '../content/surface';
import { chartMessages } from './chart-messages';
import { useOpenSource } from './use-open-source';
import { useTableRows, useTrend } from './table-queries';

interface TableTrendProps {
  table: TableItem;
  summary: TableSummary;
}

/** Shows how values develop over the periods in the rows or in the columns of a table. */
export function TableTrend({ table, summary }: TableTrendProps) {
  return summary.periodColumn === null ? (
    <TrendOfColumns table={table} />
  ) : (
    <TrendOfRows table={table} summary={summary} />
  );
}

function TrendOfRows({ table, summary }: TableTrendProps) {
  const choices = table.columns.flatMap(({ name }, index) =>
    index !== summary.periodColumn && summary.columns[index]?.values?.kind === 'number'
      ? [{ name, index }]
      : [],
  );
  const [column, setColumn] = useState(
    // Totals are more interesting than numbers that only name something.
    () =>
      choices.find(({ index }) => {
        const values = summary.columns[index]?.values;
        return values?.kind === 'number' && values.sum !== null;
      })?.index ??
      choices[0]?.index ??
      0,
  );
  const [combine, setCombine] = useState<'sum' | 'average'>('sum');
  if (choices.length === 0) {
    return <p className="text-text-muted">This table has no numbers to follow over time.</p>;
  }
  return (
    <Result table={table} trend={{ by: 'rows', column, combine }} onCombine={setCombine}>
      <Select
        aria-label="Values"
        value={column}
        onChange={(event) => setColumn(Number(event.target.value))}
      >
        {choices.map(({ name, index }) => (
          <option key={index} value={index}>
            {name}
          </option>
        ))}
      </Select>
    </Result>
  );
}

/** A list with more rows than this cannot be used to choose from. */
const mostChoices = 100;

function TrendOfColumns({ table }: { table: TableItem }) {
  const [row, setRow] = useState<number | null>(null);
  const { rowAt } = useTableRows(table.id, 0, Math.min(table.rowCount, mostChoices) - 1);
  const names = Array.from({ length: Math.min(table.rowCount, mostChoices) }, (_, index) => {
    const cells = rowAt(index)?.cells ?? [];
    const name = cells.find((_, column) => table.columns[column]?.type !== 'number') ?? null;
    return { index, name: formatCell(name) };
  }).filter(({ name }) => name !== '');
  return (
    <Result table={table} trend={{ by: 'columns', row }}>
      <Select
        aria-label="Values"
        value={row ?? ''}
        onChange={(event) => setRow(event.target.value === '' ? null : Number(event.target.value))}
      >
        <option value="">All rows</option>
        {names.map(({ index, name }) => (
          <option key={index} value={index}>
            {name}
          </option>
        ))}
      </Select>
    </Result>
  );
}

interface ResultProps {
  table: TableItem;
  trend: TrendRequest;
  onCombine?: (combine: 'sum' | 'average') => void;
  children: React.ReactNode;
}

function Result({ table, trend, onCombine, children }: ResultProps) {
  const { data, error } = useTrend(table.id, trend);
  const isGrouped = data?.periods.some(({ count }) => count > 1) ?? false;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {children}
        {onCombine && isGrouped && data?.unit !== '%' && (
          <Select
            aria-label="Several values of one period"
            value={trend.by === 'rows' ? trend.combine : 'sum'}
            onChange={(event) => onCombine(event.target.value === 'average' ? 'average' : 'sum')}
          >
            <option value="sum">Total of each {data?.period}</option>
            <option value="average">Average of each {data?.period}</option>
          </Select>
        )}
      </div>
      {error && <ErrorState error={error} />}
      {!data && !error && <LoadingState label="Calculating" />}
      {data && !error && <Periods table={table} trend={data} />}
    </div>
  );
}

/** A line with more points than this shows no more than a smaller one. */
const mostPoints = 400;

function Periods({ table, trend }: { table: TableItem; trend: Trend }) {
  const { openRow, openColumn } = useOpenSource(table);
  const messages = useMemo(() => {
    const { periods } = trend;
    const [column = 0, ...others] = new Set(periods.map((period) => period.column));
    const name = others.length === 0 ? (table.columns[column]?.name ?? '') : 'Values';
    const yLabel = trend.unit ? `${name} (${trend.unit})` : name;
    const data = {
      kind: 'line' as const,
      labels: periods.map(({ label }) => label),
      series: [{ name, values: periods.map(({ value: amount }) => amount) }],
    };
    return chartMessages({ title: `${name} for each ${trend.period}`, yLabel, data }, table);
  }, [table, trend]);
  const value = (amount: number, format?: (value: number) => string) =>
    formatValue(
      amount,
      { name: '', type: 'number', ...(trend.unit ? { unit: trend.unit } : {}) },
      format,
    );
  const signed = (amount: number) => (amount > 0 ? `+${value(amount)}` : value(amount));
  const columns: Column<TrendPeriod>[] = [
    { header: 'Period', cell: ({ label }) => <span className="font-medium">{label}</span> },
    {
      header: trend.combined === 'average' ? 'Average' : 'Value',
      align: 'right',
      cell: ({ value: amount, row, column }) => (
        <button
          type="button"
          title={
            row
              ? 'Show the first row of this value in the document'
              : 'Show this column in the document'
          }
          onClick={() => (row ? openRow(row, column) : openColumn(column))}
          className="underline decoration-border-strong underline-offset-2 hover:decoration-current"
        >
          {value(amount)}
        </button>
      ),
    },
    {
      header: 'Change',
      align: 'right',
      cell: ({ change }) => (change === null ? '' : signed(change)),
    },
    {
      header: 'Growth',
      align: 'right',
      cell: ({ growth }) => (growth === null ? '' : formatPercent(growth)),
    },
    { header: 'Rows', align: 'right', cell: ({ count }) => formatNumber(count) },
  ];
  return (
    <>
      <p className="max-w-prose text-base">{describeTrend(trend, value, signed)}</p>
      {trend.periods.length <= mostPoints && <Surface messages={messages} />}
      <Table
        caption="Values for each period"
        columns={columns}
        rows={trend.periods}
        rowKey={({ label }) => label}
      />
      {new Set(trend.periods.map(({ count }) => count)).size > 1 && (
        <p className="text-text-muted">
          The periods have different numbers of rows with values, so compare them with care.
        </p>
      )}
    </>
  );
}

function describeTrend(
  { periods, period, change, growth, averageGrowth, line }: Trend,
  value: (amount: number, format?: (value: number) => string) => string,
  signed: (amount: number) => string,
): string {
  const first = periods[0];
  const last = periods.at(-1);
  if (!first || !last) return '';
  const share = growth === null ? '' : `, ${formatPercent(growth)}`;
  const sentences = [
    `From ${first.label} to ${last.label}, the value went from ${value(first.value)} to ${value(last.value)} (${signed(change)}${share}).`,
  ];
  if (averageGrowth !== null && periods.length > 2) {
    sentences.push(`That is ${formatPercent(averageGrowth)} for each ${period} on average.`);
  }
  if (line) {
    sentences.push(
      line.direction === 'unclear'
        ? 'The values go up and down without a clear direction.'
        : `The values are ${line.direction}, by about ${value(Math.abs(line.slope), formatRounded)} each ${period}.`,
    );
  }
  return sentences.join(' ');
}
