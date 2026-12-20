interface SectionHeadingProps {
  title: string;
  description?: string;
  className?: string;
}

/**
 * Consistent section heading block for marketing sections.
 */
export function SectionHeading({
  title,
  description,
  className = "",
}: SectionHeadingProps) {
  return (
    <div className={`max-w-[672px] flex flex-col gap-xs md:gap-sm ${className}`.trim()}>
      <h2 className="font-headline text-headline-md md:text-headline-lg text-on-surface">
        {title}
      </h2>
      {description ? (
        <p className="font-body text-body-md md:text-body-lg text-on-surface-muted">
          {description}
        </p>
      ) : null}
    </div>
  );
}
