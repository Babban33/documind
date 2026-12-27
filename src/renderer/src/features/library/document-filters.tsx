import { documentTypes } from '@shared/domain/documents';
import { type DocumentFilter, statusFilters } from '@shared/domain/library';
import { Select } from '../../components/field';
import { typeNames } from './document-names';
import { useFolders } from './library-queries';

interface FilterProps {
  filter: DocumentFilter;
  onChange: (filter: DocumentFilter) => void;
}

const statusNames: Record<(typeof statusFilters)[number], string> = {
  ready: 'Ready',
  processing: 'In progress',
  failed: 'Failed',
  missing: 'Original file missing',
};

export function TypeFilter({ filter, onChange }: FilterProps) {
  return (
    <Select
      aria-label="Type"
      value={filter.types?.[0] ?? ''}
      onChange={(event) => {
        const type = documentTypes.find((known) => known === event.target.value);
        onChange({ ...filter, types: type && [type] });
      }}
    >
      <option value="">All types</option>
      {documentTypes.map((type) => (
        <option key={type} value={type}>
          {typeNames[type]}
        </option>
      ))}
    </Select>
  );
}

export function StatusFilter({ filter, onChange }: FilterProps) {
  return (
    <Select
      aria-label="Status"
      value={filter.status ?? ''}
      onChange={(event) =>
        onChange({
          ...filter,
          status: statusFilters.find((known) => known === event.target.value),
        })
      }
    >
      <option value="">All statuses</option>
      {statusFilters.map((status) => (
        <option key={status} value={status}>
          {statusNames[status]}
        </option>
      ))}
    </Select>
  );
}

/** Names every folder with the folders around it. Shows nothing if there are none. */
export function FolderFilter({ filter, onChange }: FilterProps) {
  const folders = useFolders().data ?? [];
  if (folders.length === 0) return null;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (id: number | null): string[] => {
    const folder = id === null ? undefined : byId.get(id);
    return folder ? [...pathOf(folder.parentId), folder.name] : [];
  };
  const options = folders
    .map(({ id }) => ({ id, path: pathOf(id).join(' / ') }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return (
    <Select
      aria-label="Folder"
      className="max-w-64"
      value={filter.folderId ?? ''}
      onChange={(event) =>
        onChange({ ...filter, folderId: Number(event.target.value) || undefined })
      }
    >
      <option value="">All folders</option>
      {options.map(({ id, path }) => (
        <option key={id} value={id}>
          {path}
        </option>
      ))}
    </Select>
  );
}
