import Link from "next/link";
import type { ReactNode } from "react";

type ButtonVariant = "primary" | "secondary";
type ButtonSize = "sm" | "lg";

interface ActionButtonProps {
  href: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidthOnMobile?: boolean;
  className?: string;
  onClick?: () => void;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-on-primary hover:bg-primary-dark active:bg-primary-dark",
  secondary:
    "bg-surface border border-border text-on-surface hover:bg-surface-subtle hover:border-border-strong active:bg-surface-subtle",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-9 px-lg",
  lg: "h-11 px-xl",
};

/**
 * Navigation action link styled identically to Stitch button tokens.
 */
export function ActionButton({
  href,
  children,
  variant = "primary",
  size = "lg",
  fullWidthOnMobile = false,
  className = "",
  onClick,
}: ActionButtonProps) {
  const widthClass = fullWidthOnMobile ? "w-full sm:w-auto" : "";
  const classes = [
    "inline-flex items-center justify-center gap-sm rounded-base font-label text-label-lg",
    "transition-colors duration-state-change ease-state-change",
    "focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2",
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    widthClass,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (href.startsWith("#")) {
    return (
      <a href={href} className={classes} onClick={onClick}>
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes} onClick={onClick}>
      {children}
    </Link>
  );
}
