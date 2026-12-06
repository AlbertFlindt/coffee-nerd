// Slows down password guessing: after 5 wrong passwords within 15 minutes, sign-in waits a minute.
// Kept in memory, one limit for the whole server: signing in and the current password asked when
// changing it in Settings both count, so neither is a faster way to guess.

const WINDOW = 15 * 60_000;
const MAX_FAILURES = 5;
const WAIT = 60_000;

export class SignInThrottle {
  private failures: number[] = [];

  recordFailure(now: number): void {
    this.failures = [...this.failures.filter((t) => now - t < WINDOW), now];
  }

  reset(): void {
    this.failures = [];
  }

  /** Milliseconds to wait before the next attempt; 0 when sign-in is allowed. */
  retryAfter(now: number): number {
    const recent = this.failures.filter((t) => now - t < WINDOW);
    if (recent.length < MAX_FAILURES) return 0;
    return Math.max(0, recent[recent.length - 1] + WAIT - now);
  }
}

/** The server's one limit on password guesses (sign-in and Settings › Change password). */
export const passwordGuesses = new SignInThrottle();
