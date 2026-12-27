import { useState } from 'react';
import { buildSurface } from '@shared/a2ui';
import type { Citation } from '@shared/domain/answer';
import { Button } from '../../components/button';
import { formatNumber } from '../../lib/format';
import { Surface } from './surface';

/** The exact passages, so that a person can compare them with the text. */
export function Sources({ id, citations }: { id: string; citations: Citation[] }) {
  const [isOpen, setOpen] = useState(false);
  if (citations.length === 0) return null;
  const count = citations.length === 1 ? '1 source' : `${formatNumber(citations.length)} sources`;
  return (
    <section aria-label="Sources" className="flex flex-col items-start gap-2">
      <Button aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        {isOpen ? 'Hide' : 'Show'} {count}
      </Button>
      {isOpen && (
        <div className="w-full">
          <Surface
            messages={buildSurface(
              id,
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
