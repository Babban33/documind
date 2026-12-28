import { FilePlus, FolderPlus } from 'lucide-react';
import { Button } from '../../components/button';
import { request } from '../../lib/api';
import { useLibraryAction } from './library-queries';

/** Lets the person choose files or a folder in the dialog of the system. */
export function useAddDocuments() {
  const files = useLibraryAction(() => request('import.chooseFiles', {}));
  const folder = useLibraryAction(() => request('import.chooseFolder', {}));
  return {
    chooseFiles: () => files.mutate(undefined),
    chooseFolder: () => folder.mutate(undefined),
    isChoosing: files.isPending || folder.isPending,
    error: files.error ?? folder.error,
  };
}

export function AddButtons({ add }: { add: ReturnType<typeof useAddDocuments> }) {
  return (
    <>
      <Button onClick={add.chooseFolder} disabled={add.isChoosing}>
        <FolderPlus size={16} aria-hidden />
        Add folder
      </Button>
      <Button variant="primary" onClick={add.chooseFiles} disabled={add.isChoosing}>
        <FilePlus size={16} aria-hidden />
        Add files
      </Button>
    </>
  );
}
