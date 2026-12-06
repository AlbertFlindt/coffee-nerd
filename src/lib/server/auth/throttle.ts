// Slows down password guessing (docs/SPEC.md §3, "Sign-in limits"). Kept in memory, two limits:
// - per account name: after 5 wrong passwords for one name within 15 minutes, signing in to it waits a
//   minute. The name as typed (its key, account-name.js), whether or not such an account exists, so
//   the answer never tells which names exist.
// - per address the request comes from: after 20 wrong passwords within 15 minutes, whatever the
//   names, that address waits a minute, so trying a few passwords at each of many names is no faster.
//   Behind a reverse proxy every request comes from the proxy's address unless ADDRESS_HEADER says
//   where to read the browser's; then this limit is one for everyone behind the proxy. ADDRESS_HEADER
//   and a sign-in proxy (TRUSTED_HEADER) exclude each other: the server refuses to start with both.
// Signing in and the current password asked on Change password both count. An attempt counts before
// its password is checked, so many sent at once are limited like many sent one after another. A right
// password takes back only its own attempt: no other failure is cleared, not even its account's,
// which may be someone else's guesses; failures expire after 15 minutes.

const WINDOW = 15 * 60_000;
const WAIT = 60_000;
export const ACCOUNT_FAILURES = 5;
export const ADDRESS_FAILURES = 20;
/** At most this many names, and as many addresses, are kept; the longest quiet ones go first. */
const MAX_KEYS = 10_000;

/**
 * Failure times per key, each list holding only the last 15 minutes. Kept keys (the names of existing
 * accounts) are never pushed out by the cap, only by time: otherwise sending wrong passwords for
 * 10,000 made-up names, from many addresses, would wipe an account's failures and buy fresh guesses.
 * There are at most as many of them as there are accounts.
 */
class FailureLog {
  private failures = new Map<string, number[]>();
  private kept = new Map<string, number[]>();

  constructor(private readonly max: number) {}

  private recent(key: string, now: number): number[] {
    const map = this.kept.has(key) ? this.kept : this.failures;
    const times = (map.get(key) ?? []).filter((t) => now - t < WINDOW);
    if (times.length === 0) map.delete(key);
    return times;
  }

  retryAfter(key: string, now: number): number {
    const recent = this.recent(key, now);
    if (recent.length < this.max) return 0;
    return Math.max(0, recent[recent.length - 1] + WAIT - now);
  }

  record(key: string, now: number, keep = false): void {
    const times = [...this.recent(key, now), now];
    // Re-inserted, so each map runs from the key that failed longest ago to the latest.
    this.failures.delete(key);
    this.kept.delete(key);
    (keep ? this.kept : this.failures).set(key, times);
    this.sweep(this.failures, now, MAX_KEYS);
    this.sweep(this.kept, now, Infinity);
  }

  withdraw(key: string, at: number): void {
    const map = this.kept.has(key) ? this.kept : this.failures;
    const times = map.get(key);
    const index = times?.lastIndexOf(at) ?? -1;
    if (index < 0) return;
    times!.splice(index, 1);
    if (times!.length === 0) map.delete(key);
  }

  /** Drops keys from the front while their last failure has expired or there are too many. */
  private sweep(map: Map<string, number[]>, now: number, max: number): void {
    for (const [key, times] of map) {
      const expired = times.length === 0 || now - times[times.length - 1] >= WINDOW;
      if (!expired && map.size <= max) break;
      map.delete(key);
    }
  }

  get size(): number {
    return this.failures.size + this.kept.size;
  }
}

/**
 * Who an attempt is from and for: the account name's key and the request's address; `exists` when an
 * account has that name, so its failures are kept whatever else comes in.
 */
export type Attempt = { account: string; address: string; exists?: boolean };

export class SignInThrottle {
  private accounts = new FailureLog(ACCOUNT_FAILURES);
  private addresses = new FailureLog(ADDRESS_FAILURES);

  /** Milliseconds to wait before this attempt; 0 when it may go ahead. */
  retryAfter(attempt: Attempt, now: number): number {
    return Math.max(
      this.accounts.retryAfter(attempt.account, now),
      this.addresses.retryAfter(addressKey(attempt.address), now)
    );
  }

  recordFailure(attempt: Attempt, now: number): void {
    this.accounts.record(attempt.account, now, attempt.exists);
    this.addresses.record(addressKey(attempt.address), now);
  }

  /** Takes back the attempt recorded at `at` (its password was right); every other failure stays. */
  withdraw(attempt: Attempt, at: number): void {
    this.accounts.withdraw(attempt.account, at);
    this.addresses.withdraw(addressKey(attempt.address), at);
  }

  /** How many names and addresses are kept (for the test of the cap). */
  get keys(): number {
    return this.accounts.size + this.addresses.size;
  }
}

/**
 * The address as the limit counts it: an IPv4 address that arrives as IPv6 (`::ffff:192.0.2.7`) as
 * IPv4, and an IPv6 address by its first 64 bits, the part one household or phone is given (the rest
 * it may change at will).
 */
export function addressKey(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(':')) return address;
  const [head, tail = ''] = address.split('%')[0].toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = address.includes('::')
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/**
 * The request's address for the limits: the connection's, or the one ADDRESS_HEADER names (set behind
 * a reverse proxy). Should that header be missing, every such request shares one limit.
 */
export function clientAddress(getClientAddress: () => string): string {
  try {
    return getClientAddress();
  } catch (failure) {
    // adapter-node throws when ADDRESS_HEADER is set and the request lacks the header (or addresses).
    if (failure instanceof Error && /ADDRESS_HEADER|XFF_DEPTH/.test(failure.message))
      return 'unknown';
    throw failure;
  }
}

/** The server's limits on password guesses (sign-in and Settings › Change password). */
export const passwordGuesses = new SignInThrottle();
