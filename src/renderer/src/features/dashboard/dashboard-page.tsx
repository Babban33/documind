import { EmptyState } from '../../components/states';
import { Page } from '../../components/page';

export default function DashboardPage() {
  return (
    <Page title="Home">
      <EmptyState title="Your library is empty">
        Documents that you add will be summarised here.
      </EmptyState>
    </Page>
  );
}
