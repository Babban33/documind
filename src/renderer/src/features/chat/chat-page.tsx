import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { ChatMessage, Conversation } from '@shared/domain/chat';
import { useNavigation } from '../../app/navigation';
import { useScrollPosition } from '../../app/scroll-position';
import { Button } from '../../components/button';
import { Page } from '../../components/page';
import { EmptyState, ErrorState, LoadingState } from '../../components/states';
import { request } from '../../lib/api';
import { useDocuments } from '../library/library-queries';
import { useAvailableModels, useChatAction, useConversation } from './chat-queries';
import { Composer } from './composer';
import { ConversationList } from './conversation-list';
import { Answer, Question } from './message';

type Scope = Conversation['scope'];
const wholeLibrary: Scope = { folders: [], documents: [] };

export default function ChatPage() {
  const { route } = useNavigation();
  if (route.area !== 'chat') return null;
  const { conversationId, scope } = route;
  return (
    <Page title="Chat" fill>
      <div className="flex h-full">
        <ConversationList activeId={conversationId} />
        <div className="min-w-0 grow">
          {conversationId === undefined ? (
            <NewConversation key={JSON.stringify(scope)} initialScope={scope ?? wholeLibrary} />
          ) : (
            <OpenConversation key={conversationId} conversationId={conversationId} />
          )}
        </div>
      </div>
    </Page>
  );
}

const toIds = ({ folders, documents }: Scope) => ({
  folderIds: folders.map(({ id }) => id),
  documentIds: documents.map(({ id }) => id),
});

function NewConversation({ initialScope }: { initialScope: Scope }) {
  const { replace, navigate } = useNavigation();
  const [scope, setScope] = useState(initialScope);
  const models = useAvailableModels();
  const documentCount = useDocuments({}, 0, 0).total;
  const ask = useChatAction((text: string) => request('chat.ask', { text, scope: toIds(scope) }));

  if (models.error) return <ErrorState error={models.error} />;
  if (!models.data || documentCount === undefined) return null;
  if (!models.data.llm) {
    return (
      <Guidance
        title="Add a language model first"
        action="Open the settings"
        onAction={() => navigate({ area: 'settings', tab: 'models' })}
      >
        A language model is a file that runs on this computer and writes the answers. The settings
        explain which one suits your computer. Search already works without it.
      </Guidance>
    );
  }
  if (documentCount === 0) {
    return (
      <Guidance
        title="Add documents first"
        action="Open the library"
        onAction={() => navigate({ area: 'library' })}
      >
        Answers come from your own files, and your library is still empty.
      </Guidance>
    );
  }
  return (
    <div className="flex h-full flex-col justify-end px-6 pb-5">
      <div className="my-auto">
        <EmptyState title="Ask about your documents">
          Answers come from your own files and show where each fact was found. You can ask for a
          fact, a comparison or an overview.
        </EmptyState>
      </div>
      {ask.error && <ErrorState error={ask.error} />}
      <Composer
        scope={scope}
        onScopeChange={setScope}
        onStop={ask.isPending ? () => undefined : undefined}
        onAsk={(text) =>
          ask.mutate(text, {
            onSuccess: ({ conversationId }) => replace({ area: 'chat', conversationId }),
          })
        }
      />
    </div>
  );
}

interface GuidanceProps {
  title: string;
  action: string;
  onAction: () => void;
  children: ReactNode;
}

function Guidance({ title, action, onAction, children }: GuidanceProps) {
  return (
    <div className="px-6">
      <EmptyState
        title={title}
        action={
          <Button variant="primary" onClick={onAction}>
            {action}
          </Button>
        }
      >
        {children}
      </EmptyState>
    </div>
  );
}

function OpenConversation({ conversationId }: { conversationId: number }) {
  const { data: conversation, error, refetch } = useConversation(conversationId);
  const [changedScope, setChangedScope] = useState<Scope>();
  const scope = changedScope ?? conversation?.scope ?? wholeLibrary;
  const ask = useChatAction((text: string) =>
    request('chat.ask', { conversationId, text, scope: toIds(scope) }),
  );
  const stop = useChatAction(() => request('chat.stop', { conversationId }));
  const retry = useChatAction(() => request('chat.retry', { conversationId }));
  const failure = ask.error ?? stop.error ?? retry.error;

  if (error) {
    return (
      <div className="p-6">
        <ErrorState error={error} onRetry={() => void refetch()} />
      </div>
    );
  }
  if (!conversation) {
    return (
      <div className="px-6">
        <LoadingState />
      </div>
    );
  }
  const { messages } = conversation;
  const isWriting = messages.at(-1)?.status === 'writing';
  return (
    <div className="flex h-full flex-col gap-3 pb-5">
      <MessageList messages={messages} onRetry={() => retry.mutate(undefined)} />
      <div className="flex flex-col gap-3 px-6">
        {failure && <ErrorState error={failure} />}
        <Composer
          scope={scope}
          onScopeChange={setChangedScope}
          onAsk={(text) => ask.mutate(text)}
          onStop={isWriting ? () => stop.mutate(undefined) : undefined}
        />
      </div>
    </div>
  );
}

function MessageList({ messages, onRetry }: { messages: ChatMessage[]; onRetry: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const scroll = useScrollPosition(scroller);
  const followsEnd = useRef(!scroll.isKnown);
  // Shows new text, unless the person scrolled up to read something.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && followsEnd.current) element.scrollTop = element.scrollHeight;
  }, [messages]);

  return (
    <div
      ref={scroller}
      role="log"
      aria-label="Conversation"
      aria-busy={messages.at(-1)?.status === 'writing'}
      tabIndex={0}
      onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
        followsEnd.current = scrollHeight - scrollTop - clientHeight < 40;
        scroll.save(scrollTop);
      }}
      className="min-h-0 grow overflow-y-auto px-6 -outline-offset-2"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
        {messages.map((message, index) =>
          message.role === 'user' ? (
            <Question key={message.id} message={message} />
          ) : (
            <Answer
              key={message.id}
              message={message}
              question={messages[index - 1]?.text ?? ''}
              onRetry={index === messages.length - 1 ? onRetry : undefined}
            />
          ),
        )}
      </div>
    </div>
  );
}
