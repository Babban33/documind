import { Tabs as RadixTabs } from 'radix-ui';
import type { ReactNode } from 'react';

interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  label: string;
  tabs: Tab[];
  /** For a page that has to remember its tab. Otherwise, the tabs do that themselves. */
  selected?: { id: string; onChange: (id: string) => void };
}

export function Tabs({ label, tabs, selected }: TabsProps) {
  return (
    <RadixTabs.Root
      {...(selected
        ? { value: selected.id, onValueChange: selected.onChange }
        : { defaultValue: tabs[0]?.id ?? '' })}
    >
      <RadixTabs.List aria-label={label} className="flex gap-5 border-b border-border">
        {tabs.map(({ id, label: name }) => (
          <RadixTabs.Trigger
            key={id}
            value={id}
            className="-mb-px border-b-2 border-transparent py-2 font-medium text-text-muted hover:text-text data-[state=active]:border-primary data-[state=active]:text-text"
          >
            {name}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {tabs.map(({ id, content }) => (
        <RadixTabs.Content key={id} value={id} className="pt-5">
          {content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}
