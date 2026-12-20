import type { Metadata } from "next";
import { AuthScreen } from "@/src/components/auth/AuthScreen";

export const metadata: Metadata = {
  title: "Login — DocuMind",
  description: "Sign in to your DocuMind workspace to explore your documents.",
};

export default function LoginPage() {
  return <AuthScreen initialMode="login" />;
}
