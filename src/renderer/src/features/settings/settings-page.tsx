import type { ReactNode } from 'react';
import type { Settings } from '@shared/domain/settings';
import { type SettingsTab, settingsTabs, useNavigation } from '../../app/navigation';
import { Page } from '../../components/page';
import { ErrorState, LoadingState } from '../../components/states';
import { Tabs } from '../../components/tabs';
import { DocumentSettings } from './document-settings';
import { GeneralSettings } from './general-settings';
import { ModelSettings } from './model-settings';
import { PerformanceSettings } from './performance-settings';
import { PrivacySettings } from './privacy-settings';
import { useSettings, useUpdateSettings } from './settings-queries';
import { StorageSettings } from './storage-settings';

/** What every part of the settings receives. */
export interface SettingsPartProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
}

const parts: Record<
  SettingsTab,
  { label: string; content: (props: SettingsPartProps) => ReactNode }
> = {
  general: { label: 'General', content: (props) => <GeneralSettings {...props} /> },
  models: {
    label: 'Models',
    content: (props) => (
      <>
        <ModelSettings />
        <PerformanceSettings {...props} />
      </>
    ),
  },
  documents: { label: 'Documents', content: (props) => <DocumentSettings {...props} /> },
  storage: { label: 'Storage', content: () => <StorageSettings /> },
  privacy: { label: 'Privacy', content: (props) => <PrivacySettings {...props} /> },
};

export default function SettingsPage() {
  const { route, replace } = useNavigation();
  const { data: settings, error, refetch } = useSettings();
  const update = useUpdateSettings();
  const tab = (route.area === 'settings' && route.tab) || 'general';

  return (
    <Page title="Settings">
      <div className="flex max-w-3xl flex-col gap-3">
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {update.error && <ErrorState error={update.error} />}
        {!settings && !error && <LoadingState />}
        {settings && (
          <Tabs
            label="Parts of the settings"
            selected={{
              id: tab,
              onChange: (id) =>
                replace({
                  area: 'settings',
                  tab: settingsTabs.find((known) => known === id) ?? 'general',
                }),
            }}
            tabs={settingsTabs.map((id) => ({
              id,
              label: parts[id].label,
              content: (
                <div className="-mt-2 divide-y divide-border">
                  {parts[id].content({ settings, onChange: (changes) => update.mutate(changes) })}
                </div>
              ),
            }))}
          />
        )}
      </div>
    </Page>
  );
}
