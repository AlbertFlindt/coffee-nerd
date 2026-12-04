// The end-to-end tests' clock: every server, its seed and every page run as if it were a Wednesday
// at 10:00 in Copenhagen (the seed's time zone), the latest one before the run, ticking on from there.
// So "Today" never turns into "Yesterday" during a run and the week always has days behind it.
// The servers get it through tests/e2e/fixed-clock.mjs, the pages through `fixClock`.
import type { Browser, BrowserContext, Page } from '@playwright/test';

const TIME_ZONE = 'Europe/Copenhagen';
const DAY = 86_400_000;

/** How far a time zone's clock is ahead of UTC at `t`, in ms. */
function zoneOffset(t: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric'
    })
      .formatToParts(t)
      .map((p) => [p.type, Number(p.value)])
  );
  const local = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return local - Math.floor(t / 1000) * 1000;
}

/** The latest Wednesday 10:00 in Copenhagen at or before `now`, as UTC ms. */
export function latestWednesdayMorning(now: number): number {
  for (let back = 0; back <= 7; back++) {
    const t = now - back * DAY;
    const local = new Date(t + zoneOffset(t));
    if (local.getUTCDay() !== 3) continue;
    const morning = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 10);
    const utc = morning - zoneOffset(morning);
    if (utc <= now) return utc;
  }
  throw new Error('No Wednesday in the last week');
}

/** Set once by playwright.config.ts; the servers and the test workers inherit it. */
export const OFFSET = Number(process.env.E2E_CLOCK_OFFSET ?? 0);

/** The tests' "now", on the servers' clock. */
export const testNow = () => Date.now() + OFFSET;

/** Pages of this context run on the servers' clock. Call it before the first page opens. */
export async function fixClock(context: BrowserContext): Promise<void> {
  if (OFFSET) await context.clock.install({ time: testNow() });
}

/** A page in a new context on the servers' clock. */
export async function openPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await fixClock(context);
  return context.newPage();
}

/** The calendar day in Copenhagen at `t`, as YYYY-MM-DD. */
export function localDay(t: number): string {
  return new Date(t + zoneOffset(t)).toISOString().slice(0, 10);
}
