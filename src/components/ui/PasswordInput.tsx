"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Icon } from "@/src/components/ui/Icon";

interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  id: string;
  hasError?: boolean;
}

/**
 * Password input with accessible visibility toggle matching Stitch auth inputs.
 */
export function PasswordInput({
  id,
  hasError = false,
  className = "",
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  const borderClass = hasError
    ? "border-error focus:border-error focus:ring-2 focus:ring-error-bg"
    : "border-border focus:border-primary focus:ring-2 focus:ring-primary-light";

  return (
    <div className="relative flex items-center">
      <input
        id={id}
        type={visible ? "text" : "password"}
        aria-invalid={hasError ? "true" : "false"}
        className={`h-11 lg:h-10 w-full rounded-base border bg-surface pl-md pr-3xl font-body text-body-md text-on-surface placeholder:text-on-surface-muted focus:outline-none transition-colors duration-state-change ease-state-change ${borderClass} ${className}`.trim()}
        {...props}
      />
      <button
        type="button"
        aria-pressed={visible}
        aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible((prev) => !prev)}
        className="absolute right-sm p-xs rounded-xs text-on-surface-muted hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 transition-colors duration-state-change"
      >
        <Icon name={visible ? "visibility_off" : "visibility"} size={18} />
      </button>
    </div>
  );
}
