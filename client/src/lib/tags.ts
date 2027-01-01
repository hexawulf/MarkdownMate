// Document tags (v5). The `tags: string[]` field has been in the IndexedDB
// schema since v1; this module is the single place that decides what a valid
// tag list looks like, for the tag editor and for tags read from an imported
// backup manifest (untrusted input).

/** Longest tag kept, in characters. Longer input is cut, not rejected. */
export const MAX_TAG_LENGTH = 32;
/** Most tags kept per document. */
export const MAX_TAGS = 20;

/**
 * Normalize one tag: collapse whitespace, trim, drop commas (the editor's
 * separator) and cut to MAX_TAG_LENGTH. Returns '' for nothing usable.
 */
export function normalizeTag(raw: string): string {
  return raw.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim();
}

/**
 * Turn any value into a clean tag list: strings only, normalized, no empty
 * entries, no duplicates (case-insensitive, first spelling wins), at most
 * MAX_TAGS. Anything that is not an array gives [].
 */
export function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const tag = normalizeTag(item);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** Split editor input such as "work, ideas ,  todo" into tags. */
export function parseTagInput(input: string): string[] {
  return normalizeTags(input.split(','));
}

/** Every distinct tag across the documents, sorted case-insensitively. */
export function collectTags(docs: ReadonlyArray<{ tags?: string[] }>): string[] {
  const byKey = new Map<string, string>();
  for (const doc of docs) {
    for (const tag of doc.tags ?? []) {
      const key = tag.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, tag);
    }
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/** True if the document carries `tag` (case-insensitive). */
export function hasTag(doc: { tags?: string[] }, tag: string): boolean {
  const key = tag.toLowerCase();
  return (doc.tags ?? []).some((t) => t.toLowerCase() === key);
}
