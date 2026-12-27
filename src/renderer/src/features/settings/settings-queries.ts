import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Settings } from '@shared/domain/settings';
import { request } from '../../lib/api';

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => request('settings.get', {}) });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<Settings>) => request('settings.update', changes),
    onSuccess: (settings) => {
      queryClient.setQueryData(['settings'], settings);
      // The limits decide which models fit.
      return queryClient.invalidateQueries({ queryKey: ['models'] });
    },
  });
}
