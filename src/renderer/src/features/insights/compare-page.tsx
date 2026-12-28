import { type ReactNode, useMemo, useState } from 'react';
import { buildSurface, chartBlock } from '@shared/a2ui';
import type { Comparison, ComparisonState, DocumentName } from '@shared/domain/insights';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { TextInput } from '../../components/field';
import { Page } from '../../components/page';
import { ErrorState, LoadingState, ProgressBar } from '../../components/states';
import { request } from '../../lib/api';
import { formatCount, formatDateAndTime } from '../../lib/format';
import { useAvailableModels } from '../chat/chat-queries';
import { Surface } from '../content/surface';
import { useLibraryAction } from '../library/library-queries';
import { useComparedFacts, useComparison } from './insight-queries';
import { DocumentLink, SharedTextList } from './shared-text';

const mostAspects = 12;
const longestAspect = 80;

export default function ComparePage() {
  const { route } = useNavigation();
  if (route.area !== 'compare') return null;
  return <CompareView key={route.documentIds.join(' ')} documentIds={route.documentIds} />;
}

function CompareView({ documentIds }: { documentIds: number[] }) {
  const { back } = useNavigation();
  const { data, error } = useComparison(documentIds);
  return (
    <Page title="Compare documents" onBack={back}>
      {error && <ErrorState error={error} />}
      {!data && !error && <LoadingState />}
      {data && (
        <div className="flex flex-col gap-8">
          <ul aria-label="Compared documents" className="flex flex-wrap gap-x-8 gap-y-1">
            {data.documents.map((document) => (
              <li key={document.id} className="min-w-0">
                <DocumentLink document={document} />
              </li>
            ))}
          </ul>
          <WrittenComparison documentIds={documentIds} state={data} />
          <Facts documentIds={documentIds} documents={data.documents} />
        </div>
      )}
    </Page>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** The names of the documents, with their folders if two have the same name. */
function subjectsOf(documents: DocumentName[]): string[] {
  return documents.map(({ name, folderPath }) =>
    documents.filter((other) => other.name === name).length > 1 && folderPath
      ? `${name} in ${folderPath}`
      : name,
  );
}

interface ComparisonTableProps {
  id: string;
  title: string;
  documents: DocumentName[];
  rows: Comparison['rows'];
}

function ComparisonTable({ id, title, documents, rows }: ComparisonTableProps) {
  const messages = useMemo(
    () =>
      buildSurface(id, [{ component: 'Comparison', title, subjects: subjectsOf(documents), rows }]),
    [id, title, documents, rows],
  );
  return <Surface messages={messages} />;
}

interface WrittenComparisonProps {
  documentIds: number[];
  state: ComparisonState;
}

/** What the language model found about each aspect. */
function WrittenComparison({ documentIds, state }: WrittenComparisonProps) {
  const { navigate } = useNavigation();
  const models = useAvailableModels();
  const [text, setText] = useState('');
  const write = useLibraryAction((aspects: string[]) =>
    request('comparison.write', { documentIds, aspects }),
  );
  const stop = useLibraryAction(() => request('comparison.stop', { documentIds }));
  const { documents, comparison, progress, error } = state;
  const failure = write.error ?? stop.error;
  const isWithoutModel = models.data?.llm === false;

  const aspects = text
    .split(/[,;\n]/)
    .map((aspect) => aspect.trim())
    .filter((aspect) => aspect !== '');
  const problem =
    aspects.length > mostAspects
      ? `Name at most ${mostAspects} aspects.`
      : aspects.some((aspect) => aspect.length > longestAspect)
        ? `An aspect can have ${longestAspect} characters. Separate aspects with commas.`
        : undefined;

  return (
    <Section title="What the documents say">
      {failure && <ErrorState error={failure} />}
      {error && progress === null && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3">
          {error.message} {error.action}
        </p>
      )}
      {isWithoutModel ? (
        <div className="flex items-center justify-between gap-6 rounded-lg bg-surface-subtle px-4 py-3">
          <p className="max-w-prose">
            A language model can read the documents and compare what they say about each aspect. Add
            one in the settings.
          </p>
          <Button onClick={() => navigate({ area: 'settings', tab: 'models' })}>
            Open the settings
          </Button>
        </div>
      ) : progress !== null ? (
        <div role="group" aria-label="Progress" className="flex max-w-3xl flex-col gap-2">
          <div className="flex items-center justify-between gap-4">
            <p role="status">Comparing the documents</p>
            <Button onClick={() => stop.mutate(undefined)} disabled={stop.isPending}>
              Stop
            </Button>
          </div>
          <ProgressBar value={progress} label="Progress of the comparison" />
          <p className="text-text-muted">
            This can take a few minutes. You can use DocuMind in the meantime.
          </p>
        </div>
      ) : (
        <form
          className="flex max-w-3xl flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!problem) write.mutate(aspects);
          }}
        >
          <label htmlFor="aspects" className="font-medium">
            What to compare
          </label>
          <div className="flex gap-2">
            <TextInput
              id="aspects"
              className="min-w-0 grow"
              placeholder="For example: rent, notice period, deposit"
              aria-describedby="aspects-hint"
              aria-invalid={problem !== undefined}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <Button
              type="submit"
              variant={comparison && !comparison.isOutdated ? 'secondary' : 'primary'}
              disabled={write.isPending || problem !== undefined}
            >
              {comparison ? 'Compare again' : 'Compare'}
            </Button>
          </div>
          <p id="aspects-hint" className={problem ? 'text-danger' : 'text-text-muted'}>
            {problem ??
              'Separate aspects with commas. If you leave this empty, the language model chooses them.'}
          </p>
        </form>
      )}
      {comparison && (
        <article aria-label="Comparison" className="flex flex-col gap-3">
          {comparison.isOutdated && (
            <p role="note" className="rounded-lg bg-surface-subtle px-4 py-2.5">
              <strong className="font-semibold">This comparison is outdated.</strong> A document has
              changed since then.
            </p>
          )}
          {comparison.rows.length > 0 ? (
            <ComparisonTable
              id="comparison"
              title="Comparison"
              documents={documents}
              rows={comparison.rows}
            />
          ) : (
            <p>The language model found nothing that can be compared.</p>
          )}
          <p className="text-text-muted">
            Written on {formatDateAndTime(comparison.createdAt)} with {comparison.modelName}. Each
            statement was checked with the passage below it.
            {comparison.rejected > 0 &&
              ` ${formatCount(comparison.rejected, 'statement')} could not be confirmed and ${comparison.rejected === 1 ? 'was' : 'were'} left out.`}
          </p>
        </article>
      )}
    </Section>
  );
}

/** What can be compared without a model. */
function Facts({ documentIds, documents }: { documentIds: number[]; documents: DocumentName[] }) {
  const { data, error } = useComparedFacts(documentIds);
  const charts = useMemo(
    () =>
      data &&
      buildSurface(
        'charts',
        data.charts.map((chart) => chartBlock(chart)),
      ),
    [data],
  );
  if (error) return <ErrorState error={error} />;
  if (!data) return <LoadingState label="Comparing values and tables" />;
  const { fields, sharedTexts } = data;
  return (
    <>
      {fields.length > 0 && (
        <Section title="Values with the same name">
          <ComparisonTable id="fields" title="Values" documents={documents} rows={fields} />
        </Section>
      )}
      {data.charts.length > 0 && (
        <Section title="Columns that their tables have in common">
          <Surface messages={charts} />
        </Section>
      )}
      {sharedTexts.length > 0 && (
        <Section title="Text in common">
          <SharedTextList pairs={sharedTexts} />
        </Section>
      )}
      {fields.length + data.charts.length + sharedTexts.length === 0 && (
        <p className="text-text-muted">
          The documents have no values with the same name, no tables with the same columns and no
          longer piece of text in common.
        </p>
      )}
    </>
  );
}
