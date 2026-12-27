import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { buildSurface } from '@shared/a2ui';
import type { AnswerStep, ChatMessage } from '@shared/domain/chat';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { formatNumber } from '../../lib/format';
import { Markdown } from '../content/markdown';
import { Surface } from '../content/surface';

const steps: Record<AnswerStep, string> = {
  understanding: 'Reading your question',
  searching: 'Searching your documents',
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
  const { text, status, step, error, citations } = message;
  return (
    <article aria-label="Answer" className="flex flex-col gap-3">
      {text && <Markdown text={text} citations={citations} />}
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
      {status !== 'writing' && citations.length > 0 && <Evidence message={message} />}
    </article>
  );
}

/** What a person should know about how the answer was made. */
function Notes({ message: { notes, status } }: { message: ChatMessage }) {
  if (!notes) return null;
  const { coverage, meaning, isCut, isOverview } = notes;
  const lines = [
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
  ].filter((line) => line !== false);
  return lines.map((line) => (
    <p key={line} className="text-text-muted">
      {line}
    </p>
  ));
}

/** The exact passages, so that a person can compare them with the answer. */
function Evidence({ message: { id, citations } }: { message: ChatMessage }) {
  const [isOpen, setOpen] = useState(false);
  const count = citations.length === 1 ? '1 source' : `${citations.length} sources`;
  return (
    <section aria-label="Sources" className="flex flex-col items-start gap-2">
      <Button aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        {isOpen ? 'Hide' : 'Show'} {count}
      </Button>
      {isOpen && (
        <div className="w-full">
          <Surface
            messages={buildSurface(
              `evidence_${id}`,
              citations.map(({ number, lowConfidence, isOutdated, ...source }) => ({
                component: 'EvidenceCard',
                number,
                lowConfidence,
                isOutdated,
                source,
              })),
            )}
          />
        </div>
      )}
    </section>
  );
}
