"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActionButton } from "@/src/components/ui/ActionButton";
import { BrandLogo } from "@/src/components/ui/BrandLogo";
import { Container } from "@/src/components/ui/Container";
import { Icon } from "@/src/components/ui/Icon";
import { AUTH_ROUTES, NAV_LINKS } from "@/src/data/homepage";

/**
 * Sticky top navigation bar with responsive desktop links and mobile drawer.
 */
export function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        toggleButtonRef.current?.focus();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (
        headerRef.current &&
        event.target instanceof Node &&
        !headerRef.current.contains(event.target)
      ) {
        setIsMenuOpen(false);
      }
    };

    const mediaQuery = window.matchMedia("(min-width: 768px)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    mediaQuery.addEventListener("change", handleMediaChange);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
      mediaQuery.removeEventListener("change", handleMediaChange);
    };
  }, [isMenuOpen]);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 bg-surface border-b border-border"
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Container className="h-14 md:h-16 flex items-center justify-between gap-xl">
        <Link
          href="/"
          aria-label="DocuMind home"
          onClick={closeMenu}
          className="rounded-base focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <BrandLogo size="md" />
        </Link>

        <nav aria-label="Primary" className="hidden md:block">
          <ul className="flex items-center gap-xl lg:gap-2xl">
            {NAV_LINKS.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  aria-current={item.isActive ? "page" : undefined}
                  className={`font-label text-label-lg rounded-xs transition-colors duration-state-change ease-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 ${
                    item.isActive
                      ? "text-primary"
                      : "text-on-surface-muted hover:text-on-surface"
                  }`}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden md:flex items-center gap-md">
          <ActionButton href={AUTH_ROUTES.login} variant="secondary" size="sm">
            Login
          </ActionButton>
          <ActionButton href={AUTH_ROUTES.signup} variant="primary" size="sm">
            Get Started
          </ActionButton>
        </div>

        <button
          ref={toggleButtonRef}
          type="button"
          aria-label={
            isMenuOpen ? "Close navigation menu" : "Open navigation menu"
          }
          aria-expanded={isMenuOpen}
          aria-controls="mobile-menu"
          onClick={() => setIsMenuOpen((prev) => !prev)}
          className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-base border border-border bg-surface text-on-surface hover:bg-surface-subtle transition-colors duration-state-change ease-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <Icon name={isMenuOpen ? "close" : "menu"} size={20} />
        </button>
      </Container>

      {isMenuOpen ? (
        <nav
          id="mobile-menu"
          aria-label="Mobile Navigation"
          className="md:hidden bg-surface border-t border-border px-lg py-lg flex flex-col gap-md"
        >
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={item.isActive ? "page" : undefined}
              onClick={closeMenu}
              className={`font-label text-label-lg py-xs rounded-xs transition-colors duration-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 ${
                item.isActive
                  ? "text-primary"
                  : "text-on-surface-muted hover:text-on-surface"
              }`}
            >
              {item.label}
            </a>
          ))}

          <div className="pt-md border-t border-border flex flex-col gap-sm">
            <ActionButton
              href={AUTH_ROUTES.login}
              variant="secondary"
              size="lg"
              fullWidthOnMobile
              onClick={closeMenu}
            >
              Login
            </ActionButton>
            <ActionButton
              href={AUTH_ROUTES.signup}
              variant="primary"
              size="lg"
              fullWidthOnMobile
              onClick={closeMenu}
            >
              Get Started
            </ActionButton>
          </div>
        </nav>
      ) : null}
    </header>
  );
}
