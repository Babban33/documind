import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import {
  type Calculation,
  calculationNames,
  calculations,
  type ChartKind,
  chartKinds,
  type ChartRequest,
  filterOperators,
  operatorNames,
  type PeriodLength,
  periodLengths,
  type RowFilter,
  suggestChart,
} from '@shared/domain/chart-request';
import type { TableItem, TableSummary } from '@shared/domain/tables';
import { Button, IconButton } from '../../components/button';
import { Select, TextInput } from '../../components/field';
import { CheckMenu } from '../../components/menu';
import { ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useAvailableModels } from '../chat/chat-queries';
import { Surface } from '../content/surface';
import { chartMessages } from './chart-messages';
import { useChart } from './table-queries';

const kindNames: Record<ChartKind, string> = {
  bar: 'Bars',
  line: 'Line',
  area: 'Area',
  pie: 'Pie',
  scatter: 'Points',
  histogram: 'Distribution',
};

const periodNames: Record<PeriodLength, string> = {
  month: 'Months',
  quarter: 'Quarters',
  year: 'Years',
};

interface TableChartProps {
  table: TableItem;
  summary: TableSummary;
}

/** Draws a chart of a table. The person or the model chooses what, and code calculates it. */
export function TableChart({ table, summary }: TableChartProps) {
  const [chart, setChart] = useState<ChartRequest | undefined>(() => suggestChart(table, summary));
  const { data: models } = useAvailableModels();
  if (!chart) {
    return <p className="text-text-muted">This table has no values that a chart could show.</p>;
  }
  return (
    <div className="flex flex-col gap-5">
      {models?.llm && <Description table={table} onChart={setChart} />}
      <Choices table={table} summary={summary} chart={chart} onChange={setChart} />
      <Result table={table} chart={chart} />
    </div>
  );
}

function Description({
  table,
  onChart,
}: {
  table: TableItem;
  onChart: (chart: ChartRequest) => void;
}) {
  const [text, setText] = useState('');
  const id = useId();
  const interpret = useMutation({
    mutationFn: () => request('tables.interpret', { tableId: table.id, text: text.trim() }),
    onSuccess: onChart,
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) interpret.mutate();
      }}
    >
      <div>
        <label htmlFor={id} className="font-medium">
          Describe the chart
        </label>
        <div className="mt-1 flex max-w-2xl gap-2">
          <TextInput
            id={id}
            value={text}
            maxLength={500}
            placeholder="For example, the average price of each region"
            onChange={(event) => setText(event.target.value)}
            className="grow"
          />
          <Button type="submit" disabled={interpret.isPending || !text.trim()}>
            {interpret.isPending ? 'Choosing columns' : 'Draw'}
          </Button>
        </div>
      </div>
      {interpret.error && <ErrorState error={interpret.error} />}
    </form>
  );
}

function Choice({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-text-muted">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

interface ChoicesProps extends TableChartProps {
  chart: ChartRequest;
  onChange: (chart: ChartRequest) => void;
}

function Choices({ table, summary, chart, onChange }: ChoicesProps) {
  const { columns } = table;
  const { kind, labels, values, split, calculation } = chart;
  const set = (change: Partial<ChartRequest>) => onChange({ ...chart, ...change });
  const all = columns.map(({ name }, index) => ({ name, index }));
  const numbers = all.filter(({ index }) => columns[index]?.type === 'number');
  const isPlain = kind === 'scatter' || kind === 'histogram';
  const isWide = labels === 'columns';
  const hasDates =
    !isPlain &&
    typeof labels === 'number' &&
    (labels === summary.periodColumn || columns[labels]?.type === 'date');
  const [onlyValue] = values;

  const changeKind = (next: ChartKind) => {
    const isNumber = typeof labels === 'number' && columns[labels]?.type === 'number';
    const other = numbers.find(({ index }) => index !== onlyValue)?.index ?? null;
    const suggested = suggestChart(table, summary)?.labels ?? all[0]?.index ?? null;
    const value = isWide ? [] : values;
    if (next === 'histogram' || next === 'scatter') {
      set({
        kind: next,
        labels: next === 'histogram' ? null : isNumber ? labels : other,
        values: (value.length > 0 ? value : numbers.map(({ index }) => index)).slice(0, 1),
        split: null,
      });
    } else {
      set({
        kind: next,
        labels: labels === null || kind === 'scatter' ? suggested : labels,
        ...(next === 'pie' ? { split: null, values: isWide ? values : values.slice(0, 1) } : {}),
      });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Choice label="Type">
          {(id) => (
            <Select
              id={id}
              value={kind}
              onChange={({ target }) => changeKind(target.value as ChartKind)}
            >
              {chartKinds.map((name) => (
                <option key={name} value={name}>
                  {kindNames[name]}
                </option>
              ))}
            </Select>
          )}
        </Choice>
        {isPlain || kind === 'pie' ? (
          <Choice label="Values">
            {(id) => (
              <Select
                id={id}
                value={isWide ? 'columns' : (onlyValue ?? '')}
                onChange={({ target: { value } }) =>
                  set({
                    values: value === '' ? [] : [Number(value)],
                    ...(isWide ? { labels: all[0]?.index ?? null } : {}),
                  })
                }
              >
                {isWide && <option value="columns">{formatNumber(values.length)} columns</option>}
                {!isPlain && <option value="">Number of rows</option>}
                {numbers.map(({ name, index }) => (
                  <option key={index} value={index}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </Choice>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-text-muted" aria-hidden>
              Values
            </span>
            <CheckMenu
              label="Values"
              empty="Number of rows"
              options={numbers.map(({ name, index }) => ({ id: index, label: name }))}
              selected={values}
              onChange={(chosen) =>
                set({
                  values: chosen,
                  ...(isWide && chosen.length === 0 ? { labels: all[0]?.index ?? null } : {}),
                })
              }
            />
          </div>
        )}
        {kind !== 'histogram' && (
          <Choice label={kind === 'scatter' ? 'Compared with' : 'For each'}>
            {(id) => (
              <Select
                id={id}
                value={labels ?? ''}
                onChange={({ target: { value } }) =>
                  value === 'columns'
                    ? set({
                        labels: 'columns',
                        values:
                          summary.periodColumns.length > 1
                            ? summary.periodColumns.slice(0, 30)
                            : numbers.map(({ index }) => index).slice(0, 30),
                      })
                    : set({
                        labels: Number(value),
                        ...(isWide ? { values: values.slice(-1) } : {}),
                      })
                }
              >
                {labels === null && <option value="">Choose a column</option>}
                {(kind === 'scatter' ? numbers : all).map(({ name, index }) => (
                  <option key={index} value={index}>
                    {name}
                  </option>
                ))}
                {kind !== 'scatter' && numbers.length > 1 && (
                  <option value="columns">Column with numbers</option>
                )}
              </Select>
            )}
          </Choice>
        )}
        {hasDates && (
          <Choice label="Period">
            {(id) => (
              <Select
                id={id}
                value={chart.period ?? ''}
                onChange={({ target: { value } }) =>
                  set({ period: value === '' ? null : (value as PeriodLength) })
                }
              >
                <option value="">Automatic</option>
                {periodLengths.map((name) => (
                  <option key={name} value={name}>
                    {periodNames[name]}
                  </option>
                ))}
              </Select>
            )}
          </Choice>
        )}
        {!isPlain && values.length > 0 && (
          <Choice label="Calculation">
            {(id) => (
              <Select
                id={id}
                value={calculation}
                onChange={({ target }) => set({ calculation: target.value as Calculation })}
              >
                {calculations.map((name) => (
                  <option key={name} value={name}>
                    {name === 'count' ? 'Number of values' : calculationNames[name]}
                  </option>
                ))}
              </Select>
            )}
          </Choice>
        )}
        {kind !== 'histogram' && kind !== 'pie' && (isWide || values.length < 2) && (
          <Choice label="Divided by">
            {(id) => (
              <Select
                id={id}
                value={split ?? ''}
                onChange={({ target: { value } }) =>
                  set({ split: value === '' ? null : Number(value) })
                }
              >
                <option value="">Nothing</option>
                {all
                  .filter(({ index }) => index !== labels && !values.includes(index))
                  .map(({ name, index }) => (
                    <option key={index} value={index}>
                      {name}
                    </option>
                  ))}
              </Select>
            )}
          </Choice>
        )}
      </div>
      <Conditions table={table} filters={chart.filters} onChange={(filters) => set({ filters })} />
    </div>
  );
}

interface ConditionsProps {
  table: TableItem;
  filters: RowFilter[];
  onChange: (filters: RowFilter[]) => void;
}

function Conditions({ table, filters, onChange }: ConditionsProps) {
  const change = (at: number, part: Partial<RowFilter>) =>
    onChange(filters.map((filter, index) => (index === at ? { ...filter, ...part } : filter)));
  return (
    <div className="flex flex-col items-start gap-2">
      {filters.map(({ column, operator, value }, index) => (
        <div
          key={index}
          role="group"
          aria-label={`Condition ${index + 1}`}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-text-muted">{index === 0 ? 'Only rows where' : 'and'}</span>
          <Select
            aria-label="Column"
            value={column}
            onChange={({ target }) => change(index, { column: Number(target.value) })}
          >
            {table.columns.map(({ name }, at) => (
              <option key={at} value={at}>
                {name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Comparison"
            value={operator}
            onChange={({ target }) =>
              change(index, { operator: target.value as RowFilter['operator'] })
            }
          >
            {filterOperators.map((name) => (
              <option key={name} value={name}>
                {operatorNames[name]}
              </option>
            ))}
          </Select>
          <TextInput
            // Calculates again after the value is complete, not with each letter.
            key={value}
            aria-label="Value"
            defaultValue={value}
            maxLength={200}
            placeholder="Value"
            onBlur={({ target }) => {
              if (target.value.trim() !== value) change(index, { value: target.value.trim() });
            }}
            onKeyDown={({ key, currentTarget }) => {
              if (key === 'Enter') currentTarget.blur();
            }}
          />
          <IconButton
            label="Remove condition"
            onClick={() => onChange(filters.filter((_, at) => at !== index))}
          >
            <X size={16} aria-hidden />
          </IconButton>
        </div>
      ))}
      {filters.length < 10 && (
        <Button
          variant="quiet"
          className="-ml-3"
          onClick={() => onChange([...filters, { column: 0, operator: 'is', value: '' }])}
        >
          Add condition
        </Button>
      )}
    </div>
  );
}

function Result({ table, chart }: { table: TableItem; chart: ChartRequest }) {
  const complete = { ...chart, filters: chart.filters.filter(({ value }) => value !== '') };
  const { data, error } = useChart(table.id, complete);
  const messages = useMemo(() => data && chartMessages(data, table), [data, table]);
  if (error) return <ErrorState error={error} />;
  if (!data) return <LoadingState label="Calculating" />;
  const rows = data.rowCount === 1 ? '1 row' : `${formatNumber(data.rowCount)} rows`;
  return (
    <div className="flex flex-col gap-3">
      <Surface messages={messages} />
      <p className="max-w-prose text-text-muted">
        {[`Calculated from ${rows}.`, ...data.notes].join(' ')}
      </p>
    </div>
  );
}
