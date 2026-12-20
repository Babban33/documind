"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AuthBrandAside } from "@/src/components/auth/AuthBrandAside";
import { GoogleButton } from "@/src/components/auth/GoogleButton";
import { BrandLogo } from "@/src/components/ui/BrandLogo";
import { FormField } from "@/src/components/ui/FormField";
import { Icon } from "@/src/components/ui/Icon";
import { PasswordInput } from "@/src/components/ui/PasswordInput";
import { AUTH_ASIDE_CONTENT, AUTH_COPY, type AuthMode } from "@/src/data/auth";

interface AuthScreenProps {
  initialMode?: AuthMode;
  syncRouteOnTabSwitch?: boolean;
}

interface LoginErrors {
  email?: string;
  password?: string;
}

interface SignupErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Please enter your email address.";
  if (!EMAIL_PATTERN.test(trimmed)) {
    return "Please enter a valid email address.";
  }
  return undefined;
}

function getInputClassName(hasError: boolean): string {
  const borderClass = hasError
    ? "border-error focus:border-error focus:ring-2 focus:ring-error-bg"
    : "border-border focus:border-primary focus:ring-2 focus:ring-primary-light";

  return `h-11 lg:h-10 w-full rounded-base border bg-surface px-md font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none transition-colors duration-state-change ease-state-change ${borderClass}`;
}

/**
 * Unified Login and Sign Up experience faithful to Stitch Desktop and Mobile Auth screens.
 */
export function AuthScreen({
  initialMode = "login",
  syncRouteOnTabSwitch = true,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);

  // Login state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [loginTouched, setLoginTouched] = useState<Record<string, boolean>>({});
  const [loginErrors, setLoginErrors] = useState<LoginErrors>({});

  // Sign Up state
  const [fullName, setFullName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [signupTouched, setSignupTouched] = useState<Record<string, boolean>>(
    {}
  );
  const [signupErrors, setSignupErrors] = useState<SignupErrors>({});

  const loginTabRef = useRef<HTMLButtonElement>(null);
  const signupTabRef = useRef<HTMLButtonElement>(null);

  const isLogin = mode === "login";
  const copy = AUTH_COPY[mode];

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setIsSubmitting(false);
    setBannerError(null);
    setBannerSuccess(null);
    setBannerInfo(null);

    if (syncRouteOnTabSwitch && typeof window !== "undefined") {
      const path = window.location.pathname;
      if (path === "/login" || path === "/signup") {
        window.history.replaceState(
          null,
          "",
          nextMode === "login" ? "/login" : "/signup"
        );
      } else if (path === "/auth") {
        window.history.replaceState(null, "", `/auth?mode=${nextMode}`);
      }
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const nextMode: AuthMode = mode === "login" ? "signup" : "login";
      switchMode(nextMode);
      (nextMode === "login" ? loginTabRef : signupTabRef).current?.focus();
    }
  };

  const runLoginFieldValidation = (
    field: keyof LoginErrors,
    value: string
  ): string | undefined => {
    if (field === "email") return validateEmail(value);
    if (!value) return "Please enter your password.";
    return undefined;
  };

  const runSignupFieldValidation = (
    field: keyof SignupErrors,
    values: {
      fullName: string;
      email: string;
      password: string;
      confirmPassword: string;
      acceptedTerms: boolean;
    }
  ): string | undefined => {
    switch (field) {
      case "fullName":
        return values.fullName.trim()
          ? undefined
          : "Please enter your full name.";
      case "email":
        return validateEmail(values.email);
      case "password":
        if (!values.password) return "Please create a password.";
        if (values.password.length < 8) {
          return "Password must be at least 8 characters.";
        }
        return undefined;
      case "confirmPassword":
        if (!values.confirmPassword) return "Please confirm your password.";
        if (values.confirmPassword !== values.password) {
          return "Passwords do not match.";
        }
        return undefined;
      case "terms":
        return values.acceptedTerms
          ? undefined
          : "Please accept the Terms of Service and Privacy Policy.";
    }
  };

  const handleLoginSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    setBannerInfo(null);

    const nextErrors: LoginErrors = {
      email: runLoginFieldValidation("email", loginEmail),
      password: runLoginFieldValidation("password", loginPassword),
    };
    setLoginTouched({ email: true, password: true });
    setLoginErrors(nextErrors);

    if (nextErrors.email) {
      document.getElementById("login-email")?.focus();
      return;
    }
    if (nextErrors.password) {
      document.getElementById("login-password")?.focus();
      return;
    }

    setIsSubmitting(true);
    window.setTimeout(() => {
      setIsSubmitting(false);
      setBannerSuccess(AUTH_COPY.login.successMessage);
    }, 450);
  };

  const handleSignupSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBannerError(null);
    setBannerSuccess(null);
    setBannerInfo(null);

    const snapshot = {
      fullName,
      email: signupEmail,
      password: signupPassword,
      confirmPassword,
      acceptedTerms,
    };

    const nextErrors: SignupErrors = {
      fullName: runSignupFieldValidation("fullName", snapshot),
      email: runSignupFieldValidation("email", snapshot),
      password: runSignupFieldValidation("password", snapshot),
      confirmPassword: runSignupFieldValidation("confirmPassword", snapshot),
      terms: runSignupFieldValidation("terms", snapshot),
    };

    setSignupTouched({
      fullName: true,
      email: true,
      password: true,
      confirmPassword: true,
      terms: true,
    });
    setSignupErrors(nextErrors);

    const fieldOrder: Array<[keyof SignupErrors, string]> = [
      ["fullName", "signup-name"],
      ["email", "signup-email"],
      ["password", "signup-password"],
      ["confirmPassword", "signup-confirm-password"],
      ["terms", "signup-terms"],
    ];

    for (const [key, elementId] of fieldOrder) {
      if (nextErrors[key]) {
        document.getElementById(elementId)?.focus();
        return;
      }
    }

    setIsSubmitting(true);
    window.setTimeout(() => {
      setIsSubmitting(false);
      setBannerSuccess(AUTH_COPY.signup.successMessage);
    }, 450);
  };

  const handlePendingIntegrationNotice = (message: string) => {
    setBannerError(null);
    setBannerSuccess(null);
    setBannerInfo(message);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-background text-on-background">
      <AuthBrandAside />

      <main className="flex flex-col items-center justify-center px-lg py-2xl lg:p-3xl">
        <div className="w-full max-w-[440px] flex flex-col gap-xl">
          {/* Compact Mobile / Tablet Brand Header */}
          <div className="lg:hidden flex flex-col items-center gap-xs text-center">
            <Link
              href="/"
              aria-label="Back to DocuMind homepage"
              className="inline-flex rounded-base focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              <BrandLogo size="lg" />
            </Link>
            <p className="font-body text-body-sm text-on-surface-muted">
              {AUTH_ASIDE_CONTENT.tagline}
            </p>
          </div>

          {/* Auth Mode Switcher */}
          <div
            className="grid grid-cols-2 p-xs rounded-base bg-surface-subtle border border-border"
            role="tablist"
            aria-label="Authentication mode"
            onKeyDown={handleTabKeyDown}
          >
            <button
              ref={loginTabRef}
              id="tab-login"
              role="tab"
              aria-selected={isLogin}
              aria-controls="panel-login"
              tabIndex={isLogin ? 0 : -1}
              type="button"
              onClick={() => switchMode("login")}
              className={`h-10 lg:h-9 rounded-sm font-label text-label-lg transition-colors duration-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 ${
                isLogin
                  ? "bg-surface text-on-surface shadow-[var(--shadow-card)]"
                  : "text-on-surface-muted hover:text-on-surface"
              }`}
            >
              {AUTH_COPY.login.tabLabel}
            </button>

            <button
              ref={signupTabRef}
              id="tab-signup"
              role="tab"
              aria-selected={!isLogin}
              aria-controls="panel-signup"
              tabIndex={!isLogin ? 0 : -1}
              type="button"
              onClick={() => switchMode("signup")}
              className={`h-10 lg:h-9 rounded-sm font-label text-label-lg transition-colors duration-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 ${
                !isLogin
                  ? "bg-surface text-on-surface shadow-[var(--shadow-card)]"
                  : "text-on-surface-muted hover:text-on-surface"
              }`}
            >
              {AUTH_COPY.signup.tabLabel}
            </button>
          </div>

          {/* Auth Card */}
          <section
            aria-labelledby={isLogin ? "login-heading" : "signup-heading"}
            className="rounded-md bg-surface border border-border p-xl lg:p-2xl shadow-[var(--shadow-card)] flex flex-col gap-lg lg:gap-xl"
          >
            <header className="flex flex-col gap-xs">
              <h1
                id={isLogin ? "login-heading" : "signup-heading"}
                className="font-headline text-headline-md text-on-surface"
              >
                {copy.heading}
              </h1>
              <p className="font-body text-body-md text-on-surface-muted">
                {copy.subtitle}
              </p>
            </header>

            {bannerError ? (
              <div
                role="alert"
                className="rounded-base bg-error-bg border border-error p-md flex items-center gap-sm text-on-error-bg"
              >
                <Icon name="error" size={18} />
                <span className="font-body text-body-sm">{bannerError}</span>
              </div>
            ) : null}

            {bannerSuccess ? (
              <div
                role="status"
                className="rounded-base bg-success-bg border border-success p-md flex items-center gap-sm text-on-success-bg"
              >
                <Icon name="check_circle" size={18} />
                <span className="font-body text-body-sm">{bannerSuccess}</span>
              </div>
            ) : null}

            {bannerInfo ? (
              <div
                role="status"
                className="rounded-base bg-primary-light border border-border-strong p-md flex items-center gap-sm text-on-primary-light"
              >
                <Icon name="verified_user" size={18} />
                <span className="font-body text-body-sm">{bannerInfo}</span>
              </div>
            ) : null}

            {isLogin ? (
              <div
                id="panel-login"
                role="tabpanel"
                aria-labelledby="tab-login"
                className="flex flex-col gap-lg lg:gap-xl"
              >
                <form
                  method="POST"
                  noValidate
                  onSubmit={handleLoginSubmit}
                  className="flex flex-col gap-md lg:gap-lg"
                >
                  <FormField
                    id="login-email"
                    label="Email Address"
                    error={loginErrors.email}
                  >
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      value={loginEmail}
                      aria-invalid={loginErrors.email ? "true" : "false"}
                      aria-describedby={
                        loginErrors.email ? "login-email-error" : undefined
                      }
                      placeholder="Enter your email address."
                      onChange={(e) => {
                        const val = e.target.value;
                        setLoginEmail(val);
                        if (loginTouched.email) {
                          setLoginErrors((prev) => ({
                            ...prev,
                            email: runLoginFieldValidation("email", val),
                          }));
                        }
                      }}
                      onBlur={() => {
                        setLoginTouched((prev) => ({ ...prev, email: true }));
                        setLoginErrors((prev) => ({
                          ...prev,
                          email: runLoginFieldValidation("email", loginEmail),
                        }));
                      }}
                      className={getInputClassName(Boolean(loginErrors.email))}
                    />
                  </FormField>

                  <FormField
                    id="login-password"
                    label="Password"
                    error={loginErrors.password}
                  >
                    <PasswordInput
                      id="login-password"
                      name="password"
                      autoComplete="current-password"
                      enterKeyHint="done"
                      required
                      value={loginPassword}
                      hasError={Boolean(loginErrors.password)}
                      aria-describedby={
                        loginErrors.password
                          ? "login-password-error"
                          : undefined
                      }
                      placeholder="Enter your password."
                      onChange={(e) => {
                        const val = e.target.value;
                        setLoginPassword(val);
                        if (loginTouched.password) {
                          setLoginErrors((prev) => ({
                            ...prev,
                            password: runLoginFieldValidation("password", val),
                          }));
                        }
                      }}
                      onBlur={() => {
                        setLoginTouched((prev) => ({
                          ...prev,
                          password: true,
                        }));
                        setLoginErrors((prev) => ({
                          ...prev,
                          password: runLoginFieldValidation(
                            "password",
                            loginPassword
                          ),
                        }));
                      }}
                    />
                  </FormField>

                  <div className="flex items-center justify-between gap-sm">
                    <label
                      htmlFor="login-remember"
                      className="flex items-center gap-sm cursor-pointer"
                    >
                      <input
                        id="login-remember"
                        name="rememberMe"
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded-xs border-border-strong accent-primary"
                      />
                      <span className="font-body text-body-sm text-on-surface-muted">
                        Remember Me
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        handlePendingIntegrationNotice(
                          "Password recovery will be available once authentication backend is connected."
                        )
                      }
                      className="font-label text-label-md text-primary hover:text-primary-dark rounded-xs focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full h-11 lg:h-10 rounded-base bg-primary text-on-primary font-label text-label-lg hover:bg-primary-dark disabled:opacity-75 disabled:cursor-not-allowed flex items-center justify-center gap-sm transition-colors duration-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    <span>
                      {isSubmitting
                        ? AUTH_COPY.login.loadingLabel
                        : AUTH_COPY.login.submitLabel}
                    </span>
                  </button>
                </form>

                <div className="relative flex items-center justify-center">
                  <div className="w-full border-t border-border" />
                  <span className="bg-surface px-sm lg:px-md font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                    {AUTH_COPY.login.dividerLabel}
                  </span>
                  <div className="w-full border-t border-border" />
                </div>

                <GoogleButton
                  label={AUTH_COPY.login.googleLabel}
                  disabled={isSubmitting}
                  onClick={() =>
                    handlePendingIntegrationNotice(
                      "Google sign-in will be available once OAuth is configured."
                    )
                  }
                />

                <p className="text-center font-body text-body-sm text-on-surface-muted">
                  <span>{AUTH_COPY.login.switchPrompt}</span>{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("signup")}
                    className="font-label text-label-md text-primary hover:text-primary-dark rounded-xs focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    {AUTH_COPY.login.switchActionLabel}
                  </button>
                </p>
              </div>
            ) : (
              <div
                id="panel-signup"
                role="tabpanel"
                aria-labelledby="tab-signup"
                className="flex flex-col gap-lg lg:gap-xl"
              >
                <form
                  method="POST"
                  noValidate
                  onSubmit={handleSignupSubmit}
                  className="flex flex-col gap-md"
                >
                  <FormField
                    id="signup-name"
                    label="Full Name"
                    error={signupErrors.fullName}
                  >
                    <input
                      id="signup-name"
                      name="fullName"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      value={fullName}
                      aria-invalid={signupErrors.fullName ? "true" : "false"}
                      aria-describedby={
                        signupErrors.fullName ? "signup-name-error" : undefined
                      }
                      placeholder="Enter your full name."
                      onChange={(e) => {
                        const val = e.target.value;
                        setFullName(val);
                        if (signupTouched.fullName) {
                          setSignupErrors((prev) => ({
                            ...prev,
                            fullName: runSignupFieldValidation("fullName", {
                              fullName: val,
                              email: signupEmail,
                              password: signupPassword,
                              confirmPassword,
                              acceptedTerms,
                            }),
                          }));
                        }
                      }}
                      onBlur={() => {
                        setSignupTouched((prev) => ({
                          ...prev,
                          fullName: true,
                        }));
                        setSignupErrors((prev) => ({
                          ...prev,
                          fullName: runSignupFieldValidation("fullName", {
                            fullName,
                            email: signupEmail,
                            password: signupPassword,
                            confirmPassword,
                            acceptedTerms,
                          }),
                        }));
                      }}
                      className={getInputClassName(
                        Boolean(signupErrors.fullName)
                      )}
                    />
                  </FormField>

                  <FormField
                    id="signup-email"
                    label="Email Address"
                    error={signupErrors.email}
                  >
                    <input
                      id="signup-email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      value={signupEmail}
                      aria-invalid={signupErrors.email ? "true" : "false"}
                      aria-describedby={
                        signupErrors.email ? "signup-email-error" : undefined
                      }
                      placeholder="Enter your email address."
                      onChange={(e) => {
                        const val = e.target.value;
                        setSignupEmail(val);
                        if (signupTouched.email) {
                          setSignupErrors((prev) => ({
                            ...prev,
                            email: runSignupFieldValidation("email", {
                              fullName,
                              email: val,
                              password: signupPassword,
                              confirmPassword,
                              acceptedTerms,
                            }),
                          }));
                        }
                      }}
                      onBlur={() => {
                        setSignupTouched((prev) => ({ ...prev, email: true }));
                        setSignupErrors((prev) => ({
                          ...prev,
                          email: runSignupFieldValidation("email", {
                            fullName,
                            email: signupEmail,
                            password: signupPassword,
                            confirmPassword,
                            acceptedTerms,
                          }),
                        }));
                      }}
                      className={getInputClassName(Boolean(signupErrors.email))}
                    />
                  </FormField>

                  <FormField
                    id="signup-password"
                    label="Password"
                    error={signupErrors.password}
                  >
                    <PasswordInput
                      id="signup-password"
                      name="password"
                      autoComplete="new-password"
                      minLength={8}
                      enterKeyHint="next"
                      required
                      value={signupPassword}
                      hasError={Boolean(signupErrors.password)}
                      aria-describedby={
                        signupErrors.password
                          ? "signup-password-error"
                          : undefined
                      }
                      placeholder="Create a password."
                      onChange={(e) => {
                        const val = e.target.value;
                        setSignupPassword(val);
                        if (signupTouched.password) {
                          setSignupErrors((prev) => ({
                            ...prev,
                            password: runSignupFieldValidation("password", {
                              fullName,
                              email: signupEmail,
                              password: val,
                              confirmPassword,
                              acceptedTerms,
                            }),
                            confirmPassword: signupTouched.confirmPassword
                              ? runSignupFieldValidation("confirmPassword", {
                                  fullName,
                                  email: signupEmail,
                                  password: val,
                                  confirmPassword,
                                  acceptedTerms,
                                })
                              : prev.confirmPassword,
                          }));
                        }
                      }}
                      onBlur={() => {
                        setSignupTouched((prev) => ({
                          ...prev,
                          password: true,
                        }));
                        setSignupErrors((prev) => ({
                          ...prev,
                          password: runSignupFieldValidation("password", {
                            fullName,
                            email: signupEmail,
                            password: signupPassword,
                            confirmPassword,
                            acceptedTerms,
                          }),
                        }));
                      }}
                    />
                  </FormField>

                  <FormField
                    id="signup-confirm-password"
                    label="Confirm Password"
                    error={signupErrors.confirmPassword}
                  >
                    <PasswordInput
                      id="signup-confirm-password"
                      name="confirmPassword"
                      autoComplete="new-password"
                      enterKeyHint="done"
                      required
                      value={confirmPassword}
                      hasError={Boolean(signupErrors.confirmPassword)}
                      aria-describedby={
                        signupErrors.confirmPassword
                          ? "signup-confirm-password-error"
                          : undefined
                      }
                      placeholder="Confirm your password."
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfirmPassword(val);
                        if (signupTouched.confirmPassword) {
                          setSignupErrors((prev) => ({
                            ...prev,
                            confirmPassword: runSignupFieldValidation(
                              "confirmPassword",
                              {
                                fullName,
                                email: signupEmail,
                                password: signupPassword,
                                confirmPassword: val,
                                acceptedTerms,
                              }
                            ),
                          }));
                        }
                      }}
                      onBlur={() => {
                        setSignupTouched((prev) => ({
                          ...prev,
                          confirmPassword: true,
                        }));
                        setSignupErrors((prev) => ({
                          ...prev,
                          confirmPassword: runSignupFieldValidation(
                            "confirmPassword",
                            {
                              fullName,
                              email: signupEmail,
                              password: signupPassword,
                              confirmPassword,
                              acceptedTerms,
                            }
                          ),
                        }));
                      }}
                    />
                  </FormField>

                  <div className="flex flex-col gap-xs pt-xs">
                    <label
                      htmlFor="signup-terms"
                      className="flex items-start gap-sm cursor-pointer"
                    >
                      <input
                        id="signup-terms"
                        name="acceptedTerms"
                        type="checkbox"
                        checked={acceptedTerms}
                        aria-invalid={signupErrors.terms ? "true" : "false"}
                        aria-describedby={
                          signupErrors.terms ? "signup-terms-error" : undefined
                        }
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAcceptedTerms(checked);
                          if (signupTouched.terms) {
                            setSignupErrors((prev) => ({
                              ...prev,
                              terms: runSignupFieldValidation("terms", {
                                fullName,
                                email: signupEmail,
                                password: signupPassword,
                                confirmPassword,
                                acceptedTerms: checked,
                              }),
                            }));
                          }
                        }}
                        className="mt-xs w-4 h-4 rounded-xs border-border-strong accent-primary shrink-0"
                      />
                      <span className="font-body text-body-sm text-on-surface-muted">
                        I agree to the{" "}
                        <Link
                          href="/#terms"
                          className="text-primary hover:underline"
                        >
                          Terms of Service
                        </Link>{" "}
                        and{" "}
                        <Link
                          href="/#privacy"
                          className="text-primary hover:underline"
                        >
                          Privacy Policy
                        </Link>
                        .
                      </span>
                    </label>
                    {signupErrors.terms ? (
                      <span
                        id="signup-terms-error"
                        role="alert"
                        className="font-body text-body-sm text-error"
                      >
                        {signupErrors.terms}
                      </span>
                    ) : null}
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full h-11 lg:h-10 rounded-base bg-primary text-on-primary font-label text-label-lg hover:bg-primary-dark disabled:opacity-75 disabled:cursor-not-allowed transition-colors duration-state-change focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    {isSubmitting
                      ? AUTH_COPY.signup.loadingLabel
                      : AUTH_COPY.signup.submitLabel}
                  </button>
                </form>

                <div className="relative flex items-center justify-center">
                  <div className="w-full border-t border-border" />
                  <span className="bg-surface px-sm lg:px-md font-label text-label-sm text-on-surface-muted whitespace-nowrap">
                    {AUTH_COPY.signup.dividerLabel}
                  </span>
                  <div className="w-full border-t border-border" />
                </div>

                <GoogleButton
                  label={AUTH_COPY.signup.googleLabel}
                  disabled={isSubmitting}
                  onClick={() =>
                    handlePendingIntegrationNotice(
                      "Google sign-up will be available once OAuth is configured."
                    )
                  }
                />

                <p className="text-center font-body text-body-sm text-on-surface-muted">
                  <span>{AUTH_COPY.signup.switchPrompt}</span>{" "}
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="font-label text-label-md text-primary hover:text-primary-dark rounded-xs focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    {AUTH_COPY.signup.switchActionLabel}
                  </button>
                </p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
