import { type ReactNode, useState } from 'react';
import type { ComponentProps } from '@shared/a2ui';
import type { CellValue } from '@shared/domain/documents';
import type { Source } from '@shared/domain/source';
import { Button } from '../../components/button';
import { type Column, Table } from '../../components/table';
import { formatCell, formatNumber } from '../../lib/format';
import { ChartCanvas } from './chart-canvas';
import { chartTable } from './chart-table';
import { CitationMark, SourceLink } from './source-link';

interface FigureProps {
  title: string;
  source?: Source | undefined;
  action?: ReactNode;
  children: ReactNode;
}

function Figure({ title, source, action, children }: FigureProps) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="flex min-h-8 items-center justify-between gap-4 font-medium">
        {title}
        {action}
      </figcaption>
      {children}
      {source && <SourceLink source={source} />}
    </figure>
  );
}

export function EvidenceCard({
  source,
  number,
  lowConfidence,
  isOutdated,
}: ComponentProps<'EvidenceCard'>) {
  return (
    <article className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface px-4 py-3">
      <div className="flex items-start gap-1.5">
        {number !== undefined && <CitationMark number={number} source={source} />}
        <SourceLink source={source} />
      </div>
      <blockquote className="max-w-prose whitespace-pre-wrap">
        <mark className="box-decoration-clone px-0.5">{source.excerpt}</mark>
      </blockquote>
      {lowConfidence && (
        <p className="text-warning">
          Text recognition was unsure here. Compare it with the original image.
        </p>
      )}
      {isOutdated && (
        <p className="text-warning">
          This text is from version {source.versionNumber}. The document has changed since then.
        </p>
      )}
    </article>
  );
}

function DataRows({ title, columns, rows }: Omit<ComponentProps<'DataTable'>, 'source'>) {
  const tableColumns = columns.map(
    ({ name, type }, column): Column<{ cells: CellValue[]; position: number }> => ({
      header: name,
      cell: ({ cells }) => formatCell(cells[column]),
      ...(type === 'number' ? { align: 'right' as const } : {}),
    }),
  );
  return (
    <Table
      caption={title}
      columns={tableColumns}
      rows={rows.map((cells, position) => ({ cells, position }))}
      rowKey={({ position }) => position}
    />
  );
}

export function DataTable({ source, ...table }: ComponentProps<'DataTable'>) {
  return (
    <Figure title={table.title} source={source}>
      <DataRows {...table} />
    </Figure>
  );
}

export function Comparison({ title, subjects, rows }: ComponentProps<'Comparison'>) {
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    { header: 'Aspect', cell: ({ aspect }) => <span className="font-medium">{aspect}</span> },
    ...subjects.map((subject, index) => ({
      header: subject,
      cell: ({ findings }: Row) => {
        const finding = findings[index];
        if (!finding) return <span className="text-text-muted">Not found</span>;
        return (
          <div className="flex max-w-prose flex-col items-start gap-1">
            {finding.text}
            <SourceLink source={finding.source} />
          </div>
        );
      },
    })),
  ];
  return (
    <Figure title={title}>
      <Table caption={title} columns={columns} rows={rows} rowKey={({ aspect }) => aspect} />
    </Figure>
  );
}

export function Statistic({ label, value, unit, source }: ComponentProps<'Statistic'>) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <p className="text-text-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">
        {typeof value === 'number' ? formatNumber(value) : value}
        {unit && <span className="text-base font-normal"> {unit}</span>}
      </p>
      {source && <SourceLink source={source} />}
    </div>
  );
}

export function Chart({ source, ...chart }: ComponentProps<'Chart'>) {
  const [showsData, setShowsData] = useState(false);
  return (
    <Figure
      title={chart.title}
      source={source}
      action={
        <Button variant="quiet" onClick={() => setShowsData(!showsData)}>
          {showsData ? 'Show chart' : 'Show data'}
        </Button>
      }
    >
      {showsData ? (
        <DataRows title={chart.title} {...chartTable(chart)} />
      ) : (
        <ChartCanvas chart={chart} />
      )}
    </Figure>
  );
}
