import { BrandLogo } from "@/src/components/ui/BrandLogo";
import { Container } from "@/src/components/ui/Container";
import { FOOTER_CONTENT, type FooterLinkItem } from "@/src/data/homepage";

interface FooterLinkGroupProps {
  title: string;
  links: readonly FooterLinkItem[];
  className?: string;
}

function FooterLinkGroup({
  title,
  links,
  className = "",
}: FooterLinkGroupProps) {
  return (
    <div className={`flex flex-col gap-xs md:gap-sm ${className}`.trim()}>
      <span className="font-label text-label-md text-on-surface">{title}</span>
      <ul className="flex flex-col gap-xs md:gap-sm">
        {links.map((link) => (
          <li key={link.label}>
            <a
              href={link.href}
              className="font-body text-body-sm text-on-surface-muted hover:text-on-surface transition-colors duration-state-change rounded-xs focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Site footer matching Stitch 2-column mobile and 4-column desktop link layout.
 */
export function Footer() {
  const combinedMobileCompanyLegalLinks: readonly FooterLinkItem[] = [
    ...FOOTER_CONTENT.companyLinks,
    ...FOOTER_CONTENT.legalLinks,
  ];

  return (
    <footer className="bg-surface border-t border-border py-2xl md:py-3xl">
      <Container className="flex flex-col gap-xl md:gap-2xl">
        {/* Desktop 12-col footer grid */}
        <div className="hidden md:grid grid-cols-12 gap-2xl">
          <div className="col-span-5 flex flex-col gap-sm">
            <BrandLogo size="sm" />
            <p className="font-body text-body-sm text-on-surface-muted">
              {FOOTER_CONTENT.tagline}
            </p>
          </div>

          <FooterLinkGroup
            title="Product"
            links={FOOTER_CONTENT.productLinks}
            className="col-span-2"
          />
          <FooterLinkGroup
            title="Company"
            links={FOOTER_CONTENT.companyLinks}
            className="col-span-2"
          />
          <FooterLinkGroup
            title="Legal"
            links={FOOTER_CONTENT.legalLinks}
            className="col-span-3"
          />
        </div>

        {/* Mobile stacked brand + 2-column link layout */}
        <div className="flex md:hidden flex-col gap-xl">
          <div className="flex flex-col gap-xs">
            <span className="font-title text-title-md text-on-surface">
              DocuMind
            </span>
            <p className="font-body text-body-sm text-on-surface-muted">
              {FOOTER_CONTENT.tagline}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-lg">
            <FooterLinkGroup
              title="Product"
              links={FOOTER_CONTENT.productLinks}
            />
            <FooterLinkGroup
              title="Company & Legal"
              links={combinedMobileCompanyLegalLinks}
            />
          </div>
        </div>

        <div className="pt-lg md:pt-xl border-t border-border flex items-center justify-between">
          <p className="font-body text-body-sm text-on-surface-muted">
            {FOOTER_CONTENT.copyright}
          </p>
        </div>
      </Container>
    </footer>
  );
}
