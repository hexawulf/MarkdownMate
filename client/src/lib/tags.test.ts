import { describe, expect, it } from "vitest";
import { collectTags, hasTag, MAX_TAG_LENGTH, MAX_TAGS, normalizeTag, normalizeTags, parseTagInput } from "./tags";

describe("tags", () => {
  it("normalizes one tag", () => {
    expect(normalizeTag("  work   notes ")).toBe("work notes");
    expect(normalizeTag("a,b")).toBe("a b");
    expect(normalizeTag("x".repeat(100))).toHaveLength(MAX_TAG_LENGTH);
    expect(normalizeTag("   ")).toBe("");
  });

  it("cleans untrusted lists: strings only, no empties, no duplicates, capped", () => {
    expect(normalizeTags(["Work", "work", " ideas ", "", 3, null, { a: 1 }, "Todo"])).toEqual(["Work", "ideas", "Todo"]);
    expect(normalizeTags("work")).toEqual([]);
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags(Array.from({ length: 50 }, (_, i) => `t${i}`))).toHaveLength(MAX_TAGS);
  });

  it("parses comma-separated input", () => {
    expect(parseTagInput("work, ideas ,, todo")).toEqual(["work", "ideas", "todo"]);
  });

  it("collects distinct tags across documents, sorted", () => {
    const docs = [{ tags: ["b", "A"] }, { tags: ["a", "c"] }, {}];
    expect(collectTags(docs)).toEqual(["A", "b", "c"]);
  });

  it("matches tags case-insensitively", () => {
    expect(hasTag({ tags: ["Work"] }, "work")).toBe(true);
    expect(hasTag({ tags: ["Work"] }, "wor")).toBe(false);
    expect(hasTag({}, "x")).toBe(false);
  });
});
