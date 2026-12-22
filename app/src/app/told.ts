/** Everything the app itself can say when a bend cannot be built. Errors from the browser or from a service are worded for programmers, so those are never shown. tests/start.test.ts checks this list against the code. */
export const OURS = new Set([
  'There is no road here. Pick a spot on a road.',
  'There is no road data for this spot. Try another one.',
  'The map did not load here. Try again in a moment.',
  'The map service did not answer. Try again in a moment.',
  'The ride did not load completely. Check your connection and try again.',
]);
/** What to tell the user about an error. */
export const told = (e: unknown) => { const m = e instanceof Error ? e.message : ''; return OURS.has(m) ? m : 'That bend could not be built. Try another one.'; };
