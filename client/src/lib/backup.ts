// Export-all / import and storage-persistence helpers (MM-04).
//
// Documents live only in this browser's IndexedDB, so a backup path matters.
// Export writes one .zip of `<title>.md` files plus a manifest.json. Import
// accepts that zip or loose .md files; every imported document is created fresh
// and never overwrites an existing one. JSZip is loaded with a dynamic import
// so it stays out of the main bundle.
import { saveAs } from 'file-saver';
import { safeFileName } from './export';
import type { Document } from '@/stores/useDocumentsStore';

export interface ManifestEntry {
  id: string;
  title: string;
  file: string;
  createdAt: number;
  updatedAt: number;
  tags: string[];
}

export interface BackupManifest {
  app: 'MarkdownMate';
  version: 1;
  exportedAt: number;
  documents: ManifestEntry[];
}

// Give each document a unique `.md` file name within the zip.
function uniqueFileNames(docs: Document[]): Map<string, string> {
  const used = new Set<string>();
  const result = new Map<string, string>();
  for (const doc of docs) {
    const base = safeFileName(doc.title);
    let name = `${base}.md`;
    let n = 2;
    while (used.has(name.toLowerCase())) {
      name = `${base} (${n}).md`;
      n += 1;
    }
    used.add(name.toLowerCase());
    result.set(doc.id, name);
  }
  return result;
}

// Build a .zip Blob from the given documents (exported for testing).
export async function buildBackupZip(docs: Document[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const names = uniqueFileNames(docs);

  const manifest: BackupManifest = {
    app: 'MarkdownMate',
    version: 1,
    exportedAt: Date.now(),
    documents: docs.map((doc) => ({
      id: doc.id,
      title: doc.title,
      file: names.get(doc.id)!,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      tags: doc.tags ?? [],
    })),
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  for (const doc of docs) {
    zip.file(names.get(doc.id)!, doc.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export async function exportAllDocuments(docs: Document[]): Promise<void> {
  const blob = await buildBackupZip(docs);
  const stamp = new Date().toISOString().slice(0, 10);
  saveAs(blob, `markdownmate-backup-${stamp}.zip`);
}

export interface ImportedDoc {
  title: string;
  content: string;
}

// Import size limits: every entry was fully inflated into tab memory with no
// cap, so a small crafted "backup" .zip (or one giant .md) could OOM the tab.
// jszip exposes each entry's uncompressed size in its metadata; entries are
// checked before reading and the inflated string is re-checked afterwards
// (defensive against inconsistent headers).
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

function zipEntryUncompressedSize(file: unknown): number {
  // jszip keeps each entry's uncompressed size in its internal `_data` record.
  const data = (file as { _data?: unknown })._data;
  const size = (data as { uncompressedSize?: unknown } | undefined)?.uncompressedSize;
  if (typeof size === 'number' && size >= 0) return size;
  // An entry the zip declares empty is not kept as a compressed record: jszip
  // replaces its data with "" (held as a Promise), so it has no size field.
  // It cannot hold hidden bytes, so count it as 0 (INJECTION-006). Any other
  // unknown shape stays "too large" and fails closed.
  if (data !== null && typeof data === 'object' && typeof (data as { then?: unknown }).then === 'function') {
    return 0;
  }
  return Number.MAX_SAFE_INTEGER;
}

async function readZipEntryText(file: { async: (type: 'string') => Promise<string> }): Promise<string> {
  if (zipEntryUncompressedSize(file) > MAX_IMPORT_BYTES) {
    throw new Error('Import is too large: a single entry exceeds the 50 MB limit.');
  }
  const content = await file.async('string');
  if (content.length > MAX_IMPORT_BYTES) {
    throw new Error('Import is too large: a single entry exceeds the 50 MB limit.');
  }
  return content;
}

// Manifest data comes from an imported zip and is never trusted. A non-string
// `title` (e.g. a nested object) used to survive `doc.title || 'Untitled'`,
// was persisted to IndexedDB and crashed React's render on the next load (the
// sidebar renders it as a React child; search lowercases it) — a persistent
// white screen with no error boundary. Entries that do not have the documented
// shape are dropped; if nothing valid is left, import falls back to the .md
// files so the content is still recovered.
function validManifestEntry(entry: unknown): entry is ManifestEntry {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    typeof (entry as Record<string, unknown>).title === 'string' &&
    typeof (entry as Record<string, unknown>).file === 'string'
  );
}

function manifestDocuments(manifest: unknown): ManifestEntry[] {
  if (typeof manifest !== 'object' || manifest === null) return [];
  const documents = (manifest as Record<string, unknown>).documents;
  if (!Array.isArray(documents)) return [];
  return documents.filter(validManifestEntry);
}

// Parse a backup zip into title/content pairs (exported for testing).
export async function parseBackupZip(blob: Blob | ArrayBuffer): Promise<ImportedDoc[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(blob);

  let manifestJson: unknown = null;
  const manifestFile = zip.file('manifest.json');
  if (manifestFile) {
    try {
      manifestJson = JSON.parse(await manifestFile.async('string'));
    } catch {
      manifestJson = null;
    }
  }

  const docs: ImportedDoc[] = [];
  const entries = manifestDocuments(manifestJson);
  if (entries.length > 0) {
    let total = 0;
    for (const entry of entries) {
      const f = zip.file(entry.file);
      if (!f) continue;
      total += zipEntryUncompressedSize(f);
      if (total > MAX_IMPORT_BYTES) {
        throw new Error('Import is too large: the backup exceeds the 50 MB limit.');
      }
      docs.push({ title: entry.title, content: await readZipEntryText(f) });
    }
    return docs;
  }

  // No (valid) manifest: fall back to every .md file in the zip, titled by file name.
  const mdFiles = zip.file(/\.md$/i).filter((f) => !f.name.split('/').includes('__MACOSX'));
  let total = 0;
  for (const f of mdFiles) {
    total += zipEntryUncompressedSize(f);
    if (total > MAX_IMPORT_BYTES) {
      throw new Error('Import is too large: the backup exceeds the 50 MB limit.');
    }
    const content = await readZipEntryText(f);
    const title = f.name.replace(/\.md$/i, '').split('/').pop() || 'Untitled';
    docs.push({ title, content });
  }
  return docs;
}

// Turn a list of picked files (a .zip or loose .md files) into import payloads.
export async function readImportFiles(files: FileList | File[]): Promise<ImportedDoc[]> {
  const list = Array.from(files);
  const docs: ImportedDoc[] = [];
  for (const file of list) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      const buf = await file.arrayBuffer();
      docs.push(...(await parseBackupZip(buf)));
    } else if (file.name.toLowerCase().endsWith('.md') || file.type === 'text/markdown') {
      if (file.size > MAX_IMPORT_BYTES) {
        throw new Error('Import is too large: a single file exceeds the 50 MB limit.');
      }
      const content = await file.text();
      const title = file.name.replace(/\.md$/i, '') || 'Untitled';
      docs.push({ title, content });
    }
  }
  return docs;
}

// Storage persistence (MM-04). Returns the current persisted state, requesting
// persistence once if it is not already granted.
export async function ensurePersistentStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage) return null;
  try {
    if (navigator.storage.persisted) {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (navigator.storage.persist) {
      return await navigator.storage.persist();
    }
    return null;
  } catch {
    return null;
  }
}

export async function getPersistenceState(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) return null;
  try {
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}
