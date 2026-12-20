import { Icon } from "@/src/components/ui/Icon";
import type { StepItem } from "@/src/data/homepage";

interface StepCardProps {
  step: StepItem;
}

/**
 * Workflow step card displaying step number, icon, heading, and description.
 */
export function StepCard({ step }: StepCardProps) {
  return (
    <article className="rounded-md bg-background border border-border p-lg md:p-xl flex flex-col gap-xs md:gap-md">
      <div className="flex items-center justify-between">
        <span className="font-label text-label-md text-primary md:px-sm md:py-xs md:rounded-sm md:bg-primary-light md:text-on-primary-light">
          {step.stepLabel}
        </span>
        <span className="hidden md:inline-flex text-primary">
          <Icon name={step.icon} size={20} />
        </span>
      </div>
      <h3 className="font-title text-title-sm md:text-title-lg text-on-surface">
        {step.title}
      </h3>
      <p className="font-body text-body-sm md:text-body-md text-on-surface-muted">
        {step.description}
      </p>
    </article>
  );
}
