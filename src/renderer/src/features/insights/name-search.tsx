import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { ErrorState, ProgressBar } from '../../components/states';
import { request } from '../../lib/api';
import { useAvailableModels } from '../chat/chat-queries';
import { useLibraryAction } from '../library/library-queries';
import { useNames } from './insight-queries';

/** Lets the language model look for names in a document. Rules find all other values. */
export function NameSearch({ documentId }: { documentId: number }) {
  const { navigate } = useNavigation();
  const { data, error } = useNames(documentId);
  const models = useAvailableModels();
  const find = useLibraryAction(() => request('names.find', { documentId }));
  const stop = useLibraryAction(() => request('names.stop', { documentId }));
  const failure = error ?? find.error ?? stop.error;
  if (failure) return <ErrorState error={failure} />;
  if (!data || !models.data || data.isDone) return null;

  if (data.progress !== null) {
    return (
      <section aria-label="Progress" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <p role="status">Looking for names</p>
          <Button onClick={() => stop.mutate(undefined)} disabled={stop.isPending}>
            Stop
          </Button>
        </div>
        <ProgressBar value={data.progress} label="Progress of the search for names" />
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {data.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3">
          {data.error.message} {data.error.action}
        </p>
      )}
      <div className="flex items-center justify-between gap-6 rounded-lg bg-surface-subtle px-4 py-3">
        <p className="max-w-prose">
          {models.data.llm
            ? data.canContinue
              ? 'The search for names was stopped. What was found so far is in the list.'
              : 'The language model can also look for people, organisations and places in this document.'
            : 'A language model can also find people, organisations and places in this document. Add one in the settings.'}
        </p>
        {models.data.llm ? (
          <Button disabled={find.isPending} onClick={() => find.mutate(undefined)}>
            {data.canContinue ? 'Continue' : 'Find names'}
          </Button>
        ) : (
          <Button onClick={() => navigate({ area: 'settings', tab: 'models' })}>
            Open the settings
          </Button>
        )}
      </div>
    </div>
  );
}
