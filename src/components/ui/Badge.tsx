import type { ReactNode } from "react";

type BadgeVariant = "success" | "primary-light" | "subtle" | "surface";

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  success: "bg-success-bg text-on-success-bg",
  "primary-light": "bg-primary-light text-on-primary-light",
  subtle: "bg-surface-subtle text-on-surface",
  surface: "bg-surface border border-border text-on-surface",
};

/**
 * Compact pill/tag badge matching Stitch status and source citation styles.
 */
export function Badge({
  children,
  variant = "subtle",
  className = "",
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-xs px-sm py-xs rounded-sm font-label ${BADGE_CLASSES[variant]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
