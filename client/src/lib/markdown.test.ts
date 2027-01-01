import { describe, expect, it } from "vitest";
import { countMarkdown, extractPlainText, markdownToHtml } from "./markdown";

describe("extractPlainText", () => {
  it("drops fenced and inline code", () => {
    expect(extractPlainText("before\n```js\nconst a = 1;\n```\nafter `x` end")).toBe(
      "before after end",
    );
  });

  it("keeps link text and drops images", () => {
    expect(extractPlainText("see [the docs](https://example.com) ![alt](a.png)")).toBe(
      "see the docs",
    );
  });

  it("strips formatting characters and collapses whitespace", () => {
    expect(extractPlainText("# Title\n\n**bold**   _it_ ~~gone~~")).toBe("Title bold it gone");
  });

  it("keeps unclosed constructs instead of hanging on them", () => {
    // No closing marker anywhere: the text is kept (same as before the fix),
    // and the scan stays linear.
    expect(extractPlainText("![")).toBe("![");
    expect(extractPlainText("[unclosed link")).toBe("[unclosed link");
    expect(extractPlainText("<unclosed tag")).toBe("<unclosed tag");
  });

  it("stays linear on adversarial input that used to be quadratic (ReDoS)", () => {
    // 100k unclosed image starts + 100k unclosed angle brackets, ~500 KB on
    // one line. The old regex implementation scanned to end-of-input at every
    // "!" and "<" position; 80 KB of this froze the tab. Unclosed constructs
    // are kept verbatim, so the output equals the input here.
    const payload = "![".repeat(100_000) + "<".repeat(100_000);
    const start = Date.now();
    const text = extractPlainText(payload);
    const elapsed = Date.now() - start;
    expect(text).toBe(payload);
    expect(elapsed).toBeLessThan(5_000);
  });
});

describe("countMarkdown", () => {
  it("returns zero words for an empty document", () => {
    expect(countMarkdown("")).toEqual({ words: 0, characters: 0 });
  });

  it("counts words from plain text and characters from the raw source", () => {
    expect(countMarkdown("# Hello world")).toEqual({
      words: 2,
      characters: 13,
    });
  });
});

describe("markdownToHtml", () => {
  it("renders headings, emphasis and links", async () => {
    const html = await markdownToHtml("# Title\n\nsome *text* and [a link](https://example.com)");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<em>text</em>");
    expect(html).toContain('<a href="https://example.com">a link</a>');
  });

  it("renders GFM tables, strikethrough and task lists", async () => {
    const html = await markdownToHtml(
      "| a | b |\n|---|---|\n| 1 | 2 |\n\n~~old~~\n\n- [x] done\n- [ ] todo",
    );
    expect(html).toContain("<table>");
    expect(html).toContain("<del>old</del>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
  });

  it("does not let raw HTML or scripts through", async () => {
    const html = await markdownToHtml(
      'hello <script>alert(1)</script> <img src=x onerror="alert(1)"> world',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
  });

  it("renders inline math with KaTeX markup", async () => {
    const html = await markdownToHtml("Euler: $e^{i\\pi} + 1 = 0$");
    expect(html).toContain('class="katex"');
    expect(html).toContain("<math");
    expect(html).not.toContain("katex-display");
  });

  it("renders display math as a KaTeX display block", async () => {
    const html = await markdownToHtml("$$\n\\int_0^1 x\\,dx\n$$");
    expect(html).toContain('class="katex-display"');
  });

  it("adds Prism token classes to fenced code", async () => {
    const html = await markdownToHtml("```js\nconst answer = 42;\n```");
    expect(html).toContain('class="language-js"');
    expect(html).toContain('class="token keyword"');
    expect(html).toContain('class="token number"');
  });

  it("leaves fenced code in an unknown language readable", async () => {
    const html = await markdownToHtml("```not-a-language\nhello <b>\n```");
    expect(html).toContain("hello &#x3C;b>");
  });

  it("does not let user HTML carry style attributes into the output", async () => {
    const html = await markdownToHtml('a <span style="position:fixed" class="katex">x</span> b');
    expect(html).not.toContain("style=");
    expect(html).not.toContain("katex");
  });

  it("drops javascript: links", async () => {
    const html = await markdownToHtml("[click](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
  });
});

// Footnote links must land on their targets. remark-rehype prefixes footnote
// ids and links with "user-content-"; rehype-sanitize added the prefix to the
// ids a second time (id="user-content-user-content-fn-x"), so no link jumped.
describe("footnotes", () => {
  it("every in-page link points at an element that exists", async () => {
    const md = "Text[^x] and more[^long-note].\n\n[^x]: first note\n[^long-note]: second note\n";
    for (const sourceLines of [false, true]) {
      const html = await markdownToHtml(md, { sourceLines });
      const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
      const targets = [...html.matchAll(/\shref="#([^"]+)"/g)].map((m) => m[1]);
      expect(targets.length).toBe(4); // two references and two back-references
      for (const target of targets) expect(ids, `#${target}`).toContain(target);
      // Still one prefix on user-derived ids (DOM clobbering protection).
      for (const id of ids) expect(id).not.toMatch(/^user-content-user-content-/);
      expect(ids).toContain("user-content-fn-x");
    }
  });
});
