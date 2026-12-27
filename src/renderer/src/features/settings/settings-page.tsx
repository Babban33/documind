import type { Settings } from '@shared/domain/settings';
import { Field, Select } from '../../components/field';
import { Page } from '../../components/page';
import { ErrorState, LoadingState } from '../../components/states';
import { ModelSettings } from './model-settings';
import { PerformanceSettings } from './performance-settings';
import { RecognitionLanguages } from './recognition-languages';
import { useSettings, useUpdateSettings } from './settings-queries';

export default function SettingsPage() {
  const { data: settings, error, refetch } = useSettings();
  const update = useUpdateSettings();

  return (
    <Page title="Settings">
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      {update.error && <ErrorState error={update.error} />}
      {!settings && !error && <LoadingState />}
      {settings && (
        <div className="max-w-3xl divide-y divide-border">
          <Field label="Theme">
            {(attributes) => (
              <Select
                {...attributes}
                value={settings.theme}
                onChange={(event) =>
                  update.mutate({ theme: event.target.value as Settings['theme'] })
                }
              >
                <option value="system">Same as Windows or Linux</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            )}
          </Field>
          <ModelSettings />
          <PerformanceSettings settings={settings} onChange={(changes) => update.mutate(changes)} />
          <RecognitionLanguages
            selected={settings.ocrLanguages}
            onChange={(changes) => update.mutate(changes)}
          />
        </div>
      )}
    </Page>
  );
}
