// Loaded into the test servers and their seed with `node --import` (playwright.config.ts): Date runs
// E2E_CLOCK_OFFSET ms off the real clock, so every installation shares the tests' clock (clock.ts).
const offset = Number(process.env.E2E_CLOCK_OFFSET ?? 0);
if (offset) {
  const RealDate = Date;
  class TestDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...args);
    }
    static now() {
      return RealDate.now() + offset;
    }
  }
  globalThis.Date = TestDate;
}
