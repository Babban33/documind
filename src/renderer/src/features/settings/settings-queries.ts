import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Settings } from '@shared/domain/settings';
import { request } from '../../lib/api';

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => request('settings.get', {}) });
}

export function useStorage() {
  return useQuery({ queryKey: ['storage'], queryFn: () => request('storage.get', {}) });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<Settings>) => request('settings.update', changes),
    // Shows the change at once. An answer from before must not undo it.
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: ['settings'] });
      queryClient.setQueryData<Settings>(
        ['settings'],
        (settings) => settings && { ...settings, ...changes },
      );
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ['settings'] }),
    onSuccess: (settings) => {
      queryClient.setQueryData(['settings'], settings);
      // The limits decide which models fit.
      return queryClient.invalidateQueries({ queryKey: ['models'] });
    },
  });
}
