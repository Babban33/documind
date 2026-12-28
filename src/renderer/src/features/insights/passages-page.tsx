import { useMemo } from 'react';
import { buildSurface } from '@shared/a2ui';
import { useNavigation } from '../../app/navigation';
import { Button } from '../../components/button';
import { Page } from '../../components/page';
import { ErrorState, LoadingState } from '../../components/states';
import { formatCount } from '../../lib/format';
import { Surface } from '../content/surface';
import { useSharedPassages } from './insight-queries';

export default function PassagesPage() {
  const { route } = useNavigation();
  if (route.area !== 'passages') return null;
  const { firstId, secondId } = route;
  return <Passages key={`${firstId} ${secondId}`} firstId={firstId} secondId={secondId} />;
}

/** The passages that two documents have in common, side by side. */
function Passages({ firstId, secondId }: { firstId: number; secondId: number }) {
  const { navigate, back } = useNavigation();
  const { data, error } = useSharedPassages(firstId, secondId);
  const messages = useMemo(
    () =>
      data?.map(({ first, second }, index) =>
        [first, second].map((source, side) =>
          buildSurface(`passage_${index}_${side}`, [{ component: 'EvidenceCard', source }]),
        ),
      ),
    [data],
  );
  const words = data?.reduce((sum, passage) => sum + passage.words, 0) ?? 0;

  return (
    <Page
      title="Text in common"
      onBack={back}
      actions={
        <Button onClick={() => navigate({ area: 'compare', documentIds: [firstId, secondId] })}>
          Compare documents
        </Button>
      }
    >
      {error && <ErrorState error={error} />}
      {!data && !error && <LoadingState />}
      {data?.length === 0 && (
        <p className="text-text-muted">These documents have no longer piece of text in common.</p>
      )}
      {data && data.length > 0 && (
        <div className="flex flex-col gap-4">
          <p className="text-text-muted">
            {formatCount(words, 'word')} in {formatCount(data.length, 'passage')}
          </p>
          <ol className="flex flex-col gap-4" aria-label="Passages">
            {messages?.map((pair, index) => (
              <li key={index} className="grid grid-cols-2 items-start gap-4">
                {pair.map((side, column) => (
                  <Surface key={column} messages={side} />
                ))}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Page>
  );
}
