import { Check, ChevronDown } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { classNames } from '../lib/class-names';
import { Button } from './button';

const panel = 'z-10 min-w-44 rounded-lg border border-border bg-surface p-1 shadow-lg';
const entry =
  'rounded-md px-2.5 py-1.5 outline-none data-disabled:opacity-50 data-highlighted:bg-surface-subtle';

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
        <DropdownMenu.Content align="end" sideOffset={4} className={panel}>
          {items.map(({ label, onSelect, danger, disabled }) => (
            <DropdownMenu.Item
              key={label}
              onSelect={onSelect}
              disabled={disabled ?? false}
              className={classNames(entry, danger && 'text-danger')}
            >
              {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface CheckMenuProps {
  /** Names the choice for screen readers. */
  label: string;
  /** Shown if nothing is selected. */
  empty: string;
  options: { id: number; label: string }[];
  selected: number[];
  onChange: (selected: number[]) => void;
}

/** A list that stays open, so that several options can be chosen. */
export function CheckMenu({ label, empty, options, selected, onChange }: CheckMenuProps) {
  const chosen = options.filter(({ id }) => selected.includes(id));
  const text =
    chosen.length > 2 ? `${chosen.length} columns` : chosen.map((item) => item.label).join(', ');
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button aria-label={`${label}: ${text || empty}`} className="max-w-72 px-2.5 font-normal">
          <span className="truncate">{text || empty}</span>
          <ChevronDown size={14} aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className={classNames(panel, 'max-h-80 overflow-y-auto')}
        >
          {options.map((option) => (
            <DropdownMenu.CheckboxItem
              key={option.id}
              checked={selected.includes(option.id)}
              onCheckedChange={(isChecked) =>
                onChange(
                  options
                    .map(({ id }) => id)
                    .filter((id) => (id === option.id ? isChecked : selected.includes(id))),
                )
              }
              // The menu stays open.
              onSelect={(event) => event.preventDefault()}
              className={classNames(entry, 'relative pl-8')}
            >
              <DropdownMenu.ItemIndicator className="absolute top-2 left-2.5">
                <Check size={16} aria-hidden />
              </DropdownMenu.ItemIndicator>
              {option.label}
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
