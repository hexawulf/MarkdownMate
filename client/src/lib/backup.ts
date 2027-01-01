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
import { normalizeTags } from './tags';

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
  /** From a backup manifest; already cleaned (lib/tags). */
  tags?: string[];
}

// Import size limits. A small crafted "backup" (or one giant .md) used to be
// inflated into tab memory with no cap. Every byte an import reads now counts
// against ONE budget per import, across all selected files (INJECTION-003),
// and zip entries are inflated as a stream that stops the moment the budget
// is used up, so an entry that under-declares its size cannot get past it.
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
// manifest.json only lists titles and file names; 5 MB is far above any real one.
export const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;

// Most documents one import may create (INJECTION-005). Each becomes an
// IndexedDB record and a sidebar row; a crafted manifest listing one 1-byte
// file a million times used to create a million of them.
export const MAX_IMPORT_DOCUMENTS = 5000;

const tooLarge = () => new Error('Import is too large: it exceeds the 50 MB limit.');
const tooMany = () =>
  new Error(`Import has too many documents: the limit is ${MAX_IMPORT_DOCUMENTS.toLocaleString('en-US')}.`);

class ImportBudget {
  documentsLeft = MAX_IMPORT_DOCUMENTS;
  constructor(public remaining: number) {}
  take(bytes: number) {
    this.remaining -= bytes;
    if (this.remaining < 0) throw tooLarge();
  }
  /** Reserve `count` documents before any of them is read. */
  reserveDocuments(count: number) {
    this.documentsLeft -= count;
    if (this.documentsLeft < 0) throw tooMany();
  }
}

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

// jszip's streaming reader. It exists at runtime but is not in its typings.
interface EntryStream {
  on(event: 'data', cb: (chunk: Uint8Array) => void): EntryStream;
  on(event: 'end', cb: () => void): EntryStream;
  on(event: 'error', cb: (error: Error) => void): EntryStream;
  resume(): EntryStream;
  pause(): EntryStream;
}
type ZipEntry = { internalStream: (type: 'uint8array') => EntryStream };

/**
 * Inflate one zip entry as UTF-8 text, charging every inflated byte to
 * `budget` and to the optional per-entry `cap`. Stops as soon as either runs
 * out, so the declared size (which a crafted zip can fake) is only a first
 * filter.
 */
function readZipEntryText(file: unknown, budget: ImportBudget, cap = Number.POSITIVE_INFINITY): Promise<string> {
  if (zipEntryUncompressedSize(file) > Math.min(budget.remaining, cap)) {
    return Promise.reject(tooLarge());
  }
  return new Promise<string>((resolve, reject) => {
    const decoder = new TextDecoder();
    let text = '';
    let read = 0;
    let settled = false;
    const stream = (file as ZipEntry).internalStream('uint8array');
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      stream.pause();
      reject(error);
    };
    stream
      .on('data', (chunk) => {
        if (settled) return;
        read += chunk.length;
        try {
          if (read > cap) throw tooLarge();
          budget.take(chunk.length);
        } catch (error) {
          fail(error);
          return;
        }
        text += decoder.decode(chunk, { stream: true });
      })
      .on('error', fail)
      .on('end', () => {
        if (settled) return;
        settled = true;
        resolve(text + decoder.decode());
      })
      .resume();
  });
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

async function parseZipWithBudget(blob: Blob | ArrayBuffer | Uint8Array, budget: ImportBudget): Promise<ImportedDoc[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(blob);

  let manifestJson: unknown = null;
  const manifestFile = zip.file('manifest.json');
  if (manifestFile) {
    // Read under its own small cap, still charged to the import budget.
    const text = await readZipEntryText(manifestFile, budget, MAX_MANIFEST_BYTES);
    try {
      manifestJson = JSON.parse(text);
    } catch {
      manifestJson = null;
    }
  }

  const docs: ImportedDoc[] = [];
  const entries = manifestDocuments(manifestJson);
  if (entries.length > 0) {
    budget.reserveDocuments(entries.length);
    for (const entry of entries) {
      const f = zip.file(entry.file);
      if (!f) continue;
      docs.push({
        title: entry.title,
        content: await readZipEntryText(f, budget),
        // Untrusted: keep only well-formed tags.
        tags: normalizeTags((entry as { tags?: unknown }).tags),
      });
    }
    return docs;
  }

  // No (valid) manifest: fall back to every .md file in the zip, titled by file name.
  const mdFiles = zip.file(/\.md$/i).filter((f) => !f.name.split('/').includes('__MACOSX'));
  budget.reserveDocuments(mdFiles.length);
  for (const f of mdFiles) {
    const content = await readZipEntryText(f, budget);
    const title = f.name.replace(/\.md$/i, '').split('/').pop() || 'Untitled';
    docs.push({ title, content });
  }
  return docs;
}

/**
 * Parse a backup zip into title/content pairs (exported for testing).
 * `maxBytes` is the total number of bytes the import may inflate.
 */
export function parseBackupZip(
  blob: Blob | ArrayBuffer | Uint8Array,
  maxBytes = MAX_IMPORT_BYTES,
): Promise<ImportedDoc[]> {
  return parseZipWithBudget(blob, new ImportBudget(maxBytes));
}

/**
 * Turn a list of picked files (a .zip or loose .md files) into import
 * payloads. All files share one `maxBytes` budget.
 */
export async function readImportFiles(files: FileList | File[], maxBytes = MAX_IMPORT_BYTES): Promise<ImportedDoc[]> {
  const budget = new ImportBudget(maxBytes);
  const list = Array.from(files);
  const docs: ImportedDoc[] = [];
  for (const file of list) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      // The compressed archive is held in memory while it is read.
      if (file.size > budget.remaining) throw tooLarge();
      const buf = await file.arrayBuffer();
      docs.push(...(await parseZipWithBudget(buf, budget)));
    } else if (file.name.toLowerCase().endsWith('.md') || file.type === 'text/markdown') {
      budget.reserveDocuments(1);
      budget.take(file.size);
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
