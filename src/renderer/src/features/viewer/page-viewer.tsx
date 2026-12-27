import { useVirtualizer } from '@tanstack/react-virtual';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { lowConfidence } from '@shared/domain/location';
import { findPassage, type ViewedPage } from '@shared/domain/viewer';
import { IconButton } from '../../components/button';
import { TextInput } from '../../components/field';
import { ErrorState, LoadingState } from '../../components/states';
import { formatNumber } from '../../lib/format';
import { useKeepInView } from './use-keep-in-view';
import type { ViewerProps } from './viewer-page';
import { usePageImage } from './viewer-queries';

const baseWidth = 820;
const zoomLevels = [0.75, 1, 1.5, 2];
/** Height divided by width, until the real size of a page is known. */
const expectedRatio = 1.414;

/** Shows the pages of a PDF file, or an image. */
export function PageViewer({ opened, target }: ViewerProps) {
  const pageCount = opened.document.type === 'pdf' ? (opened.document.unitCount ?? 1) : 1;
  const firstPage = target?.location.kind === 'page' ? target.location.page : 1;
  /** The size, and the page to show when it changes. */
  const [view, setView] = useState({ zoom: 1, page: firstPage });
  const { zoom } = view;
  const width = baseWidth * zoom;
  const scroller = useRef<HTMLDivElement>(null);

  // eslint-disable-next-line react-hooks/incompatible-library -- the React compiler is not used
  const virtualizer = useVirtualizer({
    count: pageCount,
    getScrollElement: () => scroller.current,
    estimateSize: () => width * expectedRatio,
    gap: 16,
    paddingStart: 16,
    paddingEnd: 16,
    overscan: 1,
  });
  const showPage = (page: number) => virtualizer.scrollToIndex(page - 1, { align: 'start' });
  useEffect(() => {
    virtualizer.measure();
    if (view.page > 1) virtualizer.scrollToIndex(view.page - 1, { align: 'start' });
  }, [virtualizer, view]);

  const middle = (virtualizer.scrollOffset ?? 0) + (virtualizer.scrollRect?.height ?? 0) / 2;
  const currentPage =
    virtualizer.getVirtualItems().findLast(({ start }) => start <= middle)?.index ?? 0;
  const zoomBy = (steps: number) => zoomLevels[zoomLevels.indexOf(zoom) + steps];
  const zoomButton = (label: string, steps: number, Icon: typeof ZoomIn) => {
    const next = zoomBy(steps);
    return (
      <IconButton
        label={label}
        disabled={next === undefined}
        onClick={() => {
          if (next !== undefined) setView({ zoom: next, page: currentPage + 1 });
        }}
      >
        <Icon size={16} />
      </IconButton>
    );
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-2">
        {pageCount > 1 ? (
          <PageNumber
            key={currentPage}
            page={currentPage + 1}
            pageCount={pageCount}
            onChange={showPage}
          />
        ) : (
          <span />
        )}
        {opened.document.ocrConfidence !== null && (
          <p className="text-text-muted">
            Text was recognised from a picture. Words with an orange line can be wrong.
          </p>
        )}
        <div className="flex">
          {zoomButton('Zoom out', -1, ZoomOut)}
          {zoomButton('Zoom in', 1, ZoomIn)}
        </div>
      </div>
      <div
        ref={scroller}
        role="region"
        aria-label="Pages"
        tabIndex={0}
        className="min-h-0 grow overflow-auto bg-surface-subtle -outline-offset-2"
      >
        <div
          className="relative mx-auto"
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: `${width}px`,
            maxWidth: zoom > 1 ? 'none' : 'calc(100% - 2rem)',
          }}
        >
          {virtualizer.getVirtualItems().map(({ index, start }) => (
            <div
              key={index}
              ref={virtualizer.measureElement}
              data-index={index}
              className="absolute inset-x-0 top-0"
              style={{ transform: `translateY(${start}px)` }}
            >
              <PageImage
                opened={opened}
                page={index + 1}
                width={width}
                excerpt={index + 1 === firstPage ? target?.excerpt : undefined}
                isImage={pageCount === 1 && opened.document.type === 'image'}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface PageNumberProps {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}

function PageNumber({ page, pageCount, onChange }: PageNumberProps) {
  return (
    <form
      className="flex items-center gap-2 text-text-muted"
      onSubmit={(event) => {
        event.preventDefault();
        const number = Number(new FormData(event.currentTarget).get('page'));
        if (number >= 1 && number <= pageCount) onChange(Math.round(number));
      }}
    >
      <TextInput
        name="page"
        type="number"
        aria-label="Page"
        min={1}
        max={pageCount}
        defaultValue={page}
        className="w-18"
      />
      of {formatNumber(pageCount)}
    </form>
  );
}

interface PageImageProps {
  opened: ViewerProps['opened'];
  page: number;
  /** In CSS pixels. */
  width: number;
  excerpt: string | undefined;
  isImage: boolean;
}

function PageImage({ opened, page, width, excerpt, isImage }: PageImageProps) {
  const pixels = Math.min(3000, Math.round(width * window.devicePixelRatio));
  const { data, error } = usePageImage(opened, page, pixels);
  if (error) return <ErrorState error={error} />;
  if (!data) {
    return (
      <div className="bg-white px-6 shadow-sm" style={{ aspectRatio: `1 / ${expectedRatio}` }}>
        <LoadingState label={`Drawing page ${page}`} />
      </div>
    );
  }
  return (
    <figure
      className="relative bg-white shadow-sm"
      style={{ aspectRatio: `${data.width} / ${data.height}` }}
    >
      <Picture content={data.image} label={isImage ? opened.document.name : `Page ${page}`} />
      <TextLayer page={data} excerpt={excerpt} />
    </figure>
  );
}

function Picture({ content, label }: { content: Uint8Array; label: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([content as BlobPart], { type: 'image/jpeg' }));
    const element = image.current;
    if (element) element.src = url;
    return () => {
      element?.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [content]);
  return <img ref={image} alt={label} className="absolute inset-0 size-full" />;
}

/** Marks the passage, and puts invisible text over the picture so that it can be selected. */
function TextLayer({ page, excerpt }: { page: ViewedPage; excerpt: string | undefined }) {
  const { width, height, text, boxes } = page;
  const first = useRef<SVGRectElement>(null);
  useKeepInView(first);
  const passage = excerpt === undefined ? undefined : findPassage(text, excerpt);
  const marked = passage
    ? boxes.filter(({ start, end }) => start < passage.end && end > passage.start)
    : [];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 size-full">
      {marked.map((box, index) => (
        <rect
          key={box.start}
          ref={index === 0 ? first : undefined}
          data-testid="highlight"
          x={box.x * width}
          y={box.y * height}
          width={box.width * width}
          height={box.height * height}
          // Paper is white in both themes, so the mark has the light colour in both.
          className="fill-[#fde68a] mix-blend-multiply"
        />
      ))}
      {boxes
        .filter(({ confidence = 100 }) => confidence < lowConfidence)
        .map((box) => (
          <rect
            key={box.start}
            data-testid="uncertain"
            x={box.x * width}
            y={(box.y + box.height) * height}
            width={box.width * width}
            height={Math.max(2, height / 500)}
            className="fill-[#d97706]"
          />
        ))}
      {boxes.map(
        (box) =>
          // Turned text would not match its picture.
          box.width >= box.height && (
            <text
              key={box.start}
              x={box.x * width}
              y={(box.y + box.height * 0.8) * height}
              fontSize={box.height * height * 0.9}
              textLength={box.width * width}
              lengthAdjust="spacingAndGlyphs"
              className="fill-transparent whitespace-pre"
            >
              {text.slice(box.start, box.end)}
            </text>
          ),
      )}
    </svg>
  );
}
