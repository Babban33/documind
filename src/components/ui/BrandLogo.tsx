interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
}

const SIZE_MAP = {
  sm: { box: "w-7 h-7", svg: 15, text: "text-title-md" },
  md: { box: "w-8 h-8", svg: 18, text: "text-title-md" },
  lg: { box: "w-9 h-9", svg: 20, text: "text-title-lg" },
} as const;

/**
 * DocuMind brand mark and wordmark shared across marketing and auth views.
 */
export function BrandLogo({ size = "md" }: BrandLogoProps) {
  const config = SIZE_MAP[size];

  return (
    <span className="inline-flex items-center gap-sm">
      <span
        className={`${config.box} rounded-base bg-primary flex items-center justify-center text-on-primary shrink-0`}
      >
        <svg
          width={config.svg}
          height={config.svg}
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
      <span className={`font-title ${config.text} text-on-surface`}>
        DocuMind
      </span>
    </span>
  );
}
