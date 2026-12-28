import { type ComponentProps, type ReactNode, useId } from 'react';
import { classNames } from '../lib/class-names';

const control =
  'h-8 rounded-md border border-border-strong bg-surface px-2.5 text-text placeholder:text-text-muted disabled:opacity-50';

export function TextInput({ className, ...props }: ComponentProps<'input'>) {
  return <input className={classNames(control, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={classNames(control, 'pr-1', className)} {...props} />;
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  /** Receives the attributes that connect the control to its label and hint. */
  children: (attributes: { id: string; 'aria-describedby'?: string }) => ReactNode;
}

interface ActionFieldProps {
  title: string;
  children: ReactNode;
  /** The button. It needs a name that is clear without the title. */
  action: ReactNode;
}

/** An action with its explanation on the left and its button on the right. */
export function ActionField({ title, children, action }: ActionFieldProps) {
  return (
    <section aria-label={title} className="flex items-start justify-between gap-8 py-3">
      <div className="max-w-prose">
        <h2 className="font-medium">{title}</h2>
        <p className="text-text-muted">{children}</p>
      </div>
      {action}
    </section>
  );
}

/** A setting with its name and explanation on the left and its control on the right. */
export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex items-start justify-between gap-8 py-3">
      <div className="max-w-prose">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && (
          <p id={hintId} className="text-text-muted">
            {hint}
          </p>
        )}
      </div>
      {children({ id, ...(hint ? { 'aria-describedby': hintId } : {}) })}
    </div>
  );
}
