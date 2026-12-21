import type { ReactNode } from "react";

interface FormFieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

/**
 * Accessible form field grouping label, control slot, optional hint, and error message.
 */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: FormFieldProps) {
  return (
    <div className="flex flex-col gap-xs">
      <label htmlFor={id} className="font-label text-label-md text-on-surface">
        {label}
      </label>
      {hint ? (
        <span id={`${id}-hint`} className="font-body text-body-sm text-on-surface-muted">
          {hint}
        </span>
      ) : null}
      {children}
      {error ? (
        <span
          id={`${id}-error`}
          role="alert"
          className="font-body text-body-sm text-error"
        >
          {error}
        </span>
      ) : null}
    </div>
  );
}
