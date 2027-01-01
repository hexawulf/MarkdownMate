import { describe, expect, it } from "vitest";
import { version as katexVersion } from "katex";
import { buildHtmlDocument, safeFileName } from "./export";

describe("safeFileName", () => {
  it("keeps an ordinary title unchanged", () => {
    expect(safeFileName("Meeting notes 2026")).toBe("Meeting notes 2026");
  });

  it("replaces path separators and characters Windows forbids", () => {
    expect(safeFileName("a/b\\c: d*e?f\"g<h>i|j")).toBe("a-b-c- d-e-f-g-h-i-j");
  });

  it("strips leading dots and trailing dots or spaces", () => {
    expect(safeFileName("../../etc/passwd")).toBe("etc-passwd");
    expect(safeFileName("  draft.  ")).toBe("draft");
  });

  it("collapses whitespace and control characters", () => {
    expect(safeFileName("line\none\ttwo")).toBe("line-one-two");
  });

  it("falls back for empty and reserved names", () => {
    expect(safeFileName("")).toBe("Untitled");
    expect(safeFileName("///")).toBe("Untitled");
    expect(safeFileName("CON")).toBe("Untitled");
  });

  it("caps very long titles", () => {
    expect(safeFileName("x".repeat(500)).length).toBe(120);
  });

  it("does not leave a trailing dot, space or hyphen exposed by the 120-character cap", () => {
    expect(safeFileName("a".repeat(119) + ". bbbb")).toBe("a".repeat(119));
    expect(safeFileName("a".repeat(119) + " bbbb")).toBe("a".repeat(119));
    expect(safeFileName("a".repeat(119) + "-bbb")).toBe("a".repeat(119));
  });
});

describe("buildHtmlDocument", () => {
  it("escapes the title", () => {
    const doc = buildHtmlDocument('<script>alert("x")</script> & co', "<p>body</p>", katexVersion);
    expect(doc).toContain("<title>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co</title>");
  });

  it("links the KaTeX stylesheet of the installed KaTeX version", () => {
    const doc = buildHtmlDocument("t", "", katexVersion);
    expect(doc).toContain(`https://cdn.jsdelivr.net/npm/katex@${katexVersion}/dist/katex.min.css`);
  });

  it("loads the stylesheet with Subresource Integrity", () => {
    const doc = buildHtmlDocument("t", "", katexVersion);
    expect(doc).toMatch(/<link rel="stylesheet"[^>]*integrity="sha384-[^"]+"[^>]*crossorigin="anonymous"/);
  });

  it("carries the correct SRI hash for the installed KaTeX (self-updating guard)", async () => {
    // The hash must always match the installed katex package, so an upgrade
    // that forgets to update KATEX_CSS_INTEGRITY fails here with the expected
    // value instead of silently shipping integrity-free (or broken) exports.
    const { createHash } = await import("node:crypto");
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    // vitest runs from the repo root, so the installed package lives there.
    const css = await readFile(join(process.cwd(), "node_modules/katex/dist/katex.min.css"));
    const expected = `sha384-${createHash("sha384").update(css).digest("base64")}`;
    const doc = buildHtmlDocument("t", "", katexVersion);
    expect(doc).toContain(`integrity="${expected}"`);
  });

  it("includes the body and token colours for highlighted code", () => {
    const doc = buildHtmlDocument("t", '<pre><code><span class="token keyword">const</span></code></pre>', katexVersion);
    expect(doc).toContain('<span class="token keyword">const</span>');
    expect(doc).toContain(".token.keyword");
  });
});

// INJECTION-004 (2027-01-01 audit): the edge trim /^[.\s-]+|[.\s-]+$/ ran on
// the whole title and backtracked quadratically: 80,000 ".-" pairs took 20 s,
// and a multi-MB title hung "Export all" for good.
describe("INJECTION-004: safeFileName stays linear", () => {
  it("handles a huge title of dots and hyphens quickly", () => {
    const title = "x" + ".-".repeat(80_000) + "x";
    const start = performance.now();
    const name = safeFileName(title);
    expect(performance.now() - start).toBeLessThan(100);
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.startsWith("x")).toBe(true);
  });

  it("keeps the old trimming rules", () => {
    expect(safeFileName(" .-draft-. ")).toBe("draft");
    expect(safeFileName("a".repeat(119) + ".b")).toBe("a".repeat(119));
    expect(safeFileName("-".repeat(5000))).toBe("Untitled");
  });
});

// WEB-001 (2027-01-01 audit): an exported file opened from disk had no CSP,
// so nothing backed up the sanitizer and remote content loaded with the
// file's path as referrer.
describe("WEB-001: exported HTML carries its own policy", () => {
  const doc = () => buildHtmlDocument("t", "<p>body</p>", katexVersion);
  const csp = () => /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(doc())?.[1] ?? "";

  it("has a CSP meta tag before any stylesheet link", () => {
    expect(csp()).not.toBe("");
    expect(doc().indexOf("Content-Security-Policy")).toBeLessThan(doc().indexOf("<link"));
  });

  it("allows no scripts, frames, forms or plugins", () => {
    const directives = Object.fromEntries(
      csp()
        .split(";")
        .map((d) => d.trim().split(/\s+/))
        .map(([name, ...values]) => [name, values]),
    );
    expect(directives["default-src"]).toEqual(["'none'"]);
    expect(directives["script-src"]).toBeUndefined();
    expect(directives["form-action"]).toEqual(["'none'"]);
    expect(directives["base-uri"]).toEqual(["'none'"]);
    expect(directives["style-src"]).toEqual(["'unsafe-inline'", "https://cdn.jsdelivr.net"]);
    expect(directives["font-src"]).toEqual(["https://cdn.jsdelivr.net"]);
    expect(directives["img-src"]).toEqual(["https:", "data:"]);
  });

  it("sends no referrer", () => {
    expect(doc()).toContain('<meta name="referrer" content="no-referrer">');
  });
});

