/**
 * Debounced autosave that knows which document it is saving.
 *
 * The controller tracks, for the document that is currently open, the content
 * that is known to be stored and the latest content that still has to be
 * written. It guarantees that:
 *
 *  - opening a document never writes it (no bumped "last modified" time),
 *  - switching documents writes the pending edit to the document it belongs to
 *    instead of dropping it,
 *  - a pending edit can be flushed on demand (Ctrl+S, tab hidden, unmount),
 *  - a held edit is never written until the caller releases it (LOGIC-002:
 *    "Changed in another tab" must stop the write, not only show a banner),
 *  - a failed write is kept and retried for the document it belongs to, even
 *    after a switch (LOGIC-004),
 *  - a write to a document that no longer exists is not retried forever
 *    (LOGIC-003),
 *  - writes run one at a time, in order.
 */

export interface AutosaverOptions {
  /** Persist `content` for `documentId`. Must reject when the write fails. */
  save: (documentId: string, content: string) => Promise<void>;
  /** Quiet period after the last change before the write happens. */
  debounceMs?: number;
  onSaved?: (documentId: string) => void;
  onError?: (error: unknown, documentId: string) => void;
}

export interface Autosaver {
  /** Start tracking a document. Flushes any pending edit of the previous one. */
  open: (documentId: string | null, storedContent: string) => void;
  /** Report the current editor content of the open document. */
  change: (content: string) => void;
  /** Write the pending edit now, if there is one (not while held). */
  flush: () => Promise<void>;
  /** Stop writing the open document's edits until `release()`. Edits are kept. */
  hold: () => void;
  /** Allow writes again. Does not write by itself; call `flush()` for that. */
  release: () => void;
  /** Drop the open document's pending edit; `storedContent` is now what is stored. */
  discard: (storedContent: string) => void;
  /**
   * True while an edit is waiting for the debounce timer OR while a write of
   * the open document is still in flight. Callers use this to decide whether
   * the open document has unsaved local state (e.g. before adopting another
   * tab's version).
   */
  hasPending: () => boolean;
}

/** The store's "Document not found": the record is gone, retrying cannot help. */
export function isDocumentGone(error: unknown): boolean {
  return error instanceof Error && error.message === 'Document not found';
}

export function createAutosaver({
  save,
  debounceMs = 500,
  onSaved,
  onError,
}: AutosaverOptions): Autosaver {
  let documentId: string | null = null;
  let storedContent = '';
  let pendingContent: string | null = null;
  let held = false;
  // Writes of the open document that have started and not settled. While a
  // write awaits `save`, `pendingContent` is already null; without this
  // count, `hasPending()` was false in that window, so a cross-tab broadcast
  // was adopted and then silently clobbered by the completing write.
  let inFlight = 0;
  // Edits of other documents whose write failed, by document id. They are
  // retried on the next flush (LOGIC-004).
  const failed = new Map<string, string>();
  // Writes run one at a time. An idle queue starts the next write right away
  // (synchronously), so `save` begins inside the `flush()` call.
  let queue: Promise<void> = Promise.resolve();
  let queued = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const write = (id: string, content: string): Promise<void> => {
    const counts = id === documentId;
    if (counts) inFlight++;
    const task = async () => {
      try {
        await save(id, content);
      } catch (error) {
        if (isDocumentGone(error)) {
          // Nothing to retry into. The caller decides what to do with the text
          // (the editor still shows it).
          failed.delete(id);
        } else if (id === documentId) {
          // Keep the edit for the next change or flush, unless the user has
          // typed something newer in the meantime.
          if (pendingContent === null) pendingContent = content;
        } else if (!failed.has(id)) {
          failed.set(id, content);
        }
        onError?.(error, id);
        return;
      } finally {
        if (counts) inFlight--;
      }
      if (failed.get(id) === content) failed.delete(id);
      if (id === documentId) storedContent = content;
      onSaved?.(id);
    };
    const run = queued === 0 ? task() : queue.then(task);
    queued++;
    // A failed write must not stop the ones queued after it.
    queue = run.then(
      () => {
        queued--;
      },
      () => {
        queued--;
      },
    );
    return run;
  };

  const flush = async (): Promise<void> => {
    clearTimer();
    const writes: Promise<void>[] = [];
    // Older failed edits first, so the open document's newest text lands last.
    for (const [id, content] of [...failed]) {
      failed.delete(id);
      writes.push(write(id, content));
    }
    if (!held && documentId !== null && pendingContent !== null) {
      const content = pendingContent;
      pendingContent = null;
      writes.push(write(documentId, content));
    }
    await Promise.all(writes);
  };

  const open = (nextDocumentId: string | null, nextStoredContent: string) => {
    if (nextDocumentId === documentId) return;

    clearTimer();
    // Leaving a document while it is held (e.g. "Changed in another tab" is
    // open) counts as keeping this tab's edit, as before: it is written.
    held = false;
    if (documentId !== null && pendingContent !== null) {
      failed.set(documentId, pendingContent);
    }
    pendingContent = null;
    documentId = nextDocumentId;
    storedContent = nextStoredContent;
    // Writes the previous document's edit (now in `failed`) to that document.
    void flush();
  };

  const change = (content: string) => {
    if (documentId === null) return;

    clearTimer();

    if (content === storedContent) {
      pendingContent = null;
      return;
    }

    pendingContent = content;
    if (held) return;
    timer = setTimeout(() => {
      void flush();
    }, debounceMs);
  };

  return {
    open,
    change,
    flush,
    hold: () => {
      clearTimer();
      held = true;
    },
    release: () => {
      held = false;
    },
    discard: (nextStoredContent: string) => {
      clearTimer();
      pendingContent = null;
      storedContent = nextStoredContent;
    },
    hasPending: () => pendingContent !== null || inFlight > 0,
  };
}
