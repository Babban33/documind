import type { ReactNode } from 'react';
import { classNames } from '../lib/class-names';

interface PageProps {
  title: string;
  actions?: ReactNode;
  /** The content fills the page and scrolls by itself. */
  fill?: boolean;
  children: ReactNode;
}

export function Page({ title, actions, fill = false, children }: PageProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-14 items-center justify-between gap-4 border-b border-border px-6 py-3">
        <h1 className="truncate text-lg font-semibold">{title}</h1>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className={classNames('min-h-0 grow', !fill && 'overflow-y-auto px-6 py-5')}>
        {children}
      </div>
    </div>
  );
}
