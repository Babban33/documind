import { HeroProductPreview } from "@/src/components/home/HeroProductPreview";
import { ActionButton } from "@/src/components/ui/ActionButton";
import { Container } from "@/src/components/ui/Container";
import { Icon } from "@/src/components/ui/Icon";
import { AUTH_ROUTES, HERO_CONTENT } from "@/src/data/homepage";

/**
 * Primary hero section introducing DocuMind and its live document Q&A preview.
 */
export function HeroSection() {
  return (
    <section className="py-2xl md:py-4xl bg-surface border-b border-border">
      <Container className="grid grid-cols-1 lg:grid-cols-12 gap-xl lg:gap-3xl items-center">
        <div className="lg:col-span-5 flex flex-col gap-xl">
          <div className="flex flex-col gap-md md:gap-lg">
            <h1
              id="main-content"
              tabIndex={-1}
              className="font-display text-display-lg-mobile md:text-display-lg text-on-surface text-balance focus:outline-none"
            >
              {HERO_CONTENT.headline}
            </h1>
            <p className="font-body text-body-md md:text-body-lg text-on-surface-muted text-pretty">
              {HERO_CONTENT.description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-sm sm:gap-md">
            <ActionButton
              href={AUTH_ROUTES.signup}
              variant="primary"
              size="lg"
              fullWidthOnMobile
            >
              <span>{HERO_CONTENT.primaryCtaLabel}</span>
              <Icon name="arrow_forward" size={18} />
            </ActionButton>
            <ActionButton
              href={HERO_CONTENT.secondaryCtaHref}
              variant="secondary"
              size="lg"
              fullWidthOnMobile
            >
              <span>{HERO_CONTENT.secondaryCtaLabel}</span>
            </ActionButton>
          </div>

          <p className="flex items-center gap-xs md:gap-sm font-body text-body-sm text-on-surface-muted">
            <Icon name="verified_user" size={16} className="text-primary" />
            <span>{HERO_CONTENT.trustNote}</span>
          </p>
        </div>

        <div className="lg:col-span-7">
          <HeroProductPreview />
        </div>
      </Container>
    </section>
  );
}
