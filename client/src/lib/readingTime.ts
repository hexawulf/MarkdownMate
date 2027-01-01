/** Average silent reading speed used for the status bar estimate. */
export const WORDS_PER_MINUTE = 200;

/** "3 min read", "< 1 min read", or '' for an empty document. */
export function readingTimeLabel(words: number): string {
  if (words <= 0) return '';
  const minutes = Math.round(words / WORDS_PER_MINUTE);
  return minutes < 1 ? '< 1 min read' : `${minutes} min read`;
}
