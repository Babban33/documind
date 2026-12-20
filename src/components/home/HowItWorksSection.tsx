import { StepCard } from "@/src/components/home/StepCard";
import { Container } from "@/src/components/ui/Container";
import { SectionHeading } from "@/src/components/ui/SectionHeading";
import { HOW_IT_WORKS_CONTENT } from "@/src/data/homepage";

/**
 * Three-step explanation of uploading documents and getting cited answers.
 */
export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="py-2xl md:py-section bg-surface border-y border-border"
    >
      <Container className="flex flex-col gap-xl md:gap-3xl">
        <SectionHeading title={HOW_IT_WORKS_CONTENT.title} />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-md md:gap-2xl items-stretch">
          {HOW_IT_WORKS_CONTENT.steps.map((step) => (
            <StepCard key={step.stepLabel} step={step} />
          ))}
        </div>
      </Container>
    </section>
  );
}
