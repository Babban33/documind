import type { Metadata } from "next";
import { AuthScreen } from "@/src/components/auth/AuthScreen";

export const metadata: Metadata = {
  title: "Sign Up — DocuMind",
  description:
    "Create your DocuMind account and start asking questions about your documents.",
};

export default function SignupPage() {
  return <AuthScreen initialMode="signup" />;
}
