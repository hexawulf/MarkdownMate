import { describe, expect, it, vi } from "vitest";
import { createEditorShortcuts } from "./useKeyboardShortcuts";

describe("createEditorShortcuts", () => {
  it("only registers shortcuts that do something", () => {
    const actions = { onSave: vi.fn(), onExport: vi.fn(), onHelp: vi.fn(), onCommandPalette: vi.fn() };
    const shortcuts = createEditorShortcuts(actions);

    expect(shortcuts.map((s) => s.key)).toEqual(["s", "e", "/", "k"]);

    for (const shortcut of shortcuts) shortcut.action();
    expect(actions.onSave).toHaveBeenCalledTimes(1);
    expect(actions.onExport).toHaveBeenCalledTimes(1);
    expect(actions.onHelp).toHaveBeenCalledTimes(1);
    expect(actions.onCommandPalette).toHaveBeenCalledTimes(1);
  });

  it("does not claim the browser's and editor's own formatting keys", () => {
    const shortcuts = createEditorShortcuts({ onSave() {}, onExport() {}, onHelp() {}, onCommandPalette() {} });
    const claimed = shortcuts.map((s) => s.key);
    // "k" left this list in v5: the rule (d45a0b2) is "no shortcut that only
    // swallows the key", and Ctrl/Cmd+K now opens the command palette.
    for (const key of ["b", "i", "p"]) expect(claimed).not.toContain(key);
  });
});
