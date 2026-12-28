import { LoaderCircle } from 'lucide-react';
import type { AnswerStep, ChatMessage } from '@shared/domain/chat';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { formatNumber } from '../../lib/format';
import { Markdown } from '../content/markdown';
import { Sources } from '../content/sources';
import { Surface } from '../content/surface';

const steps: Record<AnswerStep, string> = {
  understanding: 'Reading your question',
  searching: 'Searching your documents',
  calculating: 'Calculating with your tables',
  loading: 'Loading the model',
  reading: 'Reading the passages',
  writing: 'Writing',
};

export function Question({ message }: { message: ChatMessage }) {
  return (
    <div className="ml-auto max-w-[85%] rounded-xl bg-primary-soft px-4 py-2.5 break-words whitespace-pre-wrap text-on-primary-soft">
      {message.text}
    </div>
  );
}

interface AnswerProps {
  message: ChatMessage;
  question: string;
  /** Writes the answer again. Only possible for the last one. */
  onRetry?: (() => void) | undefined;
}

export function Answer({ message, question, onRetry }: AnswerProps) {
  const { navigate } = useNavigation();
  const { text, status, step, error, citations, attachments } = message;
  return (
    <article aria-label="Answer" className="flex flex-col gap-3">
      {text && <Markdown text={text} citations={citations} />}
      {attachments.length > 0 && <Surface messages={attachments} />}
      {status === 'writing' && !text && (
        <p role="status" className="flex items-center gap-2 text-text-muted">
          <LoaderCircle size={16} className="animate-spin" aria-hidden />
          {steps[step ?? 'understanding']}
        </p>
      )}
      {status === 'insufficient' && (
        <p>
          Your documents do not contain enough information to answer this. DocuMind only answers
          from their contents.
        </p>
      )}
      {status === 'failed' && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3">
          {error?.message} {error?.action}
        </p>
      )}
      {status === 'stopped' && <p className="text-text-muted">This answer was stopped.</p>}
      <Notes message={message} />
      {status !== 'writing' && (
        <div className="-ml-3 flex flex-wrap items-start gap-1">
          {onRetry && (
            <Button variant="quiet" onClick={onRetry}>
              Answer again
            </Button>
          )}
          {status === 'insufficient' && (
            <Button
              variant="quiet"
              onClick={() =>
                navigate({
                  area: 'search',
                  terms: { query: question, mode: 'hybrid', filter: {} },
                })
              }
            >
              Search for it instead
            </Button>
          )}
        </div>
      )}
      {status !== 'writing' && <Sources id={`evidence_${message.id}`} citations={citations} />}
    </article>
  );
}

/** What a person should know about how the answer was made. */
function Notes({ message: { notes, status } }: { message: ChatMessage }) {
  if (!notes) return null;
  const { coverage, meaning, isCut, isOverview, lacksTable } = notes;
  const lines = [
    lacksTable === 'chart' &&
      'DocuMind found no table with the numbers for a chart. It never estimates values. Tables from PDF files can be used after you confirm them under Analytics.',
    lacksTable === 'calculation' &&
      status === 'complete' &&
      'DocuMind found no table to calculate this with, so the model answered from the text. Compare its numbers with the sources.',
    isCut && 'The answer reached its maximum length and is not complete.',
    isOverview &&
      status === 'complete' &&
      coverage.used < coverage.total &&
      `This is based on ${formatNumber(coverage.used)} of ${formatNumber(coverage.total)} documents. Choose fewer documents for a complete overview.`,
    meaning === 'unavailable' &&
      'Without an embedding model, DocuMind only finds passages with the words of your question.',
    meaning === 'incomplete' &&
      'DocuMind is still preparing some documents, so passages can be missing.',
    meaning === 'failed' &&
      'Search by meaning did not work, so DocuMind only found passages with the words of your question.',
  ].filter((line) => typeof line === 'string');
  return lines.map((line) => (
    <p key={line} className="text-text-muted">
      {line}
    </p>
  ));
}
