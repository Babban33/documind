interface BrandLogoProps {
  size?: "sm" | "md";
}

/**
 * DocuMind brand mark and wordmark shared across header and footer.
 */
export function BrandLogo({ size = "md" }: BrandLogoProps) {
  const isSmall = size === "sm";
  const boxSizeClass = isSmall ? "w-7 h-7" : "w-8 h-8";
  const svgSize = isSmall ? 15 : 18;

  return (
    <span className="inline-flex items-center gap-sm">
      <span
        className={`${boxSizeClass} rounded-base bg-primary flex items-center justify-center text-on-primary shrink-0`}
      >
        <svg
          width={svgSize}
          height={svgSize}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <path d="M9 15l2 2 4-4" />
        </svg>
      </span>
      <span className="font-title text-title-md text-on-surface">DocuMind</span>
    </span>
  );
}
