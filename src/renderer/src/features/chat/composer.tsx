import { ArrowUp, FileText, Square } from 'lucide-react';
import { useState } from 'react';
import type { Conversation } from '@shared/domain/chat';
import { Button, IconButton } from '../../components/button';
import { describeScope, ScopeDialog } from './scope-dialog';

interface ComposerProps {
  scope: Conversation['scope'];
  onScopeChange: (scope: Conversation['scope']) => void;
  onAsk: (text: string) => void;
  /** Set while an answer is written. */
  onStop?: (() => void) | undefined;
}

/** The place to write a question, and to choose what it is about. */
export function Composer({ scope, onScopeChange, onAsk, onStop }: ComposerProps) {
  const [text, setText] = useState('');
  const [isChoosing, setChoosing] = useState(false);
  const canAsk = text.trim() !== '' && !onStop;
  const ask = () => {
    if (!canAsk) return;
    onAsk(text.trim());
    setText('');
  };
  return (
    <form
      className="mx-auto w-full max-w-3xl rounded-xl border border-border-strong bg-surface p-2 focus-within:border-primary"
      onSubmit={(event) => {
        event.preventDefault();
        ask();
      }}
    >
      <textarea
        aria-label="Question"
        placeholder="Ask about your documents"
        rows={1}
        maxLength={4000}
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Enter also confirms a word in the input methods of some languages.
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          ask();
        }}
        className="field-sizing-content max-h-48 w-full resize-none bg-transparent px-2 py-1.5 outline-none placeholder:text-text-muted"
      />
      <div className="flex items-center justify-between gap-2">
        <Button variant="quiet" className="min-w-0 shrink px-2" onClick={() => setChoosing(true)}>
          <FileText size={16} aria-hidden className="shrink-0" />
          <span className="truncate">{describeScope(scope)}</span>
        </Button>
        {onStop ? (
          <IconButton label="Stop" className="border border-border-strong" onClick={onStop}>
            <Square size={14} fill="currentColor" />
          </IconButton>
        ) : (
          <IconButton
            label="Ask"
            type="submit"
            disabled={!canAsk}
            className="bg-primary text-on-primary hover:bg-primary-strong hover:text-on-primary"
          >
            <ArrowUp size={18} />
          </IconButton>
        )}
      </div>
      {isChoosing && (
        <ScopeDialog scope={scope} onChange={onScopeChange} onClose={() => setChoosing(false)} />
      )}
    </form>
  );
}
