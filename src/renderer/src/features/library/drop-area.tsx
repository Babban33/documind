import { type DragEvent, type ReactNode, useRef, useState } from 'react';
import { ErrorState } from '../../components/states';
import { importDropped, useLibraryAction } from './library-queries';

/** Adds the files and folders that the user drops anywhere on the page. */
export function DropArea({ children }: { children: ReactNode }) {
  const [isOver, setOver] = useState(false);
  // The browser reports entering and leaving for every element inside, so count them.
  const depth = useRef(0);
  const drop = useLibraryAction(importDropped);

  const track = (change: number) => (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    depth.current += change;
    setOver(depth.current > 0);
  };

  return (
    <div
      className="relative h-full"
      onDragEnter={track(1)}
      onDragOver={track(0)}
      onDragLeave={track(-1)}
      onDrop={(event) => {
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length > 0) drop.mutate(files);
      }}
    >
      {drop.error && <ErrorState error={drop.error} />}
      {children}
      {isOver && (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary-soft/90 text-lg font-semibold text-on-primary-soft">
          Drop to add to your library
        </div>
      )}
    </div>
  );
}
