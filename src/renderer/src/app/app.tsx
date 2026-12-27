import { QueryClientProvider } from '@tanstack/react-query';
import { Component, type ReactNode, useState } from 'react';
import { ErrorState } from '../components/states';
import { createQueryClient } from '../lib/query-client';
import { Layout } from './layout';
import { NavigationProvider } from './navigation';

/** Shows a way to continue when a page fails, instead of an empty window. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | undefined }> {
  override state = { error: undefined };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-6">
        <ErrorState error={this.state.error} onRetry={() => this.setState({ error: undefined })} />
      </div>
    );
  }
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <NavigationProvider>
        <ErrorBoundary>
          <Layout />
        </ErrorBoundary>
      </NavigationProvider>
    </QueryClientProvider>
  );
}
