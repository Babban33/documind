export type AuthMode = "login" | "signup";

export const AUTH_ASIDE_CONTENT = {
  headline: "Turn every document into an instant knowledge base.",
  description:
    "Upload PDFs, text files, and images to extract insights, summarize reports, and verify answers with exact page citations.",
  previewFileName: "Business_Analysis.pdf",
  previewStatus: "Processed",
  previewQuote:
    '"Operating margin improved by 4.2% year-over-year following automated document processing."',
  previewSource: "Source: Page 4 – Financial Summary",
  tagline: "Your Documents, Intelligently Understood.",
} as const;

export const AUTH_COPY = {
  login: {
    tabLabel: "Login",
    heading: "Welcome Back",
    subtitle: "Sign in to continue exploring your documents.",
    submitLabel: "Login",
    loadingLabel: "Signing in...",
    dividerLabel: "OR CONTINUE WITH",
    googleLabel: "Continue with Google",
    switchPrompt: "Don't have an account?",
    switchActionLabel: "Sign up",
    successMessage: "Signed in successfully. Redirecting to My Documents...",
  },
  signup: {
    tabLabel: "Sign Up",
    heading: "Create Your Account",
    subtitle: "Start asking questions about your documents.",
    submitLabel: "Create Account",
    loadingLabel: "Creating account...",
    dividerLabel: "OR SIGN UP WITH",
    googleLabel: "Continue with Google",
    switchPrompt: "Already have an account?",
    switchActionLabel: "Login",
    successMessage:
      "Account created successfully. Redirecting to My Documents...",
  },
} as const;
