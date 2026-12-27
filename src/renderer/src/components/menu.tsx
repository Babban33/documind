import { DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { classNames } from '../lib/class-names';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** A button that opens a list of actions. `children` is the button. */
export function Menu({ items, children }: { items: MenuItem[]; children: ReactNode }) {
  return (
    // A modal menu would add a style element, which the content security policy blocks.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-10 min-w-44 rounded-lg border border-border bg-surface p-1 shadow-lg"
        >
          {items.map(({ label, onSelect, danger, disabled }) => (
            <DropdownMenu.Item
              key={label}
              onSelect={onSelect}
              disabled={disabled ?? false}
              className={classNames(
                'rounded-md px-2.5 py-1.5 outline-none data-disabled:opacity-50 data-highlighted:bg-surface-subtle',
                danger && 'text-danger',
              )}
            >
              {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
