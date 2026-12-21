import Link from "next/link";
import { Badge } from "@/src/components/ui/Badge";
import { BrandLogo } from "@/src/components/ui/BrandLogo";
import { Icon } from "@/src/components/ui/Icon";
import { AUTH_ASIDE_CONTENT } from "@/src/data/auth";

/**
 * Left-hand brand and product preview panel shown on desktop auth screens.
 */
export function AuthBrandAside() {
  return (
    <aside className="hidden lg:flex bg-primary-light border-r border-border p-3xl flex-col justify-between gap-2xl">
      <div>
        <Link
          href="/"
          aria-label="Back to DocuMind homepage"
          className="inline-flex rounded-base focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <BrandLogo size="lg" />
        </Link>
      </div>

      <div className="max-w-[448px] flex flex-col gap-xl">
        <div className="flex flex-col gap-sm">
          <h2 className="font-headline text-headline-lg text-on-surface">
            {AUTH_ASIDE_CONTENT.headline}
          </h2>
          <p className="font-body text-body-lg text-on-surface">
            {AUTH_ASIDE_CONTENT.description}
          </p>
        </div>

        {/* Mini Document Intelligence Preview Card */}
        <div className="rounded-md bg-surface border border-border p-lg shadow-[var(--shadow-card)] flex flex-col gap-md">
          <div className="flex items-center justify-between gap-sm border-b border-border pb-sm">
            <div className="flex items-center gap-sm min-w-0">
              <Icon name="picture_as_pdf" size={18} className="text-primary" />
              <span className="font-title text-title-sm text-on-surface truncate">
                {AUTH_ASIDE_CONTENT.previewFileName}
              </span>
            </div>
            <Badge variant="success" className="text-label-sm shrink-0">
              {AUTH_ASIDE_CONTENT.previewStatus}
            </Badge>
          </div>

          <p className="font-body text-body-sm text-on-surface">
            {AUTH_ASIDE_CONTENT.previewQuote}
          </p>

          <div className="flex items-center gap-xs">
            <Icon name="bookmark" size={16} className="text-primary" />
            <span className="font-label text-label-md text-on-primary-light">
              {AUTH_ASIDE_CONTENT.previewSource}
            </span>
          </div>
        </div>
      </div>

      <p className="font-label text-label-lg text-on-primary-light">
        {AUTH_ASIDE_CONTENT.tagline}
      </p>
    </aside>
  );
}
