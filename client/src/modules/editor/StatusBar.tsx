import { useMemo, type ReactNode } from 'react';
import { countMarkdown } from '@/lib/markdown';
import { readingTimeLabel } from '@/lib/readingTime';
import { formatDistanceToNow } from 'date-fns';
import { Circle } from 'lucide-react';

interface StatusBarProps {
  documentTitle: string;
  content: string;
  cursorPosition: { line: number; column: number };
  lastSaved: number | null;
  hasUnsavedChanges: boolean;
  /** Shown first, on phones only (the view switcher lives here below md). */
  leading?: ReactNode;
  /** Text selected in the editor ('' when nothing is selected). */
  selectedText?: string;
  /** Write the pending edit now (the save-state button). */
  onSaveNow?: () => void;
  /** Shortcut hint for saving, e.g. "Ctrl+S". */
  saveShortcut?: string;
}

export function StatusBar({
  documentTitle,
  content,
  cursorPosition,
  lastSaved,
  hasUnsavedChanges,
  leading,
  selectedText = '',
  onSaveNow,
  saveShortcut,
}: StatusBarProps) {
  const stats = useMemo(() => countMarkdown(content), [content]);
  const selectedWords = useMemo(() => (selectedText ? countMarkdown(selectedText).words : 0), [selectedText]);
  const readingTime = readingTimeLabel(stats.words);

  const lastSavedText = useMemo(() => {
    if (!lastSaved) return 'Never saved';
    return `Saved ${formatDistanceToNow(lastSaved, { addSuffix: true })}`;
  }, [lastSaved]);

  const saveHint = saveShortcut ? `Save now (${saveShortcut})` : 'Save now';
  const savedTitle = lastSaved ? `Last saved ${new Date(lastSaved).toLocaleString()}. ${saveHint}` : saveHint;

  return (
    <footer className="no-print print:hidden flex items-center justify-between gap-3 px-3 sm:px-4 py-1.5 text-xs border-t bg-muted/30">
      <div className="flex items-center gap-2 min-w-0">
        {leading && <div className="md:hidden shrink-0">{leading}</div>}
        <span className="font-medium truncate" title={documentTitle}>
          {documentTitle}
        </span>
      </div>

      <div className="flex items-center gap-3 sm:gap-5 text-muted-foreground shrink-0 whitespace-nowrap">
        <span title={selectedWords > 0 ? 'Words selected / in the document' : 'Word count'}>
          {selectedWords > 0 ? `${selectedWords} of ` : ''}
          {stats.words} {stats.words === 1 ? 'word' : 'words'}
        </span>
        {readingTime && (
          <span className="hidden lg:inline" title={`Estimated reading time at 200 words per minute`}>
            {readingTime}
          </span>
        )}
        <span className="hidden xl:inline" title="Character count">
          {stats.characters} {stats.characters === 1 ? 'char' : 'chars'}
        </span>
        <span className="hidden md:inline" title="Cursor position">
          Ln {cursorPosition.line}, Col {cursorPosition.column}
        </span>
        {/* The save state is also the "save now" button (Ctrl/Cmd+S does the same). */}
        <button
          type="button"
          onClick={onSaveNow}
          title={hasUnsavedChanges ? `Unsaved changes. ${saveHint}` : savedTitle}
          aria-label={hasUnsavedChanges ? `Unsaved changes. ${saveHint}` : `${lastSavedText}. ${saveHint}`}
          className={`-mx-1 flex items-center gap-1 rounded px-1 py-0.5 hover:bg-accent hover:text-accent-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
            hasUnsavedChanges ? 'font-medium text-primary' : ''
          }`}
        >
          {hasUnsavedChanges ? (
            <>
              <Circle className="h-2 w-2 fill-current" aria-hidden="true" />
              Unsaved
            </>
          ) : (
            <>
              <span className="sm:hidden">{lastSaved ? 'Saved' : 'Not saved'}</span>
              <span className="hidden sm:inline">{lastSavedText}</span>
            </>
          )}
        </button>
      </div>
    </footer>
  );
}
