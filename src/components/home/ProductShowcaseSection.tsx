import { Badge } from "@/src/components/ui/Badge";
import { Container } from "@/src/components/ui/Container";
import { Icon } from "@/src/components/ui/Icon";
import { SectionHeading } from "@/src/components/ui/SectionHeading";
import { PRODUCT_SHOWCASE_CONTENT } from "@/src/data/homepage";

/**
 * Three-pane workspace preview matching the Stitch desktop showcase section.
 */
export function ProductShowcaseSection() {
  return (
    <section className="hidden md:block py-section">
      <Container className="flex flex-col gap-2xl">
        <SectionHeading
          title={PRODUCT_SHOWCASE_CONTENT.title}
          description={PRODUCT_SHOWCASE_CONTENT.description}
        />

        <div className="rounded-md border border-border bg-surface shadow-[var(--shadow-card)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Sidebar */}
          <div className="lg:col-span-3 bg-background border-b lg:border-b-0 lg:border-r border-border p-lg flex flex-col gap-md min-w-0">
            <span className="font-label text-label-md text-on-surface-muted">
              {PRODUCT_SHOWCASE_CONTENT.sidebarTitle}
            </span>
            <div className="grid grid-cols-2 lg:flex lg:flex-col gap-xs">
              {PRODUCT_SHOWCASE_CONTENT.documents.map((doc) => (
                <div
                  key={doc.name}
                  className={`flex items-center gap-sm px-md py-sm rounded-base min-w-0 ${
                    doc.active
                      ? "bg-primary-light text-on-primary-light"
                      : "text-on-surface-muted"
                  }`}
                >
                  <Icon name={doc.icon} size={18} />
                  <span
                    className={`truncate ${
                      doc.active
                        ? "font-label text-label-lg"
                        : "font-body text-body-md"
                    }`}
                  >
                    {doc.name}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Main Chat */}
          <div className="lg:col-span-6 p-xl flex flex-col justify-between gap-lg border-b lg:border-b-0 lg:border-r border-border min-w-0">
            <div className="flex flex-col gap-lg">
              <div className="self-end max-w-[80%] rounded-md bg-primary text-on-primary px-lg py-md">
                <p className="font-body text-body-md">
                  {PRODUCT_SHOWCASE_CONTENT.question}
                </p>
              </div>

              <div className="rounded-md bg-background border border-border p-lg flex flex-col gap-md">
                <p className="font-body text-body-md text-on-surface">
                  {PRODUCT_SHOWCASE_CONTENT.answer}
                </p>
                <div className="flex flex-wrap items-center gap-sm">
                  {PRODUCT_SHOWCASE_CONTENT.citations.map((citation) => (
                    <Badge
                      key={citation.label}
                      variant={citation.primary ? "primary-light" : "surface"}
                      className="text-label-md"
                    >
                      {citation.label}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>

            <div className="h-10 rounded-base border border-border bg-background px-md flex items-center justify-between text-on-surface-muted">
              <span className="font-body text-body-sm truncate">
                {PRODUCT_SHOWCASE_CONTENT.inputPlaceholder}
              </span>
              <Icon name="send" size={18} className="text-primary" />
            </div>
          </div>

          {/* Source Panel */}
          <div className="lg:col-span-3 bg-background p-lg flex flex-col gap-md min-w-0">
            <span className="font-label text-label-md text-on-surface">
              {PRODUCT_SHOWCASE_CONTENT.sourcePanelTitle}
            </span>
            <div className="rounded-base border border-border bg-surface p-md flex flex-col gap-xs">
              <span className="font-label text-label-sm text-primary">
                {PRODUCT_SHOWCASE_CONTENT.sourceSectionLabel}
              </span>
              <p className="font-body text-body-sm text-on-surface-muted">
                {PRODUCT_SHOWCASE_CONTENT.sourceQuote}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
