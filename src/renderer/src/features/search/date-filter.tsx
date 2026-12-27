import type { DocumentFilter } from '@shared/domain/library';
import { TextInput } from '../../components/field';

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** The local day of a time, in the form that date inputs use. */
function toDay(time: number | undefined): string {
  if (time === undefined) return '';
  const date = new Date(time);
  const year = String(date.getFullYear()).padStart(4, '0');
  return `${year}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

const toTime = (day: string, time: string) =>
  day === '' ? undefined : new Date(`${day}T${time}`).getTime();

interface DateFilterProps {
  filter: DocumentFilter;
  onChange: (filter: DocumentFilter) => void;
}

/** Limits a search to files that were last changed between two days. */
export function DateFilter({ filter, onChange }: DateFilterProps) {
  return (
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">Last changed</legend>
      <label className="flex items-center gap-2 text-text-muted">
        Changed from
        <TextInput
          type="date"
          value={toDay(filter.modifiedFrom)}
          onChange={({ target }) =>
            onChange({ ...filter, modifiedFrom: toTime(target.value, '00:00:00') })
          }
        />
      </label>
      <label className="flex items-center gap-2 text-text-muted">
        to
        <TextInput
          type="date"
          value={toDay(filter.modifiedTo)}
          onChange={({ target }) =>
            onChange({ ...filter, modifiedTo: toTime(target.value, '23:59:59.999') })
          }
        />
      </label>
    </fieldset>
  );
}
