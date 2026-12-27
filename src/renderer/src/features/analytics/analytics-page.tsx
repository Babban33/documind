import { EmptyState } from '../../components/states';
import { Page } from '../../components/page';

export default function AnalyticsPage() {
  return (
    <Page title="Analytics">
      <EmptyState title="No data tables yet">
        Tables from your spreadsheets and documents will appear here.
      </EmptyState>
    </Page>
  );
}
