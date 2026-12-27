import { MoreHorizontal, Plus } from 'lucide-react';
import { useState } from 'react';
import type { ConversationItem } from '@shared/domain/chat';
import { useNavigation } from '../../app/navigation';
import { Button, IconButton } from '../../components/button';
import { ConfirmDialog, Dialog } from '../../components/dialog';
import { TextInput } from '../../components/field';
import { Menu } from '../../components/menu';
import { ErrorState } from '../../components/states';
import { request } from '../../lib/api';
import { classNames } from '../../lib/class-names';
import { useChatAction, useConversations } from './chat-queries';

/** All conversations, newest first. */
export function ConversationList({ activeId }: { activeId: number | undefined }) {
  const { navigate } = useNavigation();
  const { data: conversations, error } = useConversations();
  const [renaming, setRenaming] = useState<ConversationItem>();
  const [removing, setRemoving] = useState<ConversationItem>();
  const remove = useChatAction((conversationId: number) =>
    request('chat.remove', { conversationId }),
  );

  return (
    <aside
      aria-label="Conversations"
      className="flex w-56 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border px-3 py-4"
    >
      <Button onClick={() => navigate({ area: 'chat' })}>
        <Plus size={16} aria-hidden />
        New conversation
      </Button>
      {(error ?? remove.error) && <ErrorState error={error ?? remove.error} />}
      <ul className="flex flex-col gap-0.5">
        {conversations?.map((conversation) => (
          <li
            key={conversation.id}
            className={classNames(
              'group flex items-center rounded-md',
              conversation.id === activeId
                ? 'bg-primary-soft font-medium text-on-primary-soft'
                : 'hover:bg-surface-subtle',
            )}
          >
            <button
              type="button"
              title={conversation.title}
              aria-current={conversation.id === activeId ? 'page' : undefined}
              onClick={() => navigate({ area: 'chat', conversationId: conversation.id })}
              className="min-w-0 grow truncate rounded-md px-2 py-1.5 text-left"
            >
              {conversation.title}
            </button>
            <Menu
              items={[
                { label: 'Rename', onSelect: () => setRenaming(conversation) },
                { label: 'Delete', danger: true, onSelect: () => setRemoving(conversation) },
              ]}
            >
              <IconButton
                label={`Actions for ${conversation.title}`}
                className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
              >
                <MoreHorizontal size={16} />
              </IconButton>
            </Menu>
          </li>
        ))}
      </ul>
      {renaming && <RenameDialog conversation={renaming} onClose={() => setRenaming(undefined)} />}
      {removing && (
        <ConfirmDialog
          title="Delete conversation"
          action="Delete"
          onConfirm={() =>
            remove.mutate(removing.id, {
              onSuccess: () => {
                if (removing.id === activeId) navigate({ area: 'chat' });
              },
            })
          }
          onClose={() => setRemoving(undefined)}
        >
          The questions and answers in “{removing.title}” are deleted. Your documents stay.
        </ConfirmDialog>
      )}
    </aside>
  );
}

function RenameDialog(props: { conversation: ConversationItem; onClose: () => void }) {
  const { conversation, onClose } = props;
  const [title, setTitle] = useState(conversation.title);
  const rename = useChatAction(() =>
    request('chat.rename', { conversationId: conversation.id, title: title.trim() }),
  );
  const save = () => rename.mutate(undefined, { onSuccess: onClose });
  return (
    <Dialog
      title="Rename conversation"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={title.trim() === ''} onClick={save}>
            Rename
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim() !== '') save();
        }}
      >
        {rename.error && <ErrorState error={rename.error} />}
        <TextInput
          aria-label="Title"
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
