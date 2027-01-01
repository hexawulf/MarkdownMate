import { useCallback, useEffect, useRef } from 'react';
import { createAutosaver, type Autosaver } from '@/lib/autosave';
import { useDocumentsStore } from '@/stores/useDocumentsStore';

interface UseAutosaveOptions {
  /** The document being edited, or null while none is open. */
  documentId: string | null;
  /** The content of that document as it is currently stored. */
  storedContent: string;
  /** The content currently in the editor. */
  content: string;
  debounceMs?: number;
  /**
   * When true, nothing is written for the open document (e.g. "Changed in
   * another tab" waits for the user). Edits are kept, not dropped.
   */
  paused?: boolean;
  /** Called after a successful write of the document that is still open. */
  onSave?: () => void;
  /**
   * Called when a write fails (quota exceeded, storage blocked/corrupted).
   * The failed edit stays pending and is retried; surface it to the user
   * here, or the only signal is a console error and the edit can be lost when
   * the tab closes. Falls back to console.error when not provided.
   */
  onError?: (error: unknown, documentId: string) => void;
}

export function useAutosave({
  documentId,
  storedContent,
  content,
  debounceMs = 500,
  paused = false,
  onSave,
  onError,
}: UseAutosaveOptions) {
  const updateDocument = useDocumentsStore((state) => state.updateDocument);

  // The updatedAt this tab last saw for the open document. A write is only
  // allowed if the stored document still has it, so an edit from another tab
  // that lands between this tab's keystroke and its write is never
  // overwritten silently; the write fails with DocumentConflictError and the
  // caller asks the user (LOGIC-002).
  const expectedUpdatedAt = (id: string): number | undefined => {
    const { currentDocument } = useDocumentsStore.getState();
    return currentDocument?.id === id ? currentDocument.updatedAt : undefined;
  };

  // Latest values for the callbacks the long-lived autosaver holds on to.
  const latest = useRef({ documentId, onSave, onError, updateDocument });
  latest.current = { documentId, onSave, onError, updateDocument };

  const autosaverRef = useRef<Autosaver | null>(null);
  if (autosaverRef.current === null) {
    autosaverRef.current = createAutosaver({
      debounceMs,
      save: (id, text) =>
        latest.current.updateDocument(
          id,
          { content: text },
          // Only the open document is checked; an edit flushed on a switch
          // goes to its document as before.
          { expectedUpdatedAt: id === latest.current.documentId ? expectedUpdatedAt(id) : undefined },
        ),
      onSaved: (id) => {
        if (id === latest.current.documentId) latest.current.onSave?.();
      },
      onError: (error, id) => {
        if (latest.current.onError) {
          latest.current.onError(error, id);
        } else {
          console.error('Failed to autosave:', error);
        }
      },
    });
  }
  const autosaver = autosaverRef.current;

  useEffect(() => {
    autosaver.open(documentId, storedContent);
    if (paused) autosaver.hold();
    else autosaver.release();
    autosaver.change(content);
    // `storedContent` only matters at the moment a document is opened; later
    // updates of it are the autosaver's own writes coming back from the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosaver, documentId, content, paused]);

  // Write the pending edit when the tab is hidden or closed, and on unmount.
  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') void autosaver.flush();
    };
    const flushNow = () => {
      void autosaver.flush();
    };

    document.addEventListener('visibilitychange', flushWhenHidden);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', flushWhenHidden);
      window.removeEventListener('pagehide', flushNow);
      void autosaver.flush();
    };
  }, [autosaver]);

  const saveNow = useCallback(() => autosaver.flush(), [autosaver]);
  const hasPending = useCallback(() => autosaver.hasPending(), [autosaver]);
  /** Drop the held edit; `stored` is the text now in storage (Reload). */
  const discardPending = useCallback((stored: string) => autosaver.discard(stored), [autosaver]);

  return { saveNow, hasPending, discardPending };
}
