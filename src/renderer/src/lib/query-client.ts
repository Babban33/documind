import { QueryClient } from '@tanstack/react-query';

export function createQueryClient(): QueryClient {
  // Requests stay on this computer. Without `always`, they would wait for an internet connection.
  return new QueryClient({
    defaultOptions: {
      queries: { networkMode: 'always', retry: false, refetchOnWindowFocus: false },
      mutations: { networkMode: 'always' },
    },
  });
}
