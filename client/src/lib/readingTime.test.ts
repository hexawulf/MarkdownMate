import { describe, expect, it } from "vitest";
import { readingTimeLabel } from "./readingTime";

describe("readingTimeLabel", () => {
  it("is empty for no words", () => expect(readingTimeLabel(0)).toBe(""));
  it("says under a minute for short texts", () => expect(readingTimeLabel(50)).toBe("< 1 min read"));
  it("rounds to whole minutes at 200 words per minute", () => {
    expect(readingTimeLabel(200)).toBe("1 min read");
    expect(readingTimeLabel(650)).toBe("3 min read");
  });
});
