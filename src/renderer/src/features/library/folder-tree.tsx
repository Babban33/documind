import { Files, Folder } from 'lucide-react';
import type { FolderItem } from '@shared/domain/library';
import { Tree, type TreeNode } from '../../components/tree';
import { formatNumber } from '../../lib/format';

const allDocuments = 'all';

interface FolderTreeProps {
  folders: FolderItem[];
  folderId: number | undefined;
  onSelect: (folderId: number | undefined) => void;
}

export function FolderTree({ folders, folderId, onSelect }: FolderTreeProps) {
  const childrenOf = Map.groupBy(folders, ({ parentId }) => parentId);
  const toNodes = (parentId: number | null): TreeNode[] =>
    (childrenOf.get(parentId) ?? []).map(({ id, name, total }) => {
      const children = toNodes(id);
      return {
        id: String(id),
        label: name,
        icon: <Folder size={15} aria-hidden className="shrink-0" />,
        detail: formatNumber(total),
        ...(children.length > 0 ? { children } : {}),
      };
    });

  return (
    <Tree
      label="Folders"
      nodes={[
        {
          id: allDocuments,
          label: 'All documents',
          icon: <Files size={15} aria-hidden className="shrink-0" />,
        },
        ...toNodes(null),
      ]}
      selectedId={folderId === undefined ? allDocuments : String(folderId)}
      onSelect={(id) => onSelect(id === allDocuments ? undefined : Number(id))}
    />
  );
}
