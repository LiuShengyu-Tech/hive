/** Shared `prefers-reduced-motion` check — used by anything in the Chat
 * console that animates (progressive reveal, auto-scroll). */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
