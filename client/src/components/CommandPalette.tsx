import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileText, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { fuzzyFilter } from '@/lib/fuzzy';
import type { Document } from '@/stores/useDocumentsStore';
import { cn } from '@/lib/utils';

export interface PaletteCommand {
  id: string;
  label: string;
  /** Shortcut hint shown on the right, e.g. "Ctrl+S". */
  hint?: string;
  /** Extra words the filter matches, e.g. "dark light" for the theme toggle. */
  keywords?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documents: Document[];
  currentDocumentId: string | null;
  onSelectDocument: (doc: Document) => void;
  commands: PaletteCommand[];
  /** Title of the open document, used by "Rename document…". */
  currentTitle?: string;
  onRename?: (title: string) => void;
}

// Enough to find any document by typing; the sidebar still lists them all.
const MAX_DOCUMENT_RESULTS = 50;
const RENAME_COMMAND_ID = 'rename';

type Item =
  | { kind: 'doc'; key: string; doc: Document }
  | { kind: 'cmd'; key: string; cmd: PaletteCommand };

/**
 * Ctrl/Cmd+K quick switcher and command list (v5). Documents are matched by
 * title and tags; commands by label and keywords. Picking a document goes
 * through the same path as the sidebar, so the pending-edit flush applies.
 */
export default function CommandPalette({
  open,
  onOpenChange,
  documents,
  currentDocumentId,
  onSelectDocument,
  commands,
  currentTitle = '',
  onRename,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [mode, setMode] = useState<'search' | 'rename'>('search');
  const [renameValue, setRenameValue] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  // Every open starts fresh.
  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      setMode('search');
    }
  }, [open]);

  const allCommands = useMemo<PaletteCommand[]>(() => {
    if (!onRename) return commands;
    return [
      ...commands,
      {
        id: RENAME_COMMAND_ID,
        label: 'Rename document…',
        keywords: 'title',
        run: () => {
          setRenameValue(currentTitle);
          setMode('rename');
        },
      },
    ];
  }, [commands, onRename, currentTitle]);

  const items = useMemo<Item[]>(() => {
    const docs = fuzzyFilter(documents, query, (d) => `${d.title} ${(d.tags ?? []).join(' ')}`)
      .slice(0, MAX_DOCUMENT_RESULTS)
      .map((doc) => ({ kind: 'doc' as const, key: `doc:${doc.id}`, doc }));
    const cmds = fuzzyFilter(allCommands, query, (c) => `${c.label} ${c.keywords ?? ''}`).map((cmd) => ({
      kind: 'cmd' as const,
      key: `cmd:${cmd.id}`,
      cmd,
    }));
    // With no query, commands come first (a short, fixed list); while
    // searching, documents come first because that is what people look for.
    return query.trim() ? [...docs, ...cmds] : [...cmds, ...docs];
  }, [documents, allCommands, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, items]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    if (item.kind === 'doc') {
      onOpenChange(false);
      onSelectDocument(item.doc);
      return;
    }
    if (item.cmd.id === RENAME_COMMAND_ID) {
      item.cmd.run();
      return;
    }
    onOpenChange(false);
    item.cmd.run();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (items.length ? (Math.min(i, items.length - 1) + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (items.length ? (Math.min(i, items.length - 1) - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(items[activeIndex]);
    }
  };

  const submitRename = (e: React.FormEvent) => {
    e.preventDefault();
    const title = renameValue.trim();
    if (title && onRename) onRename(title);
    onOpenChange(false);
  };

  const optionId = (i: number) => `${listId}-opt-${i}`;
  const firstCmd = items.findIndex((it) => it.kind === 'cmd');
  const firstDoc = items.findIndex((it) => it.kind === 'doc');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[15%] translate-y-0 data-[state=open]:slide-in-from-top-[10%] max-w-xl gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Type to find a document or a command. Use the arrow keys to move and Enter to choose.
        </DialogDescription>

        {mode === 'rename' ? (
          <form onSubmit={submitRename} className="flex items-center gap-2 border-b px-3 py-2 pr-10">
            <label htmlFor={`${listId}-rename`} className="sr-only">
              New title
            </label>
            <input
              id={`${listId}-rename`}
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              placeholder="New title"
            />
            <span className="text-xs text-muted-foreground">Enter to save</span>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b px-3 py-2 pr-10">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                autoFocus
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={items.length ? optionId(activeIndex) : undefined}
                aria-label="Search documents and commands"
                placeholder="Search documents and commands…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Results"
              className="max-h-[min(60vh,24rem)] overflow-y-auto p-1"
            >
              {items.length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">No matches</p>
              )}
              {items.map((item, i) => (
                <div key={item.key}>
                  {(i === firstCmd || i === firstDoc) && (
                    <div
                      className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground"
                      aria-hidden="true"
                    >
                      {item.kind === 'doc' ? 'Documents' : 'Commands'}
                    </div>
                  )}
                  <div
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === activeIndex}
                    data-index={i}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(item)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                      i === activeIndex ? 'bg-accent text-accent-foreground' : '',
                    )}
                  >
                    {item.kind === 'doc' ? (
                      <>
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.doc.title}</span>
                        {item.doc.id === currentDocumentId && (
                          <span className="shrink-0 text-xs text-muted-foreground">open</span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1 truncate">{item.cmd.label}</span>
                        {item.cmd.hint && (
                          <kbd className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                            {item.cmd.hint}
                          </kbd>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
