// Editor settings (v5), remembered per browser in localStorage. localStorage
// can be unavailable (private mode, blocked storage), so every access is
// guarded and falls back to the default. Stored values are never trusted: a
// value of the wrong type or out of range reads as the default.
//
// Sync scroll keeps the key it has used since 4.0 so existing choices survive.

export interface EditorSettings {
  fontSize: number;
  wordWrap: boolean;
  lineNumbers: boolean;
  minimap: boolean;
  syncScroll: boolean;
}

export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 24;

export const DEFAULT_SETTINGS: EditorSettings = {
  fontSize: 14,
  wordWrap: true,
  lineNumbers: true,
  minimap: false,
  syncScroll: true,
};

export const SETTINGS_KEYS: Record<keyof EditorSettings, string> = {
  fontSize: 'markdownmate:fontSize',
  wordWrap: 'markdownmate:wordWrap',
  lineNumbers: 'markdownmate:lineNumbers',
  minimap: 'markdownmate:minimap',
  syncScroll: 'markdownmate:syncScroll',
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readBoolean(key: string, fallback: boolean): boolean {
  const v = read(key);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return fallback;
}

/** Clamp a font size into the allowed range; non-numbers give the default. */
export function clampFontSize(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.fontSize;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)));
}

export function readSettings(): EditorSettings {
  const rawSize = read(SETTINGS_KEYS.fontSize);
  return {
    fontSize: rawSize === null ? DEFAULT_SETTINGS.fontSize : clampFontSize(rawSize),
    wordWrap: readBoolean(SETTINGS_KEYS.wordWrap, DEFAULT_SETTINGS.wordWrap),
    lineNumbers: readBoolean(SETTINGS_KEYS.lineNumbers, DEFAULT_SETTINGS.lineNumbers),
    minimap: readBoolean(SETTINGS_KEYS.minimap, DEFAULT_SETTINGS.minimap),
    syncScroll: readBoolean(SETTINGS_KEYS.syncScroll, DEFAULT_SETTINGS.syncScroll),
  };
}

export function writeSetting<K extends keyof EditorSettings>(key: K, value: EditorSettings[K]): void {
  try {
    localStorage.setItem(SETTINGS_KEYS[key], String(value));
  } catch {
    // Ignore: a blocked localStorage just means the setting is not persisted.
  }
}
