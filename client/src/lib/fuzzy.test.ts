import { describe, expect, it } from "vitest";
import { fuzzyFilter, fuzzyMatch } from "./fuzzy";

describe("fuzzyMatch", () => {
  it("matches characters in order, case-insensitively", () => {
    expect(fuzzyMatch("mtg", "Meeting notes")).not.toBeNull();
    expect(fuzzyMatch("MEET", "meeting")).not.toBeNull();
    expect(fuzzyMatch("gtm", "Meeting")).toBeNull();
  });

  it("matches everything with an empty query", () => {
    expect(fuzzyMatch("  ", "x")).toEqual({ score: 0, positions: [] });
  });

  it("prefers contiguous and word-start matches", () => {
    const contiguous = fuzzyMatch("read", "Reading list")!.score;
    const scattered = fuzzyMatch("read", "Rules about database design")!.score;
    expect(contiguous).toBeGreaterThan(scattered);
  });

  it("stays fast on long inputs", () => {
    const text = "a".repeat(200_000) + "b";
    const start = performance.now();
    expect(fuzzyMatch("a".repeat(500) + "b", text)).not.toBeNull();
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("fuzzyFilter", () => {
  const items = ["Meeting notes", "Reading list", "Ideas", "Read me"];

  it("returns the items unchanged for an empty query", () => {
    expect(fuzzyFilter(items, "", (s) => s)).toEqual(items);
  });

  it("drops non-matches and ranks the best match first", () => {
    expect(fuzzyFilter(items, "read", (s) => s)).toEqual(["Read me", "Reading list"]);
  });

  it("matches each word of the query on its own, in any order", () => {
    const commands = ["Switch to dark theme theme dark light mode", "View: Preview only mode"];
    expect(fuzzyFilter(commands, "dark light theme", (s) => s)).toEqual([commands[0]]);
    expect(fuzzyFilter(commands, "only preview", (s) => s)).toEqual([commands[1]]);
    expect(fuzzyFilter(commands, "preview banana", (s) => s)).toEqual([]);
  });

  it("keeps the original order for equal scores", () => {
    expect(fuzzyFilter(["b x", "a x"], "x", (s) => s)).toEqual(["b x", "a x"]);
  });
});
