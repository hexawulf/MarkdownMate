// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { clampFontSize, DEFAULT_SETTINGS, readSettings, SETTINGS_KEYS, writeSetting } from "./settings";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("editor settings", () => {
  it("reads the defaults when nothing is stored", () => {
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("round-trips every setting", () => {
    writeSetting("fontSize", 18);
    writeSetting("wordWrap", false);
    writeSetting("lineNumbers", false);
    writeSetting("minimap", true);
    writeSetting("syncScroll", false);
    expect(readSettings()).toEqual({ fontSize: 18, wordWrap: false, lineNumbers: false, minimap: true, syncScroll: false });
  });

  it("keeps the sync scroll key existing users already have", () => {
    expect(SETTINGS_KEYS.syncScroll).toBe("markdownmate:syncScroll");
    localStorage.setItem("markdownmate:syncScroll", "false");
    expect(readSettings().syncScroll).toBe(false);
  });

  it("treats bad stored values as the default", () => {
    localStorage.setItem(SETTINGS_KEYS.fontSize, "huge");
    localStorage.setItem(SETTINGS_KEYS.wordWrap, "maybe");
    localStorage.setItem(SETTINGS_KEYS.minimap, "1");
    const s = readSettings();
    expect(s.fontSize).toBe(DEFAULT_SETTINGS.fontSize);
    expect(s.wordWrap).toBe(DEFAULT_SETTINGS.wordWrap);
    expect(s.minimap).toBe(DEFAULT_SETTINGS.minimap);
  });

  it("clamps the font size into 10..24", () => {
    expect(clampFontSize(3)).toBe(10);
    expect(clampFontSize(99)).toBe(24);
    expect(clampFontSize("15.6")).toBe(16);
    expect(clampFontSize(Number.NaN)).toBe(DEFAULT_SETTINGS.fontSize);
  });

  it("falls back to defaults when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => writeSetting("fontSize", 20)).not.toThrow();
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);
  });
});
