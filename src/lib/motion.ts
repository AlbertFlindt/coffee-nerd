// Small touches of motion and feel, all left out when the phone asks for reduced motion.

/** True when the phone or browser asks for reduced motion. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A short buzz under the finger (Android; Safari has no vibration). Called from a tap, which
 * browsers require; does nothing where vibration is missing.
 */
export function buzz(ms = 8): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms);
  }
}
