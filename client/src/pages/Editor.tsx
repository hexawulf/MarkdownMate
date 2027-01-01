import { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import type { PaletteCommand } from '@/components/CommandPalette';
import {
  BROADCAST_NAME,
  DocumentConflictError,
  TAB_ID,
  useDocumentsStore,
  type DocBroadcast,
  type Document,
} from '@/stores/useDocumentsStore';
import { isDocumentGone } from '@/lib/autosave';
import { DocumentsSidebar } from '@/components/DocumentsSidebar';
import { SplitView, type ViewMode } from '@/modules/editor/SplitView';
import { StatusBar } from '@/modules/editor/StatusBar';
import { ViewModeSwitcher } from '@/modules/editor/ViewModeSwitcher';
import { Button } from '@/components/ui/button';
import { useAutosave } from '@/hooks/useAutosave';
import { useKeyboardShortcuts, createEditorShortcuts, formatShortcut } from '@/hooks/useKeyboardShortcuts';
import { exportAsMarkdown, exportAsHtml, exportAsPdf } from '@/lib/export';
import { exportAllDocuments, readImportFiles, ensurePersistentStorage } from '@/lib/backup';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Command, Download, Settings, Moon, Sun, HelpCircle, Info, PanelLeft } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/use-toast';
import { AboutModal } from '@/modules/about';
import { SettingsDialog } from '@/modules/settings/SettingsDialog';
import { DEFAULT_SETTINGS, readSettings, writeSetting, type EditorSettings } from '@/lib/settings';

// The palette is only needed once someone opens it (Ctrl/Cmd+K or the header
// button), so it is its own chunk.
const CommandPalette = lazy(() => import('@/components/CommandPalette'));

export default function Editor() {
  const { documents, loadDocuments, createDocument, importDocuments, restoreDocument, currentDocument, setCurrentDocument, hasLoadedInitialDocuments, getDocument, dbBlocked } = useDocumentsStore();
  const [content, setContent] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'editor' : 'split',
  );
  const [cursorPosition, setCursorPosition] = useState({ line: 1, column: 1 });
  const [selectedText, setSelectedText] = useState('');
  const [lastSaved, setLastSaved] = useState<number | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [helpDialogOpen, setHelpDialogOpen] = useState(false);
  const [aboutDialogOpen, setAboutDialogOpen] = useState(false);
  // MM-12: below the md breakpoint the sidebar is a slide-over panel.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Editor settings, remembered per browser (lib/settings.ts).
  const [settings, setSettings] = useState<EditorSettings>(readSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Mount the lazy palette on first use only, then keep it mounted.
  const [paletteLoaded, setPaletteLoaded] = useState(false);
  const openPalette = useCallback(() => {
    setPaletteLoaded(true);
    setPaletteOpen(true);
  }, []);
  const handleSettingChange = useCallback(<K extends keyof EditorSettings>(key: K, value: EditorSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    writeSetting(key, value);
  }, []);
  const handleResetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof EditorSettings)[]) {
      writeSetting(key, DEFAULT_SETTINGS[key]);
    }
  }, []);
  // MM-02: set when another tab changed the open document while this tab has an
  // unsaved edit. Autosave is paused until the user chooses.
  const [externalChange, setExternalChange] = useState(false);
  // LOGIC-003: set when another tab moved the open document to the trash or
  // deleted it. Nothing is written until the user picks what to do.
  const [openDocRemoved, setOpenDocRemoved] = useState<'trashed' | 'deleted' | null>(null);
  
  const { theme, toggleTheme, setTheme } = useTheme();
  const { toast } = useToast();

  const handleSelectDocument = useCallback((doc: Document) => {
    // MM-07: selecting the document that is already open is a no-op, so a
    // pending (debounced) edit is not clobbered by resetting to stored text.
    if (currentDocument?.id === doc.id) return;
    // Both banners are about the document being left.
    setExternalChange(false);
    setOpenDocRemoved(null);
    setCurrentDocument(doc);
    setContent(doc.content);
    setLastSaved(doc.updatedAt);
    setHasUnsavedChanges(false);
  }, [setCurrentDocument, currentDocument]);

  // Escape closes the mobile documents panel.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  // Load documents on mount
  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Auto-create a document whenever the list is empty after the initial load
  // (first visit, or the user deleted the last document). A ref guards against
  // firing twice while a creation is in flight, but it is cleared once a
  // document exists again so a later empty state still recovers (MM-01).
  const autoCreating = useRef(false);
  useEffect(() => {
    if (!hasLoadedInitialDocuments) return;
    if (documents.length > 0 || currentDocument) {
      autoCreating.current = false;
      return;
    }
    if (autoCreating.current) return;
    autoCreating.current = true;
    createDocument('Untitled Document', '# Welcome to MarkdownMate\n\nStart writing...')
      .then(handleSelectDocument)
      .catch((error) => {
        autoCreating.current = false;
        console.error('Failed to create the first document:', error);
      });
  }, [hasLoadedInitialDocuments, documents, currentDocument, createDocument, handleSelectDocument]);

  // Set initial document after load
  useEffect(() => {
    if (!currentDocument && documents.length > 0) {
      setCurrentDocument(documents[0]);
      setContent(documents[0].content);
      setLastSaved(documents[0].updatedAt);
    }
  }, [currentDocument, documents, setCurrentDocument]);

  // Track unsaved changes
  useEffect(() => {
    if (currentDocument) {
      setHasUnsavedChanges(content !== currentDocument.content);
    }
  }, [content, currentDocument]);

  // Autosave. Held (nothing written, edits kept) while an external change or a
  // removed document waits for the user's decision (LOGIC-002, LOGIC-003).
  const { saveNow, hasPending, discardPending } = useAutosave({
    documentId: currentDocument?.id || null,
    storedContent: currentDocument?.content ?? '',
    content,
    paused: externalChange || openDocRemoved !== null,
    onSave: () => {
      setLastSaved(Date.now());
      setHasUnsavedChanges(false);
    },
    // A failed write (quota exceeded, storage blocked) used to be a console
    // error only; the user could close the tab and lose everything since the
    // last successful write. The edit stays pending and is retried either way.
    onError: (error, id) => {
      if (id !== currentDocument?.id) {
        // A retried write of a document that is no longer open.
        if (isDocumentGone(error)) return;
      } else if (error instanceof DocumentConflictError) {
        // Another tab wrote this document after this tab last saw it.
        setExternalChange(true);
        return;
      } else if (isDocumentGone(error)) {
        setOpenDocRemoved('deleted');
        return;
      }
      toast({
        title: 'Could not save your change',
        description:
          'Writing to browser storage failed — it may be full or blocked. Your change is kept and will be retried.',
        variant: 'destructive',
      });
    },
  });

  const handleCreateDocument = useCallback(async () => {
    const newDoc = await createDocument('Untitled Document');
    handleSelectDocument(newDoc);
  }, [createDocument, handleSelectDocument]);

  // MM-02: react to writes from other tabs on the document open here.
  //  - no pending edit  -> silently reload the newer content;
  //  - pending edit     -> show the "changed in another tab" banner and pause
  //                        autosave until the user picks Reload or Keep mine.
  // Any broadcast also refreshes the document list, so a document created,
  // renamed or deleted in another tab shows up in this tab's sidebar without a
  // reload (the "two tabs stay in sync" promise covers the list, not just the
  // open document).
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(BROADCAST_NAME);
    const onMessage = async (event: MessageEvent<DocBroadcast>) => {
      const msg = event.data;
      // Skip this tab's own writes: its state is already current, and reloading
      // the list after every local autosave would rescan IndexedDB while typing.
      if (!msg || msg.origin === TAB_ID) return;

      // Keep the sidebar list current for changes from other tabs. loadDocuments
      // reads from IndexedDB, the single source of truth both tabs share.
      void loadDocuments();

      const openId = currentDocument?.id;
      if (!openId || msg.id !== openId) return;
      // The open document was deleted (or the trash emptied) elsewhere.
      if (msg.type === 'deleted') {
        setOpenDocRemoved('deleted');
        return;
      }
      if (msg.updatedAt <= (currentDocument?.updatedAt ?? 0)) return;

      const fresh = await getDocument(openId);
      if (!fresh) {
        setOpenDocRemoved('deleted');
        return;
      }
      // Moved to the trash elsewhere: do not keep editing a trashed record
      // without a word (LOGIC-003).
      if (fresh.isDeleted) {
        setOpenDocRemoved('trashed');
        return;
      }
      if (hasPending()) {
        setExternalChange(true);
        return;
      }
      // No local edit pending: adopt the other tab's version. Tell autosave
      // that this text is what is stored, so it is not written back.
      {
        discardPending(fresh.content);
        setCurrentDocument(fresh);
        setContent(fresh.content);
        setLastSaved(fresh.updatedAt);
        setHasUnsavedChanges(false);
      }
    };
    ch.addEventListener('message', onMessage);
    return () => {
      ch.removeEventListener('message', onMessage);
      ch.close();
    };
  }, [currentDocument, getDocument, hasPending, discardPending, setCurrentDocument, loadDocuments]);

  const handleReloadExternal = useCallback(async () => {
    if (!currentDocument) return;
    const fresh = await getDocument(currentDocument.id);
    if (fresh) {
      // Drop this tab's held edit; the stored text is the other tab's.
      discardPending(fresh.content);
      setCurrentDocument(fresh);
      setContent(fresh.content);
      setLastSaved(fresh.updatedAt);
      setHasUnsavedChanges(false);
    }
    setExternalChange(false);
  }, [currentDocument, getDocument, setCurrentDocument, discardPending]);

  const handleKeepMine = useCallback(async () => {
    if (!currentDocument) return;
    // Write this tab's text over the other one. Take the stored updatedAt as
    // seen, so the compare-and-set in the write accepts it.
    const fresh = await getDocument(currentDocument.id);
    if (fresh) setCurrentDocument(fresh);
    setExternalChange(false);
  }, [currentDocument, getDocument, setCurrentDocument]);

  // LOGIC-003: what to do with a document another tab removed.
  const handleRestoreRemoved = useCallback(async () => {
    if (!currentDocument) return;
    try {
      await restoreDocument(currentDocument.id);
      const fresh = await getDocument(currentDocument.id);
      if (fresh) setCurrentDocument(fresh);
      setOpenDocRemoved(null); // autosave resumes and writes this tab's text
    } catch {
      setOpenDocRemoved('deleted');
    }
  }, [currentDocument, restoreDocument, getDocument, setCurrentDocument]);

  const handleSaveRemovedAsNew = useCallback(async () => {
    if (!currentDocument) return;
    try {
      const copy = await createDocument(currentDocument.title, content);
      // The text now lives in the copy; never write it into the removed record.
      discardPending(currentDocument.content);
      handleSelectDocument(copy);
    } catch {
      toast({
        title: 'Could not save a copy',
        description: 'Browser storage may be full. Copy your text somewhere safe before closing this tab.',
        variant: 'destructive',
      });
    }
  }, [currentDocument, content, createDocument, discardPending, handleSelectDocument, toast]);

  const handleCloseRemoved = useCallback(() => {
    if (!currentDocument) return;
    discardPending(currentDocument.content);
    setOpenDocRemoved(null);
    setCurrentDocument(null);
  }, [currentDocument, discardPending, setCurrentDocument]);

  const handleContentChange = useCallback((newContent: string) => {
    setContent(newContent);
  }, []);

  const handleExportMarkdown = useCallback(() => {
    if (currentDocument) {
      exportAsMarkdown(currentDocument.title, content);
    }
  }, [currentDocument, content]);

  const handleExportHtml = useCallback(async () => {
    if (!currentDocument) return;
    try {
      await exportAsHtml(currentDocument.title, content);
    } catch (error) {
      console.error('HTML export failed:', error);
      toast({
        title: 'Could not export HTML',
        description: 'Please try again.',
        variant: 'destructive',
      });
    }
  }, [currentDocument, content, toast]);

  const handleExportPdf = useCallback(() => {
    exportAsPdf();
  }, []);

  // MM-04: request persistent storage once the first save happens, so the
  // browser is less likely to evict the IndexedDB documents.
  const requestedPersistRef = useRef(false);
  useEffect(() => {
    if (requestedPersistRef.current) return;
    if (documents.length === 0) return;
    requestedPersistRef.current = true;
    void ensurePersistentStorage();
  }, [documents.length]);

  const handleExportAll = useCallback(async () => {
    try {
      await exportAllDocuments(documents);
    } catch (error) {
      console.error('Export all failed:', error);
      toast({
        title: 'Could not export backup',
        description: 'Please try again.',
        variant: 'destructive',
      });
    }
  }, [documents, toast]);

  const importInputRef = useRef<HTMLInputElement>(null);
  const handleImportClick = useCallback(() => {
    importInputRef.current?.click();
  }, []);

  const handleImportFiles = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    try {
      const imported = await readImportFiles(files);
      if (imported.length === 0) {
        toast({
          title: 'No documents imported',
          description: 'Select one or more .md files or a MarkdownMate .zip backup.',
        });
        return;
      }
      // One transaction for the whole import (INJECTION-005); then open the
      // last one through the normal select path (LOGIC-001).
      const created = await importDocuments(imported);
      const last = created[created.length - 1];
      if (last) handleSelectDocument(last);
      toast({
        title: `Imported ${imported.length} ${imported.length === 1 ? 'document' : 'documents'}`,
      });
    } catch (error) {
      console.error('Import failed:', error);
      toast({
        title: 'Import failed',
        // Say which limit was hit; anything else is most likely a broken file.
        description:
          error instanceof Error && /^Import (is too large|has too many documents)/.test(error.message)
            ? error.message
            : 'Check that the selected file is a valid .md or .zip backup.',
        variant: 'destructive',
      });
    } finally {
      event.target.value = '';
    }
  }, [importDocuments, handleSelectDocument, toast]);

  // Keyboard shortcuts
  const shortcuts = createEditorShortcuts({
    onSave: saveNow,
    onExport: handleExportMarkdown,
    onHelp: () => setHelpDialogOpen(true),
    onCommandPalette: openPalette,
  });

  const updateDocument = useDocumentsStore((state) => state.updateDocument);
  const duplicateDocument = useDocumentsStore((state) => state.duplicateDocument);
  const shortcutFor = (key: string) => {
    const sc = shortcuts.find((s) => s.key === key);
    return sc ? formatShortcut(sc) : undefined;
  };
  const paletteCommands: PaletteCommand[] = [
    { id: 'new', label: 'New document', keywords: 'create add', run: () => void handleCreateDocument() },
    {
      id: 'duplicate',
      label: 'Duplicate document',
      keywords: 'copy',
      run: async () => {
        if (!currentDocument) return;
        try {
          // Flush the pending edit first so the copy includes it.
          await saveNow();
          handleSelectDocument(await duplicateDocument(currentDocument.id));
        } catch {
          toast({ title: 'Could not duplicate document', description: 'Please try again.', variant: 'destructive' });
        }
      },
    },
    { id: 'export-md', label: 'Export as Markdown (.md)', hint: shortcutFor('e'), keywords: 'download save file', run: handleExportMarkdown },
    { id: 'export-html', label: 'Export as HTML', keywords: 'download', run: () => void handleExportHtml() },
    { id: 'print', label: 'Print to PDF', keywords: 'pdf', run: handleExportPdf },
    { id: 'export-all', label: 'Export all (.zip backup)', keywords: 'backup download', run: () => void handleExportAll() },
    { id: 'import', label: 'Import (.md or .zip)', keywords: 'restore upload open', run: handleImportClick },
    { id: 'theme', label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', keywords: 'theme dark light mode', run: toggleTheme },
    { id: 'view-editor', label: 'View: Editor only', keywords: 'mode', run: () => setViewMode('editor') },
    { id: 'view-split', label: 'View: Split', keywords: 'mode side by side', run: () => setViewMode('split') },
    { id: 'view-preview', label: 'View: Preview only', keywords: 'mode', run: () => setViewMode('preview') },
    { id: 'settings', label: 'Settings', keywords: 'font wrap line numbers minimap preferences', run: () => setSettingsOpen(true) },
    { id: 'help', label: 'Keyboard shortcuts', hint: shortcutFor('/'), keywords: 'help keys', run: () => setHelpDialogOpen(true) },
    { id: 'about', label: 'About MarkdownMate', keywords: 'version', run: () => setAboutDialogOpen(true) },
  ];
  const handlePaletteRename = useCallback(
    async (title: string) => {
      if (!currentDocument) return;
      try {
        await updateDocument(currentDocument.id, { title });
      } catch {
        toast({ title: 'Could not rename document', description: 'Please try again.', variant: 'destructive' });
      }
    },
    [currentDocument, updateDocument, toast],
  );

  useKeyboardShortcuts({ shortcuts });

  // Before the first IndexedDB load finishes, show a brief loading state.
  if (!hasLoadedInitialDocuments) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          {dbBlocked ? (
            <div className="max-w-md space-y-2 px-4">
              <p className="font-medium">MarkdownMate was updated.</p>
              <p className="text-muted-foreground text-sm">
                Close every other MarkdownMate tab or window to finish the update. This page
                continues by itself. Your documents are safe.
              </p>
            </div>
          ) : (
            <p className="text-muted-foreground">Loading...</p>
          )}
        </div>
      </div>
    );
  }

  // Load finished but there is no open document (e.g. the user deleted the last
  // one and auto-creation is in flight or failed). Offer a working way out
  // instead of a dead "Loading…" screen (MM-01).
  if (!currentDocument) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center space-y-4">
          <p className="text-muted-foreground">No document open.</p>
          <Button onClick={handleCreateDocument}>New document</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col print:h-auto print:block">
      {/* Top toolbar */}
      <header className="no-print print:hidden flex items-center justify-between gap-2 px-2 sm:px-4 py-2 border-b bg-background">
        <div className="flex items-center gap-1 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden h-8 w-8 p-0"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label="Documents"
            aria-expanded={sidebarOpen}
            aria-controls="documents-panel"
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-base sm:text-xl font-bold tracking-tight truncate">MarkdownMate</h1>
        </div>

        {/* View mode switcher: centered in the header from md up. On phones it
            sits in the status bar row instead, so the header stays one row. */}
        <ViewModeSwitcher viewMode={viewMode} onChange={setViewMode} className="hidden md:inline-flex" />

        <div className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5"
            onClick={openPalette}
            aria-label="Command palette"
            aria-haspopup="dialog"
            title={`Command palette (${shortcutFor('k')})`}
          >
            <Command className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5"
            onClick={() => setAboutDialogOpen(true)}
            aria-label="About"
          >
            <Info className="h-4 w-4" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5"
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5"
            aria-label="Settings"
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Settings</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0 sm:w-auto sm:px-2.5" aria-label="Export">
                <Download className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Export</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                This document
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={handleExportMarkdown}>
                Export as Markdown (.md)
                <DropdownMenuShortcut aria-hidden="true" className="opacity-100 text-muted-foreground">{formatShortcut(shortcuts.find((sc) => sc.key === 'e')!)}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleExportHtml}>
                Export as HTML
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleExportPdf}>
                Print to PDF
                <DropdownMenuShortcut aria-hidden="true" className="opacity-100 text-muted-foreground">{formatShortcut({ key: 'p', ctrlOrCmd: true, action: () => {}, description: '' })}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                All documents
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={handleExportAll}>
                Export all (.zip backup)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleImportClick}>
                Import (.md or .zip)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0 sm:w-auto sm:px-2.5"
            onClick={() => setHelpDialogOpen(true)}
            aria-label="Help"
          >
            <HelpCircle className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Hidden input for Import (MM-04) */}
      <input
        ref={importInputRef}
        type="file"
        accept=".md,.zip,text/markdown,application/zip"
        multiple
        className="hidden"
        onChange={handleImportFiles}
      />

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden print:block print:overflow-visible print:h-auto">
        {sidebarOpen && (
          <div
            className="no-print print:hidden fixed inset-0 z-30 bg-black/40 md:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}
        <div
          id="documents-panel"
          className={`no-print print:hidden ${
            sidebarOpen ? 'fixed inset-y-0 left-0 z-40 shadow-lg' : 'hidden'
          } w-64 max-w-[85vw] bg-background md:static md:z-auto md:block md:flex-shrink-0 md:shadow-none`}
        >
          <DocumentsSidebar
            currentDocumentId={currentDocument.id}
            onSelectDocument={(doc) => {
              handleSelectDocument(doc);
              setSidebarOpen(false);
            }}
            onCreateDocument={async () => {
              await handleCreateDocument();
              setSidebarOpen(false);
            }}
            onBeforeMutate={saveNow}
          />
        </div>

        <div className="flex-1 flex flex-col min-w-0 print:block print:h-auto">
          {openDocRemoved && (
            <div
              role="alert"
              className="no-print print:hidden flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100 text-sm"
            >
              <span>
                {openDocRemoved === 'trashed'
                  ? 'This document was moved to the trash in another tab.'
                  : 'This document was deleted in another tab.'}{' '}
                Your text here is not saved until you choose.
              </span>
              <span className="flex gap-2">
                {openDocRemoved === 'trashed' && (
                  <Button size="sm" variant="outline" onClick={handleRestoreRemoved}>
                    Restore
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={handleSaveRemovedAsNew}>
                  Save as new document
                </Button>
                <Button size="sm" variant="ghost" onClick={handleCloseRemoved}>
                  Close
                </Button>
              </span>
            </div>
          )}
          {externalChange && !openDocRemoved && (
            <div className="no-print print:hidden flex items-center justify-between gap-2 px-4 py-2 border-b bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100 text-sm">
              <span>Changed in another tab.</span>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={handleReloadExternal}>
                  Reload
                </Button>
                <Button size="sm" variant="ghost" onClick={handleKeepMine}>
                  Keep mine
                </Button>
              </span>
            </div>
          )}
          <SplitView
            content={content}
            onChange={handleContentChange}
            viewMode={viewMode}
            onCursorChange={(line, column) => setCursorPosition({ line, column })}
            onSelectionChange={setSelectedText}
            onCommandPalette={openPalette}
            fontSize={settings.fontSize}
            wordWrap={settings.wordWrap}
            lineNumbers={settings.lineNumbers}
            minimap={settings.minimap}
            syncScroll={settings.syncScroll}
          />
          
          <StatusBar
            documentTitle={currentDocument.title}
            content={content}
            cursorPosition={cursorPosition}
            lastSaved={lastSaved}
            hasUnsavedChanges={hasUnsavedChanges}
            leading={<ViewModeSwitcher viewMode={viewMode} onChange={setViewMode} compact />}
            selectedText={selectedText}
            onSaveNow={() => void saveNow()}
            saveShortcut={formatShortcut(shortcuts.find((sc) => sc.key === 's')!)}
          />
        </div>
      </div>

      {/* Help dialog */}
      <Dialog open={helpDialogOpen} onOpenChange={setHelpDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Keyboard Shortcuts</DialogTitle>
            <DialogDescription>Available keyboard shortcuts for MarkdownMate</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {shortcuts.map((shortcut, idx) => (
              <div key={idx} className="flex justify-between items-center py-2 border-b">
                <span>{shortcut.description}</span>
                <kbd className="px-2 py-1 bg-muted rounded text-sm font-mono">
                  {formatShortcut(shortcut)}
                </kbd>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        onChange={handleSettingChange}
        onReset={handleResetSettings}
        theme={theme}
        onThemeChange={setTheme}
      />

      {paletteLoaded && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            documents={documents}
            currentDocumentId={currentDocument.id}
            onSelectDocument={(doc) => {
              handleSelectDocument(doc);
              setSidebarOpen(false);
            }}
            commands={paletteCommands}
            currentTitle={currentDocument.title}
            onRename={handlePaletteRename}
          />
        </Suspense>
      )}

      {/* About modal */}
      <AboutModal open={aboutDialogOpen} onClose={() => setAboutDialogOpen(false)} />
    </div>
  );
}
