import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from './button';
import { classNames } from '../lib/class-names';

interface PageProps {
  title: string;
  actions?: ReactNode;
  onBack?: (() => void) | undefined;
  /** The content fills the page and scrolls by itself. */
  fill?: boolean;
  children: ReactNode;
}

export function Page({ title, actions, onBack, fill = false, children }: PageProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-14 items-center justify-between gap-4 border-b border-border px-6 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <IconButton label="Back" className="-ml-2" onClick={onBack}>
              <ArrowLeft size={18} />
            </IconButton>
          )}
          <h1 className="truncate text-lg font-semibold">{title}</h1>
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className={classNames('min-h-0 grow', !fill && 'overflow-y-auto px-6 py-5')}>
        {children}
      </div>
    </div>
  );
}
