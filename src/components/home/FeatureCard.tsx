import { Icon } from "@/src/components/ui/Icon";
import type { FeatureItem } from "@/src/data/homepage";

interface FeatureCardProps {
  feature: FeatureItem;
}

/**
 * Feature card matching Stitch desktop vertical cards and mobile horizontal rows.
 */
export function FeatureCard({ feature }: FeatureCardProps) {
  return (
    <article className="h-full rounded-md bg-surface border border-border p-lg md:p-xl flex flex-row md:flex-col items-start gap-md hover:border-border-strong transition-colors duration-state-change ease-state-change">
      <div className="w-9 h-9 md:w-10 md:h-10 rounded-base bg-primary-light text-primary flex items-center justify-center shrink-0">
        <Icon
          name={feature.icon}
          size={20}
          className="w-[18px] h-[18px] md:w-5 md:h-5"
        />
      </div>
      <div className="flex flex-col gap-xs md:gap-md">
        <h3 className="font-title text-title-sm md:text-title-md text-on-surface">
          {feature.title}
        </h3>
        <p className="font-body text-body-sm md:text-body-md text-on-surface-muted">
          {feature.description}
        </p>
      </div>
    </article>
  );
}
