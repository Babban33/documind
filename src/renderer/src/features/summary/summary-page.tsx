import { useQuery } from '@tanstack/react-query';
import type { Summary, SummaryScope, SummaryState } from '@shared/domain/summaries';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState, ProgressBar } from '../../components/states';
import { Tabs } from '../../components/tabs';
import { request } from '../../lib/api';
import { formatDateAndTime, formatNumber } from '../../lib/format';
import { useAvailableModels } from '../chat/chat-queries';
import { Markdown } from '../content/markdown';
import { Sources } from '../content/sources';
import { useLibraryAction } from '../library/library-queries';

interface Target {
  scope: SummaryScope;
  targetId: number;
}

export default function SummaryPage() {
  const { route, back, replace } = useNavigation();
  if (route.area !== 'summary') return null;
  const { scope, targetId } = route;
  return (
    <SummaryView
      key={`${scope} ${targetId}`}
      target={{ scope, targetId }}
      onBack={back}
      onScopeChange={(other) => replace({ area: 'summary', scope: other, targetId })}
    />
  );
}

interface SummaryViewProps {
  target: Target;
  onBack: (() => void) | undefined;
  onScopeChange: (scope: SummaryScope) => void;
}

function SummaryView({ target, onBack, onScopeChange }: SummaryViewProps) {
  const { scope, targetId } = target;
  const { data, error } = useQuery({
    queryKey: ['library', 'summary', scope, targetId],
    queryFn: () => request('summary.get', target),
  });
  const title =
    scope === 'collection' ? 'Summary of the library' : `Summary of ${data?.name ?? ''}`;
  return (
    <Page title={data || scope === 'collection' ? title : 'Summary'} onBack={onBack}>
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        {error && <ErrorState error={error} />}
        {!data && !error && <LoadingState />}
        {data && !data.hasChanges && <Content state={data} target={target} />}
        {data?.hasChanges && (
          <Tabs
            label="Kind of summary"
            selected={{
              id: scope,
              onChange: (id) => onScopeChange(id === 'change' ? 'change' : 'document'),
            }}
            tabs={[
              { id: 'document', label: 'Contents' },
              { id: 'change', label: 'Latest changes' },
            ].map((tab) => ({ ...tab, content: <Content state={data} target={target} /> }))}
          />
        )}
      </div>
    </Page>
  );
}

function Content({ state, target }: { state: SummaryState; target: Target }) {
  const { navigate } = useNavigation();
  const models = useAvailableModels();
  const write = useLibraryAction(() => request('summary.write', target));
  const stop = useLibraryAction(() => request('summary.stop', target));
  const { summary, progress, error, canContinue } = state;
  const isWriting = progress !== null;
  const failure = write.error ?? stop.error;

  const action = (label: string) => (
    <Button
      variant={summary && !summary.outdated ? 'secondary' : 'primary'}
      disabled={write.isPending}
      onClick={() => write.mutate(undefined)}
    >
      {label}
    </Button>
  );
  const isWithoutModel = models.data?.llm === false;
  if (isWithoutModel && !summary) {
    return (
      <EmptyState
        title="Add a language model first"
        action={
          <Button variant="primary" onClick={() => navigate({ area: 'settings', tab: 'models' })}>
            Open the settings
          </Button>
        }
      >
        A language model is a file that runs on this computer and writes the summaries. The settings
        explain which one suits your computer.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {failure && <ErrorState error={failure} />}
      {error && !isWriting && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3">
          {error.message} {error.action}
        </p>
      )}
      {isWriting && (
        <section aria-label="Progress" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4">
            <p role="status">Writing the summary</p>
            <Button onClick={() => stop.mutate(undefined)} disabled={stop.isPending}>
              Stop
            </Button>
          </div>
          <ProgressBar value={progress} label="Progress of the summary" />
          <p className="text-text-muted">
            Long texts take several minutes. You can use DocuMind in the meantime.
          </p>
        </section>
      )}
      {!summary && !isWriting && (
        <EmptyState
          title={canContinue ? 'The summary was stopped' : 'No summary yet'}
          action={action(canContinue ? 'Continue' : 'Write summary')}
        >
          {canContinue ? 'What was read so far is kept.' : describeTask[target.scope]}
        </EmptyState>
      )}
      {summary && (
        <article aria-label="Summary" className="flex flex-col gap-4">
          {summary.outdated && (
            <div
              role="note"
              className="flex items-center justify-between gap-4 rounded-lg bg-surface-subtle px-4 py-2.5"
            >
              <p>
                <strong className="font-semibold">This summary is outdated.</strong>{' '}
                {describeOutdated(summary, target.scope)}
              </p>
            </div>
          )}
          <Markdown text={summary.text} citations={summary.citations} />
          <Facts summary={summary} />
          {!isWriting && !isWithoutModel && (
            <div>{action(canContinue ? 'Continue the new summary' : 'Write again')}</div>
          )}
          <Sources
            id={`summary_${target.scope}_${target.targetId}`}
            citations={summary.citations}
          />
        </article>
      )}
    </div>
  );
}

const describeTask: Record<SummaryScope, string> = {
  document:
    'DocuMind reads the whole document on this computer and names the source of each point.',
  change: 'DocuMind compares the last two versions and names the source of each change.',
  folder: 'DocuMind reads the documents in this folder and names the source of each point.',
  collection: 'DocuMind reads your documents on this computer and names the source of each point.',
};

const documentsText = (count: number) =>
  count === 1 ? '1 document' : `${formatNumber(count)} documents`;

function describeOutdated({ outdated }: Summary, scope: SummaryScope): string {
  if (!outdated) return '';
  if (scope === 'document' || scope === 'change') return 'The document has changed since then.';
  const { added, changed, removed } = outdated;
  const parts = [
    added > 0 && `${documentsText(added)} added`,
    changed > 0 && `${documentsText(changed)} changed`,
    removed > 0 && `${documentsText(removed)} removed`,
  ].filter((part) => part !== false);
  return `Since then: ${parts.join(', ')}.`;
}

/** What a person should know about how the summary was made. */
function Facts({ summary }: { summary: Summary }) {
  const { modelName, createdAt, versionNumber, fromVersion, isSampled, isCut } = summary;
  const { documentCount, readCount } = summary;
  const versions =
    fromVersion !== null
      ? `compares version ${fromVersion} with version ${versionNumber ?? ''}`
      : versionNumber !== null
        ? `is based on version ${versionNumber}`
        : `is based on ${documentsText(documentCount)}`;
  const lines = [
    `This summary ${versions}. It was written on ${formatDateAndTime(createdAt)}${modelName ? ` with ${modelName}` : ''}.`,
    readCount < documentCount &&
      `There are too many documents to read all of them, so ${formatNumber(readCount)} were read.`,
    isSampled && 'The documents are long together, so only parts of each one were read.',
    isCut && 'The summary reached its maximum length and is not complete.',
  ].filter((line) => line !== false);
  return lines.map((line) => (
    <p key={line} className="text-text-muted">
      {line}
    </p>
  ));
}
