import { CtaSection } from "@/src/components/home/CtaSection";
import { FeaturesSection } from "@/src/components/home/FeaturesSection";
import { Footer } from "@/src/components/home/Footer";
import { HeroSection } from "@/src/components/home/HeroSection";
import { HowItWorksSection } from "@/src/components/home/HowItWorksSection";
import { Navbar } from "@/src/components/home/Navbar";
import { ProductShowcaseSection } from "@/src/components/home/ProductShowcaseSection";

export default function Home() {
  return (
    <div id="top" className="min-h-screen flex flex-col bg-background text-on-background">
      <Navbar />

      <main className="flex-1">
        <HeroSection />
        <FeaturesSection />
        <HowItWorksSection />
        <ProductShowcaseSection />
        <CtaSection />
      </main>

      <Footer />
    </div>
  );
}
