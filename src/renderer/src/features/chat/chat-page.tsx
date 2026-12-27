import { EmptyState } from '../../components/states';
import { Page } from '../../components/page';

export default function ChatPage() {
  return (
    <Page title="Chat">
      <EmptyState title="Ask about your documents">
        Answers come from your own files and show where each fact was found.
      </EmptyState>
    </Page>
  );
}
