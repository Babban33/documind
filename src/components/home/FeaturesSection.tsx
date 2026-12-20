import { FeatureCard } from "@/src/components/home/FeatureCard";
import { Container } from "@/src/components/ui/Container";
import { SectionHeading } from "@/src/components/ui/SectionHeading";
import { FEATURES_SECTION_CONTENT } from "@/src/data/homepage";

/**
 * Features grid highlighting core DocuMind capabilities.
 */
export function FeaturesSection() {
  return (
    <section id="features" className="py-2xl md:py-section">
      <Container className="flex flex-col gap-xl md:gap-3xl">
        <SectionHeading
          title={FEATURES_SECTION_CONTENT.title}
          description={FEATURES_SECTION_CONTENT.description}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-md md:gap-xl items-stretch">
          {FEATURES_SECTION_CONTENT.items.map((feature) => (
            <FeatureCard key={feature.id} feature={feature} />
          ))}
        </div>
      </Container>
    </section>
  );
}
