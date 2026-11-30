export interface MarkdownToHtmlOptions {
  /**
   * Add `data-source-line` anchors to top-level blocks (used by the live
   * preview for sync scroll). Off by default so exported HTML stays clean.
   */
  sourceLines?: boolean;
}

/**
 * Convert markdown to sanitized HTML.
 *
 * With `{ sourceLines: true }` the preview pipeline stamps `data-source-line`
 * on top-level blocks; the default (export, counting) produces clean HTML.
 */
export async function markdownToHtml(
  markdown: string,
  options: MarkdownToHtmlOptions = {},
): Promise<string> {
  try {
    const { markdownProcessor, markdownProcessorWithSourceLines } = await import(
      './markdownProcessor'
    );
    const processor = options.sourceLines
      ? markdownProcessorWithSourceLines
      : markdownProcessor;
    const result = await processor.process(markdown);
    return String(result);
  } catch (error) {
    console.error('Error processing markdown:', error);
    return '<p>Error processing markdown</p>';
  }
}

// Index of the next occurrence of `ch` at or after each position, or -1.
// Built right-to-left in one pass so the strip scan below never re-scans a
// line: without it, every unmatched "[" or "<" would trigger a fresh
// end-of-line search, and a crafted line of tens of thousands of those
// characters froze the tab (quadratic scan on every keystroke via the status
// bar's word count).
function buildNextIndex(line: string, ch: string): Int32Array {
  const next = new Int32Array(line.length + 1).fill(-1);
  for (let i = line.length - 1; i >= 0; i--) {
    next[i] = line[i] === ch ? i : next[i + 1];
  }
  return next;
}

// Strip inline markdown constructs from ONE line in a single linear pass.
// Each character is visited a bounded number of times; a construct without a
// closing marker costs only the characters it actually spans.
function stripInlineMarkdown(line: string): string {
  const nextBacktick = buildNextIndex(line, '`');
  const nextBracket = buildNextIndex(line, ']');
  const nextParen = buildNextIndex(line, ')');
  const nextAngle = buildNextIndex(line, '>');

  let out = '';
  let i = 0;
  const n = line.length;
  while (i < n) {
    const ch = line[i];
    // Inline code span: `...` (dropped entirely)
    if (ch === '`') {
      const close = nextBacktick[i + 1];
      i = close === -1 ? i + 1 : close + 1;
      continue;
    }
    // Image: ![alt](url) — dropped entirely
    if (ch === '!' && line[i + 1] === '[') {
      const close = nextBracket[i + 2];
      const end = close !== -1 && line[close + 1] === '(' ? nextParen[close + 2] : -1;
      if (end !== -1) {
        i = end + 1;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    // Link: [text](url) — keep the text, drop the URL
    if (ch === '[') {
      const close = nextBracket[i + 1];
      const end = close !== -1 && line[close + 1] === '(' ? nextParen[close + 2] : -1;
      if (end !== -1) {
        out += line.slice(i + 1, close);
        i = end + 1;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    // HTML tag: <tag> — dropped when closed on this line
    if (ch === '<') {
      const close = nextAngle[i + 1];
      if (close > i + 1) {
        i = close + 1;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    // Formatting characters
    if (ch === '*' || ch === '_' || ch === '~' || ch === '#') {
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Extract plain text from markdown (for word/char counting)
 *
 * Runs as a single linear pass: fenced code blocks are tracked line by line
 * and inline constructs are stripped per line. The previous regex
 * implementation had terminator-seeking patterns (`.*?` pairs) whose cost is
 * quadratic when the closing character is missing, so a pasted ~100 KB
 * document of repeated "![" or "<" froze the editor — and the autosaved
 * document re-froze it on every load.
 */
export function extractPlainText(markdown: string): string {
  const kept: string[] = [];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    kept.push(stripInlineMarkdown(line));
  }
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Count words and characters in markdown
 */
export function countMarkdown(markdown: string): { words: number; characters: number; charactersNoSpaces: number } {
  const text = extractPlainText(markdown);
  const words = text.length > 0 ? text.split(/\s+/).length : 0;
  const characters = markdown.length;
  const charactersNoSpaces = markdown.replace(/\s/g, '').length;
  
  return { words, characters, charactersNoSpaces };
}
