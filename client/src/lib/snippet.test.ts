import { describe, expect, it } from "vitest";
import { documentSnippet } from "./snippet";

describe("documentSnippet", () => {
  it("uses the first body line, not the heading", () => {
    expect(documentSnippet("# Title\n\nSome **bold** text and a [link](https://x.y).\n\nMore")).toBe(
      "Some bold text and a link.",
    );
  });

  it("skips fenced code and list markers", () => {
    expect(documentSnippet("```js\nconst a = 1\n```\n- [x] ship it")).toBe("ship it");
  });

  it("falls back to the heading when there is no body text", () => {
    expect(documentSnippet("# Only a heading\n\n## And another")).toBe("Only a heading");
  });

  it("is empty for an empty document", () => {
    expect(documentSnippet("")).toBe("");
    expect(documentSnippet("\n\n  \n")).toBe("");
  });

  it("clips long lines with an ellipsis", () => {
    const s = documentSnippet("word ".repeat(100), 20);
    expect(s.length).toBeLessThanOrEqual(20);
    expect(s.endsWith("…")).toBe(true);
  });

  it("only looks at the start of a huge document", () => {
    const huge = "\n".repeat(10_000) + "late text";
    const start = performance.now();
    expect(documentSnippet(huge)).toBe("");
    expect(performance.now() - start).toBeLessThan(50);
  });
});
