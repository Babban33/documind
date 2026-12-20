import { Badge } from "@/src/components/ui/Badge";
import { Icon } from "@/src/components/ui/Icon";
import { HERO_PREVIEW_DATA } from "@/src/data/homepage";

/**
 * Hero product preview showing a processed PDF alongside an AI answer and citations.
 */
export function HeroProductPreview() {
  return (
    <div className="rounded-md border border-border bg-background shadow-[var(--shadow-card)] overflow-hidden">
      {/* Window Bar */}
      <div className="bg-surface border-b border-border px-md py-sm md:px-lg md:py-md flex items-center justify-between gap-sm">
        <div className="flex items-center gap-xs md:gap-sm min-w-0">
          <Icon
            name="picture_as_pdf"
            size={18}
            className="text-primary w-4 h-4 md:w-[18px] md:h-[18px]"
          />
          <span className="font-title text-title-sm text-on-surface truncate">
            {HERO_PREVIEW_DATA.fileName}
          </span>
          <Badge variant="success" className="text-label-sm md:text-label-md">
            {HERO_PREVIEW_DATA.statusLabel}
          </Badge>
        </div>

        <span className="hidden sm:inline font-mono text-mono-sm text-on-surface-muted tabular-nums shrink-0">
          {HERO_PREVIEW_DATA.fileMeta}
        </span>
      </div>

      {/* Split Preview: Document Excerpt (tablet/desktop) + AI Chat */}
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Document Preview Pane */}
        <div className="hidden md:flex md:col-span-5 bg-surface border-r border-border p-lg flex-col gap-md">
          <div className="flex items-center justify-between gap-sm">
            <span className="font-label text-label-md text-on-surface-muted">
              {HERO_PREVIEW_DATA.previewLabel}
            </span>
            <span className="font-label text-label-sm text-on-surface-muted tabular-nums">
              {HERO_PREVIEW_DATA.pageLabel}
            </span>
          </div>

          <div className="rounded-base border border-border bg-background p-md flex flex-col gap-sm">
            <p className="font-label text-label-md text-on-surface">
              {HERO_PREVIEW_DATA.sectionHeading}
            </p>
            <p className="font-body text-body-sm text-on-surface-muted">
              {HERO_PREVIEW_DATA.excerptBeforeFirstHighlight}
              <mark className="bg-primary-light text-on-primary-light px-xs rounded-xs">
                {HERO_PREVIEW_DATA.firstHighlight}
              </mark>
              {HERO_PREVIEW_DATA.excerptBetweenHighlights}
              <mark className="bg-primary-light text-on-primary-light px-xs rounded-xs">
                {HERO_PREVIEW_DATA.secondHighlight}
              </mark>
              {HERO_PREVIEW_DATA.excerptAfterSecondHighlight}
            </p>
            <p className="font-body text-body-sm text-on-surface-muted">
              {HERO_PREVIEW_DATA.excerptSecondary}
            </p>
          </div>
        </div>

        {/* AI Chat Pane */}
        <div className="md:col-span-7 p-md md:p-lg flex flex-col gap-md">
          <div className="self-end max-w-[88%] md:max-w-[85%] rounded-md bg-primary text-on-primary px-md py-sm">
            <p className="font-body text-body-sm">
              {HERO_PREVIEW_DATA.question}
            </p>
          </div>

          <div className="rounded-md bg-surface border border-border p-md flex flex-col gap-sm">
            <div className="hidden md:flex items-center gap-xs">
              <Icon name="smart_toy" size={16} className="text-primary" />
              <span className="font-label text-label-md text-on-surface">
                {HERO_PREVIEW_DATA.assistantName}
              </span>
            </div>

            {/* Desktop structured response */}
            <div className="hidden md:flex flex-col gap-sm">
              <p className="font-body text-body-sm text-on-surface">
                {HERO_PREVIEW_DATA.desktopAnswerIntro}
              </p>
              <ul className="list-disc pl-lg flex flex-col gap-xs font-body text-body-sm text-on-surface-muted">
                {HERO_PREVIEW_DATA.desktopBullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </div>

            {/* Mobile concise response */}
            <p className="md:hidden font-body text-body-sm text-on-surface">
              {HERO_PREVIEW_DATA.mobileAnswerSummary}
            </p>

            {/* Desktop citations */}
            <div className="hidden md:flex pt-sm border-t border-border flex-wrap items-center gap-xs">
              <span className="font-label text-label-sm text-on-surface-muted">
                Sources:
              </span>
              {HERO_PREVIEW_DATA.desktopSources.map((source) => (
                <Badge
                  key={source.label}
                  variant={source.primary ? "primary-light" : "subtle"}
                  className="text-label-sm"
                >
                  {source.label}
                </Badge>
              ))}
            </div>

            {/* Mobile citations */}
            <div className="flex md:hidden flex-wrap gap-xs pt-xs border-t border-border">
              {HERO_PREVIEW_DATA.mobileSources.map((source) => (
                <Badge
                  key={source.label}
                  variant={source.primary ? "primary-light" : "subtle"}
                  className="text-label-sm"
                >
                  {source.label}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
