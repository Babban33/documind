import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { wholeLibrary } from '@shared/domain/chat';
import type { Overview } from '@shared/domain/overview';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { TextInput } from '../../components/field';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { formatDateAndTime, formatNumber } from '../../lib/format';
import { useAvailableModels, useChatAction, useConversations } from '../chat/chat-queries';
import { AddButtons, useAddDocuments } from '../library/add-documents';
import { DropArea } from '../library/drop-area';
import { ImportIssues } from '../library/import-issues';
import { LibraryStatus } from './library-status';
import { RecentEvents } from './recent-events';

const conversationsToShow = 6;

export default function DashboardPage() {
  const add = useAddDocuments();
  const { data, error, refetch } = useQuery({
    queryKey: ['library', 'overview'],
    queryFn: () => request('overview.get', {}),
  });
  return (
    <DropArea>
      <Page title="Home" actions={<AddButtons add={add} />}>
        <div className="flex max-w-5xl flex-col gap-8">
          <div className="flex flex-col gap-3 empty:hidden">
            <ImportIssues />
            {add.error && <ErrorState error={add.error} />}
            {error && <ErrorState error={error} onRetry={() => void refetch()} />}
          </div>
          {!data && !error && <LoadingState />}
          {data && data.documents.total + data.folders === 0 && <FirstSteps />}
          {data && data.documents.total + data.folders > 0 && <Content overview={data} />}
        </div>
      </Page>
    </DropArea>
  );
}

/** What a person needs before the first question. */
function FirstSteps() {
  const { navigate } = useNavigation();
  const models = useAvailableModels();
  return (
    <EmptyState title="Start with your documents">
      <div className="flex flex-col gap-4">
        <p>
          Add files or a folder, or drop them on this page. Everything stays on this computer, and
          DocuMind never changes your original files.
        </p>
        {models.data?.llm === false && (
          <>
            <p>
              To ask questions and to get summaries, also add a language model. Search, tables and
              charts work without one.
            </p>
            <div>
              <Button onClick={() => navigate({ area: 'settings', tab: 'models' })}>
                Add a language model
              </Button>
            </div>
          </>
        )}
      </div>
    </EmptyState>
  );
}

function Content({ overview }: { overview: Overview }) {
  const { navigate } = useNavigation();
  return (
    <>
      <AskForm />
      <LibraryStatus overview={overview} />
      <div className="grid grid-cols-2 items-start gap-10">
        <Section
          title="Conversations"
          action={
            <Button variant="quiet" onClick={() => navigate({ area: 'chat' })}>
              New conversation
            </Button>
          }
        >
          <RecentConversations />
        </Section>
        <Section
          title="Recent activity"
          action={
            <Button variant="quiet" onClick={() => navigate({ area: 'library' })}>
              Open the library
            </Button>
          }
        >
          <RecentEvents events={overview.recent} />
        </Section>
      </div>
    </>
  );
}

interface SectionProps {
  title: string;
  action: ReactNode;
  children: ReactNode;
}

function Section({ title, action, children }: SectionProps) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <header className="flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Starts a conversation about the whole library. Without a language model, it searches. */
function AskForm() {
  const { navigate } = useNavigation();
  const models = useAvailableModels();
  const [text, setText] = useState('');
  const ask = useChatAction((question: string) =>
    request('chat.ask', { text: question, scope: wholeLibrary }),
  );
  if (!models.data) return null;
  const canAsk = models.data.llm;

  const submit = () => {
    const question = text.trim();
    if (question === '') return;
    if (!canAsk) {
      navigate({ area: 'search', terms: { query: question, mode: 'hybrid', filter: {} } });
      return;
    }
    ask.mutate(question, {
      onSuccess: ({ conversationId }) => navigate({ area: 'chat', conversationId }),
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {ask.error && <ErrorState error={ask.error} />}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <TextInput
          aria-label={canAsk ? 'Question' : 'Search in documents'}
          placeholder={canAsk ? 'Ask about your documents' : 'Search in your documents'}
          className="h-11 min-w-0 grow px-3.5 text-base"
          maxLength={1000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" className="h-11 px-5" disabled={text.trim() === '' || ask.isPending}>
          {canAsk ? 'Ask' : 'Search'}
        </Button>
      </form>
      {!canAsk && (
        <p className="text-text-muted">
          To ask questions and get summaries,{' '}
          <button
            type="button"
            className="text-text underline underline-offset-2"
            onClick={() => navigate({ area: 'settings', tab: 'models' })}
          >
            add a language model
          </button>
          .
        </p>
      )}
    </div>
  );
}

function RecentConversations() {
  const { navigate } = useNavigation();
  const { data, error } = useConversations();
  if (error) return <ErrorState error={error} />;
  if (!data) return <LoadingState />;
  if (data.length === 0) return <p className="text-text-muted">No conversations yet.</p>;
  return (
    <ul className="divide-y divide-border border-y border-border">
      {data.slice(0, conversationsToShow).map(({ id, title, updatedAt }) => (
        <li key={id}>
          <button
            type="button"
            onClick={() => navigate({ area: 'chat', conversationId: id })}
            className="flex w-full flex-col rounded-sm py-2 text-left hover:bg-surface-subtle"
          >
            <span className="w-full truncate font-medium">{title}</span>
            <span className="text-text-muted">{formatDateAndTime(updatedAt)}</span>
          </button>
        </li>
      ))}
      {data.length > conversationsToShow && (
        <li className="py-2 text-text-muted">
          {formatNumber(data.length - conversationsToShow)} more in the chat
        </li>
      )}
    </ul>
  );
}
