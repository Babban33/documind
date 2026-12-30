import { useState } from 'react';
import type { Conversation, ScopeItem } from '@shared/domain/chat';
import { Button } from '../../components/button';
import { Dialog } from '../../components/dialog';
import { TextInput } from '../../components/field';
import { formatNumber } from '../../lib/format';
import { useDocuments, useFolders } from '../library/library-queries';

type Scope = Conversation['scope'];

/** Items in different folders often have the same name. */
type ListedItem = ScopeItem & { folderPath?: string | undefined };

const shownDocuments = 50;

export function describeScope({ folders, documents }: Scope): string {
  const names = [...folders, ...documents].map(({ name }) => name);
  if (names.length === 0) return 'All documents';
  const [first = '', second] = names;
  if (names.length === 1) return first;
  return names.length === 2 && second
    ? `${first} and ${second}`
    : `${first} and ${formatNumber(names.length - 1)} more`;
}

interface ScopeDialogProps {
  scope: Scope;
  onChange: (scope: Scope) => void;
  onClose: () => void;
}

/** Chooses the folders and documents that answers may use. */
export function ScopeDialog({ scope, onChange, onClose }: ScopeDialogProps) {
  const [chosen, setChosen] = useState(scope);
  const [name, setName] = useState('');
  const folders = useFolders().data ?? [];
  const folderNames = new Map(folders.map((folder) => [folder.id, folder.name]));
  const documents = useDocuments(name ? { name } : {}, 0, 0);
  const found = Array.from({ length: Math.min(shownDocuments, documents.total ?? 0) }, (_, index) =>
    documents.documentAt(index),
  ).filter((document) => document !== undefined);
  // The chosen documents stay visible when the search does not find them.
  const isFound = new Set(found.map(({ id }) => id));
  const listed: ListedItem[] = [...chosen.documents.filter(({ id }) => !isFound.has(id)), ...found];

  const toggle = (kind: keyof Scope, item: ScopeItem) => {
    const others = chosen[kind].filter(({ id }) => id !== item.id);
    const isChosen = others.length < chosen[kind].length;
    setChosen({
      ...chosen,
      [kind]: isChosen ? others : [...others, { id: item.id, name: item.name }],
    });
  };
  const list = (kind: keyof Scope, label: string, items: ListedItem[]) => (
    <ul aria-label={label} className="max-h-44 overflow-y-auto">
      {items.map((item) => (
        <li key={item.id}>
          <label className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-surface-subtle">
            <input
              type="checkbox"
              className="accent-primary"
              checked={chosen[kind].some(({ id }) => id === item.id)}
              onChange={() => toggle(kind, item)}
            />
            <span className="truncate">
              {item.name}
              {item.folderPath && <span className="text-text-muted"> in {item.folderPath}</span>}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog
      title="Documents to ask about"
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => setChosen({ folders: [], documents: [] })}>
            Use all documents
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onChange(chosen);
              onClose();
            }}
          >
            Done
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-text-muted">
          {chosen.folders.length + chosen.documents.length === 0
            ? 'Answers can use all documents.'
            : `Answers only use ${describeScope(chosen)}.`}
        </p>
        {folders.length > 0 && (
          <section className="flex flex-col gap-1">
            <h3 className="font-medium">Folders</h3>
            {list(
              'folders',
              'Folders',
              folders.map(({ id, name, parentId }) => ({
                id,
                name,
                folderPath: parentId === null ? undefined : folderNames.get(parentId),
              })),
            )}
          </section>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">Documents</h3>
          <TextInput
            type="search"
            aria-label="Find documents by name"
            placeholder="Find by name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {list('documents', 'Documents', listed)}
          {(documents.total ?? 0) > shownDocuments && (
            <p className="text-text-muted">
              These are {shownDocuments} of {formatNumber(documents.total ?? 0)} documents. Enter a
              name to find others.
            </p>
          )}
        </section>
      </div>
    </Dialog>
  );
}
