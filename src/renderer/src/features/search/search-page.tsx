import { EmptyState } from '../../components/states';
import { Page } from '../../components/page';

export default function SearchPage() {
  return (
    <Page title="Search">
      <EmptyState title="Search inside your documents">
        Find passages by meaning or by exact words.
      </EmptyState>
    </Page>
  );
}
