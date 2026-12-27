import { EmptyState } from '../../components/states';
import { Page } from '../../components/page';

export default function LibraryPage() {
  return (
    <Page title="Library">
      <EmptyState title="No documents yet">Add files or a folder to start.</EmptyState>
    </Page>
  );
}
