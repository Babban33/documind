import type { IconName } from "@/src/components/ui/Icon";

export interface NavItem {
  label: string;
  href: string;
  isActive?: boolean;
}

export interface FeatureItem {
  id: string;
  icon: IconName;
  title: string;
  description: string;
}

export interface StepItem {
  stepLabel: string;
  icon: IconName;
  title: string;
  description: string;
}

export interface PreviewDocumentItem {
  name: string;
  icon: IconName;
  active?: boolean;
}

export interface FooterLinkItem {
  label: string;
  href: string;
}

export const AUTH_ROUTES = {
  login: "/login",
  signup: "/signup",
} as const;

export const NAV_LINKS: readonly NavItem[] = [
  { label: "Home", href: "#top", isActive: true },
  { label: "Features", href: "#features" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Pricing", href: "#pricing" },
];

export const HERO_CONTENT = {
  headline: "Your Documents. Your Questions. Instant Answers.",
  description:
    "Upload your PDFs, text files, and images. Let DocuMind understand your documents and give you accurate, context-aware answers in seconds.",
  primaryCtaLabel: "Get Started",
  secondaryCtaLabel: "Explore Features",
  secondaryCtaHref: "#features",
  trustNote: "One intelligent workspace for all your documents.",
} as const;

export const HERO_PREVIEW_DATA = {
  fileName: "Project_Proposal.pdf",
  statusLabel: "Processed",
  fileMeta: "12 pages · 2.4 MB",
  previewLabel: "Document Preview",
  pageLabel: "Page 3 of 12",
  sectionHeading: "1.2 Project Objectives",
  excerptBeforeFirstHighlight: "The primary initiative focuses on ",
  firstHighlight: "improving operational efficiency",
  excerptBetweenHighlights: " across regional teams while ",
  secondHighlight: "reducing overall project costs",
  excerptAfterSecondHighlight: " by 18% in Q3.",
  excerptSecondary:
    "Secondary milestones target customer satisfaction through faster response SLAs.",
  question: "What are the main objectives of this project?",
  assistantName: "DocuMind Assistant",
  desktopAnswerIntro: "The document identifies three primary objectives:",
  desktopBullets: [
    "Improve operational efficiency.",
    "Reduce overall project costs.",
    "Enhance customer satisfaction.",
  ],
  mobileAnswerSummary:
    "The document identifies three primary objectives: improve operational efficiency, reduce overall project costs, and enhance customer satisfaction.",
  desktopSources: [
    { label: "Page 3 – Project Objectives", primary: true },
    { label: "Page 5 – Expected Outcomes", primary: false },
  ],
  mobileSources: [
    { label: "Page 3 – Objectives", primary: true },
    { label: "Page 5 – Outcomes", primary: false },
  ],
} as const;

export const FEATURES_SECTION_CONTENT = {
  title: "Everything You Need to Understand Your Documents",
  description:
    "Turn static documents into interactive knowledge with the power of AI.",
  items: [
    {
      id: "smart-upload",
      icon: "upload_file",
      title: "Smart Document Upload",
      description:
        "Upload PDFs, text files, and images through a simple drag-and-drop interface.",
    },
    {
      id: "ai-conversations",
      icon: "chat_bubble_outline",
      title: "AI-Powered Conversations",
      description:
        "Ask questions in natural language and interact with your documents through an intelligent AI assistant.",
    },
    {
      id: "context-answers",
      icon: "manage_search",
      title: "Context-Aware Answers",
      description:
        "Get relevant answers based on your document content, with references to the original source.",
    },
    {
      id: "document-management",
      icon: "folder_open",
      title: "Document Management",
      description:
        "Keep your documents organized, access them easily, and start conversations whenever you need.",
    },
  ] satisfies readonly FeatureItem[],
} as const;

export const HOW_IT_WORKS_CONTENT = {
  title: "Get Answers in Three Simple Steps",
  steps: [
    {
      stepLabel: "Step 1",
      icon: "cloud_upload",
      title: "Upload Your Documents",
      description: "Upload your PDF, TXT, or image files to DocuMind.",
    },
    {
      stepLabel: "Step 2",
      icon: "forum",
      title: "Ask Your Questions",
      description:
        "Start a conversation with your AI assistant and ask anything about your documents.",
    },
    {
      stepLabel: "Step 3",
      icon: "fact_check",
      title: "Get Instant Insights",
      description:
        "Receive intelligent answers with relevant document references.",
    },
  ] satisfies readonly StepItem[],
} as const;

export const PRODUCT_SHOWCASE_CONTENT = {
  title: "Experience a Smarter Way to Work with Documents",
  description:
    "Switch effortlessly between files, ask follow-up questions in context, and verify every answer against highlighted source passages.",
  sidebarTitle: "Your Documents",
  documents: [
    {
      name: "Business_Analysis.pdf",
      icon: "picture_as_pdf",
      active: true,
    },
    {
      name: "Project_Proposal.pdf",
      icon: "picture_as_pdf",
    },
    {
      name: "Research_Notes.txt",
      icon: "description",
    },
    {
      name: "Product_Requirements.pdf",
      icon: "picture_as_pdf",
    },
  ] satisfies readonly PreviewDocumentItem[],
  question: "Summarize the Q3 revenue risks mentioned in Business_Analysis.pdf.",
  answer:
    "The analysis highlights two primary Q3 risks: extended enterprise procurement cycles (averaging 42 days) and delayed APAC onboarding.",
  citations: [
    { label: "Page 7 – Revenue Risks", primary: true },
    { label: "Page 11 – Regional Outlook", primary: false },
  ],
  inputPlaceholder: "Ask anything about your document...",
  sourcePanelTitle: "Source Reference",
  sourceSectionLabel: "Page 7 · Section 3.1",
  sourceQuote:
    '"Enterprise procurement cycles lengthened from 31 to 42 days during the third quarter..."',
} as const;

export const FINAL_CTA_CONTENT = {
  title: "Ready to Make Your Documents Smarter?",
  description: "Stop searching through pages. Start getting answers.",
  ctaLabel: "Get Started for Free",
} as const;

export const FOOTER_CONTENT = {
  tagline: "Your Documents, Intelligently Understood.",
  copyright: "© 2026 DocuMind. All rights reserved.",
  productLinks: [
    { label: "Features", href: "#features" },
    { label: "How It Works", href: "#how-it-works" },
    { label: "Pricing", href: "#pricing" },
  ] satisfies readonly FooterLinkItem[],
  companyLinks: [
    { label: "About", href: "#about" },
    { label: "Contact", href: "#contact" },
  ] satisfies readonly FooterLinkItem[],
  legalLinks: [
    { label: "Privacy Policy", href: "#privacy" },
    { label: "Terms and Conditions", href: "#terms" },
  ] satisfies readonly FooterLinkItem[],
} as const;
