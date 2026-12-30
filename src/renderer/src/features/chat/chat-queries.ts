import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Conversation } from '@shared/domain/chat';
import { onEvent, request } from '../../lib/api';

// The application refreshes every query that starts with `chat` when a conversation changes.

export function useConversations() {
  return useQuery({ queryKey: ['chat', 'list'], queryFn: () => request('chat.list', {}) });
}

/** Follows an answer while it is written. */
export function useConversation(conversationId: number) {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      onEvent('chat.progress', (progress) => {
        queryClient.setQueryData<Conversation>(
          ['chat', 'conversation', progress.conversationId],
          (conversation) =>
            conversation && {
              ...conversation,
              messages: conversation.messages.map((message) =>
                message.id === progress.message.id ? progress.message : message,
              ),
            },
        );
      }),
    [queryClient],
  );
  return useQuery({
    queryKey: ['chat', 'conversation', conversationId],
    queryFn: () => request('chat.get', { conversationId }),
  });
}

/** Runs a change to a conversation. The application then announces it with an event. */
export function useChatAction<Input, Output>(action: (input: Input) => Promise<Output>) {
  return useMutation({ mutationFn: action });
}

export function useAvailableModels() {
  return useQuery({
    queryKey: ['models', 'available'],
    queryFn: () => request('models.available', {}),
  });
}
