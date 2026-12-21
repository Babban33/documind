import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthScreen } from "@/src/components/auth/AuthScreen";

export const metadata: Metadata = {
  title: "DocuMind — Login & Sign Up",
  description:
    "Sign in or create a DocuMind account to upload documents and ask AI questions.",
};

async function AuthRouteContent({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const resolved = await searchParams;
  const initialMode = resolved.mode === "signup" ? "signup" : "login";
  return <AuthScreen initialMode={initialMode} />;
}

export default function AuthPage({ searchParams }: PageProps<"/auth">) {
  return (
    <Suspense fallback={<AuthScreen initialMode="login" />}>
      <AuthRouteContent searchParams={searchParams} />
    </Suspense>
  );
}
