import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, useState } from 'react';
import { findPassage, type ViewedSegment } from '@shared/domain/viewer';
import { ErrorState } from '../../components/states';
import { useKeepInView } from './use-keep-in-view';
import type { ViewerProps } from './viewer-page';
import { useSegments } from './viewer-queries';

/** Shows the text of a document, with its line numbers if it has them. */
export function TextViewer({ opened, target }: ViewerProps) {
  const { segmentCount, targetSegment } = opened;
  const scroller = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: 0 });
  const { error, segmentAt } = useSegments(opened, range.first, range.last);
  // eslint-disable-next-line react-hooks/incompatible-library -- the React compiler is not used
  const virtualizer = useVirtualizer({
    count: segmentCount,
    getScrollElement: () => scroller.current,
    estimateSize: () => 320,
    paddingStart: 20,
    paddingEnd: 40,
    overscan: 3,
    onChange: ({ range: visible }) => {
      const first = Math.max(0, (visible?.startIndex ?? 0) - 3);
      const last = Math.min(segmentCount - 1, (visible?.endIndex ?? 0) + 3);
      setRange((previous) =>
        previous.first === first && previous.last === last
          ? previous
          : { first, last: Math.max(0, last) },
      );
    },
  });
  useEffect(() => {
    if (targetSegment !== null) virtualizer.scrollToIndex(targetSegment, { align: 'start' });
  }, [virtualizer, targetSegment]);

  if (error) return <ErrorState error={error} />;
  if (segmentCount === 0) {
    return <p className="px-6 text-text-muted">DocuMind has no text of this document yet.</p>;
  }
  return (
    <div
      ref={scroller}
      role="region"
      aria-label="Text"
      tabIndex={0}
      className="min-h-0 grow overflow-y-auto bg-surface -outline-offset-2"
    >
      <div
        className="relative mx-auto max-w-3xl"
        style={{ height: `${virtualizer.getTotalSize()}px` }}
      >
        {virtualizer.getVirtualItems().map(({ index, start }) => {
          const segment = segmentAt(index);
          return (
            <div
              key={index}
              ref={virtualizer.measureElement}
              data-index={index}
              className="absolute inset-x-0 top-0 px-6"
              style={{ transform: `translateY(${start}px)` }}
            >
              {segment ? (
                <Segment
                  segment={segment}
                  excerpt={index === targetSegment ? target?.excerpt : undefined}
                />
              ) : (
                <div className="h-80" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Segment({ segment, excerpt }: { segment: ViewedSegment; excerpt: string | undefined }) {
  const { text, location } = segment;
  const mark = useRef<HTMLElement>(null);
  useKeepInView(mark);
  const passage = excerpt === undefined ? undefined : findPassage(text, excerpt);

  const hasHeadings = location.kind === 'section' || location.kind === 'lines';
  const heading = hasHeadings ? location.headings.at(-1) : undefined;
  const headingLength = heading !== undefined && text.startsWith(heading) ? heading.length : 0;
  // Each cut is where the style of the text can change.
  const cuts = [0, headingLength, passage?.start ?? 0, passage?.end ?? 0, text.length];
  const positions = [...new Set(cuts)].sort((a, b) => a - b);

  return (
    <div className="flex gap-4 pb-4">
      {location.kind === 'lines' && (
        <span
          aria-label={`Line ${location.start}`}
          className="w-10 shrink-0 text-right text-text-muted tabular-nums select-none"
        >
          {location.start}
        </span>
      )}
      <p className="min-w-0 grow leading-relaxed break-words whitespace-pre-wrap">
        {positions.slice(0, -1).map((start, index) => {
          const part = text.slice(start, positions[index + 1]);
          const content =
            start < headingLength ? <strong className="font-semibold">{part}</strong> : part;
          const isMarked = passage && start >= passage.start && start < passage.end;
          return isMarked ? (
            <mark key={start} ref={start === passage.start ? mark : undefined}>
              {content}
            </mark>
          ) : (
            <span key={start}>{content}</span>
          );
        })}
      </p>
    </div>
  );
}
