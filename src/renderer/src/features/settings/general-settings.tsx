import { useQuery } from '@tanstack/react-query';
import { APP_NAME } from '@shared/app-info';
import type { Settings } from '@shared/domain/settings';
import { Field, Select } from '../../components/field';
import { request } from '../../lib/api';
import type { SettingsPartProps } from './settings-page';

const sizes = [
  [90, 'Small'],
  [100, 'Normal'],
  [115, 'Large'],
  [130, 'Larger'],
  [150, 'Largest'],
] as const;

export function GeneralSettings({ settings, onChange }: SettingsPartProps) {
  const { data: info } = useQuery({
    queryKey: ['app'],
    queryFn: () => request('app.info', {}),
    staleTime: Infinity,
  });
  return (
    <>
      <Field label="Theme">
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.theme}
            onChange={(event) => onChange({ theme: event.target.value as Settings['theme'] })}
          >
            <option value="system">Same as Windows or Linux</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        )}
      </Field>
      <Field label="Size of text and buttons">
        {(attributes) => (
          <Select
            {...attributes}
            value={settings.zoom}
            onChange={(event) => onChange({ zoom: Number(event.target.value) })}
          >
            {sizes.map(([zoom, name]) => (
              <option key={zoom} value={zoom}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {info && (
        <p className="py-3 text-text-muted">
          {APP_NAME} {info.version}
        </p>
      )}
    </>
  );
}
