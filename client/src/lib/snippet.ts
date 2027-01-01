import { extractPlainText } from './markdown';

// How much of a document the sidebar looks at for its one-line preview. The
// snippet is computed for every row on every render, so it must never scan a
// whole (possibly huge) document.
const SCAN_LINES = 40;
const SCAN_CHARS = 4000;

/**
 * A short plain-text preview of a document for the sidebar: the first line of
 * body text, skipping blank lines, headings and fenced code. Falls back to the
 * first heading's text when there is no body text. '' for an empty document.
 */
export function documentSnippet(content: string, maxLength = 90): string {
  const head = content.slice(0, SCAN_CHARS).split('\n', SCAN_LINES);
  let inFence = false;
  let firstHeading = '';
  for (const raw of head) {
    const line = raw.trim();
    if (line.startsWith('```') || line.startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !line) continue;
    if (/^#{1,6}\s/.test(line)) {
      if (!firstHeading) firstHeading = line.replace(/^#{1,6}\s+/, '');
      continue;
    }
    // Drop list, quote and table markers, then inline markdown.
    const text = extractPlainText(line.replace(/^([-*+]|\d+[.)]|>|\|)\s*/, '').replace(/^\[[ xX]\]\s*/, ''));
    if (text) return clip(text, maxLength);
  }
  return clip(extractPlainText(firstHeading), maxLength);
}

function clip(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}
