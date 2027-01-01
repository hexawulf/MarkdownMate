// The markdown rendering pipeline. unified, KaTeX and Prism (with every Prism
// grammar) add up to well over a megabyte of JavaScript, so this module is only
// ever loaded through the dynamic import in ./markdown.ts.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypePrism from 'rehype-prism-plus';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import {
  applySourceLines,
  captureSourceLines,
  createSourceLineStore,
} from './rehypeSourceLines';

/**
 * Sanitize schema for user-authored markdown.
 *
 * Sanitizing has to happen BEFORE KaTeX and Prism run: both generate their own
 * trusted markup (classes, inline styles, MathML) that the default schema would
 * strip again, leaving math and code blocks unstyled. The only extra thing the
 * user's content needs is the class names remark-math puts on `<code>` so that
 * rehype-katex can find the math nodes.
 */
export const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
};

/**
 * remark-rehype gives footnote ids and their `#` links the prefix
 * "user-content-"; rehype-sanitize then prefixes ids again (its DOM-clobbering
 * guard) but never touches links, so no footnote link matched its target.
 * remark-rehype now adds no prefix, the sanitizer adds it to the ids once,
 * and this pass, run right after the sanitizer, adds it to the footnote links.
 * Only links the footnote transform made are touched (they carry
 * data-footnote-ref / data-footnote-backref, which the sanitizer keeps).
 */
const CLOBBER_PREFIX = defaultSchema.clobberPrefix ?? 'user-content-';

interface HastLike {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastLike[];
}

export function rehypeFootnoteLinks() {
  const walk = (node: HastLike) => {
    if (node.type === 'element' && node.tagName === 'a' && node.properties) {
      const props = node.properties;
      const isFootnoteLink = props.dataFootnoteRef !== undefined || props.dataFootnoteBackref !== undefined;
      const href = props.href;
      if (isFootnoteLink && typeof href === 'string' && href.startsWith('#') && !href.startsWith(`#${CLOBBER_PREFIX}`)) {
        props.href = `#${CLOBBER_PREFIX}${href.slice(1)}`;
      }
    }
    for (const child of node.children ?? []) walk(child);
  };
  return (tree: HastLike) => walk(tree);
}

export interface MarkdownProcessorOptions {
  /**
   * Add `data-source-line` anchors to top-level blocks for sync scroll.
   * Off by default, so exported HTML stays clean.
   */
  sourceLines?: boolean;
}

/**
 * Build a unified processor. With `sourceLines`, the pipeline stamps
 * `data-source-line` on top-level blocks (see ./rehypeSourceLines): one pass
 * before KaTeX to capture positions, one pass after KaTeX/Prism to re-apply
 * them to the nodes KaTeX replaced.
 */
export function createMarkdownProcessor(options: MarkdownProcessorOptions = {}) {
  const base = unified()
    .use(remarkParse) // Parse markdown
    .use(remarkGfm) // Support GFM (tables, strikethrough, task lists, etc.)
    .use(remarkMath) // Support math notation
    // No clobber prefix here: the sanitizer adds it (see rehypeFootnoteLinks).
    .use(remarkRehype, { allowDangerousHtml: false, clobberPrefix: '' }) // Convert to HTML
    .use(rehypeSanitize, sanitizeSchema) // Sanitize the user's content first
    .use(rehypeFootnoteLinks); // Point footnote links at the prefixed ids

  if (options.sourceLines) {
    const store = createSourceLineStore();
    return base
      .use(captureSourceLines, store) // Stamp top-level line anchors (pre-KaTeX)
      .use(rehypeKatex) // Render math with KaTeX
      .use(rehypePrism, { ignoreMissing: true }) // Syntax highlighting
      .use(applySourceLines, store) // Re-apply anchors KaTeX dropped
      .use(rehypeStringify); // Serialize to HTML string
  }

  return base
    .use(rehypeKatex) // Render math with KaTeX
    .use(rehypePrism, { ignoreMissing: true }) // Syntax highlighting
    .use(rehypeStringify); // Serialize to HTML string
}

// Default processor (no source-line anchors), kept for the HTML export and any
// other caller that just wants sanitized, rendered HTML.
export const markdownProcessor = createMarkdownProcessor();

// Processor with source-line anchors, used by the live preview for sync scroll.
export const markdownProcessorWithSourceLines = createMarkdownProcessor({ sourceLines: true });
