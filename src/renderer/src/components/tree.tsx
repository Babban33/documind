import { ChevronRight } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { classNames } from '../lib/class-names';

export interface TreeNode {
  id: string;
  label: string;
  icon?: ReactNode;
  detail?: ReactNode;
  children?: TreeNode[];
}

interface TreeProps {
  label: string;
  nodes: TreeNode[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

interface VisibleNode extends TreeNode {
  level: number;
  parentId: string | undefined;
}

/** A keyboard-accessible tree. Arrow keys move and open or close, as in a file manager. */
export function Tree({ label, nodes, selectedId, onSelect }: TreeProps) {
  // Folders at the first level start open and the ones inside them start closed.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const isNodeOpen = (id: string, level: number) => (level === 1) !== toggled.has(id);

  const flatten = (items: TreeNode[], level: number, parentId?: string): VisibleNode[] =>
    items.flatMap((node) => [
      { ...node, level, parentId },
      ...(node.children && isNodeOpen(node.id, level)
        ? flatten(node.children, level + 1, node.id)
        : []),
    ]);
  const visible = flatten(nodes, 1);
  const focusableId = visible.some(({ id }) => id === selectedId) ? selectedId : visible[0]?.id;

  const toggle = (id: string) =>
    setToggled((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const handleKey = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const node = visible[index];
    if (!node) return;
    const items =
      event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="treeitem"]');
    const focus = (position: number) => items?.[position]?.focus();
    const isParent = Boolean(node.children?.length);
    const isOpen = isNodeOpen(node.id, node.level);

    const actions: Record<string, () => void> = {
      ArrowDown: () => focus(index + 1),
      ArrowUp: () => focus(index - 1),
      Home: () => focus(0),
      End: () => focus(visible.length - 1),
      Enter: () => onSelect(node.id),
      ' ': () => onSelect(node.id),
      ArrowRight: () => {
        if (isParent && !isOpen) toggle(node.id);
        else if (isParent) focus(index + 1);
      },
      ArrowLeft: () => {
        if (isParent && isOpen) toggle(node.id);
        else focus(visible.findIndex(({ id }) => id === node.parentId));
      },
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  return (
    <div role="tree" aria-label={label}>
      {visible.map(({ id, label: name, icon, detail, children, level }, index) => {
        const isParent = Boolean(children?.length);
        const isOpen = isNodeOpen(id, level);
        return (
          <div
            key={id}
            role="treeitem"
            aria-level={level}
            aria-selected={id === selectedId}
            {...(isParent ? { 'aria-expanded': isOpen } : {})}
            tabIndex={id === focusableId ? 0 : -1}
            onClick={() => onSelect(id)}
            onKeyDown={(event) => handleKey(event, index)}
            style={{ paddingLeft: `${(level - 1) * 16 + 4}px` }}
            className={classNames(
              'flex h-7 items-center gap-1.5 rounded-md pr-2 -outline-offset-2',
              id === selectedId
                ? 'bg-primary-soft font-medium text-on-primary-soft'
                : 'hover:bg-surface-subtle',
            )}
          >
            <span
              aria-hidden
              className="flex size-4 shrink-0 items-center justify-center"
              onClick={(event) => {
                if (!isParent) return;
                event.stopPropagation();
                toggle(id);
              }}
            >
              {isParent && (
                <ChevronRight
                  size={14}
                  className={classNames('transition-transform', isOpen && 'rotate-90')}
                />
              )}
            </span>
            {icon}
            <span className="truncate">{name}</span>
            {detail && <span className="ml-auto pl-2 text-text-muted">{detail}</span>}
          </div>
        );
      })}
    </div>
  );
}
