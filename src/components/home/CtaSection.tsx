import { ActionButton } from "@/src/components/ui/ActionButton";
import { Container } from "@/src/components/ui/Container";
import { AUTH_ROUTES, FINAL_CTA_CONTENT } from "@/src/data/homepage";

/**
 * Closing call-to-action banner encouraging visitors to create an account.
 */
export function CtaSection() {
  return (
    <section
      id="pricing"
      className="py-2xl md:py-section bg-primary-light border-t border-border"
    >
      <Container className="flex flex-col md:flex-row md:items-center md:justify-between gap-lg md:gap-2xl">
        <div className="flex flex-col gap-xs md:gap-sm">
          <h2 className="font-headline text-headline-md md:text-headline-lg text-on-surface">
            {FINAL_CTA_CONTENT.title}
          </h2>
          <p className="font-body text-body-md md:text-body-lg text-on-surface">
            {FINAL_CTA_CONTENT.description}
          </p>
        </div>

        <ActionButton
          href={AUTH_ROUTES.signup}
          variant="primary"
          size="lg"
          fullWidthOnMobile
          className="shrink-0"
        >
          {FINAL_CTA_CONTENT.ctaLabel}
        </ActionButton>
      </Container>
    </section>
  );
}
