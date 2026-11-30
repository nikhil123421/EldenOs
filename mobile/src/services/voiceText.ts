/**
 * Pure helpers for in-app voice input.
 *
 * Kept free of React and React Native imports so they can be unit-tested
 * directly.
 */

/** Append a transcript to existing text without clobbering the user's words. */
export function mergeTranscript(existing: string, transcript: string): string {
  const clean = transcript.trim();
  if (!clean) {
    return existing;
  }
  const base = existing.trimEnd();
  if (!base) {
    return clean;
  }
  return `${base} ${clean}`;
}
