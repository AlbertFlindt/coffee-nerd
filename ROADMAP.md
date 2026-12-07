# Roadmap

Each milestone is a major version. Its items land as minor releases on the way; the major
release comes when the milestone is done. Order within a milestone is a suggestion. What's being
worked on right now is under "Next steps" in `PROGRESS.md`.

## 2.x: A server for more than one person
Goal: a household shares one server. The first account runs it, from the app, not a terminal.
Minor releases before 3.0.
- [x] The version line in Settings without the build date: "Version 2.1.0".
- [x] The first account is the administrator (a migration marks today's one account). Settings
      gets an Administration section that only it sees.
- [x] More accounts: the administrator adds one. To decide: a one-time password, or an invite
      link. With single sign-on, a new identity can get an account by itself (off by default).
      Every journal stays private; sharing the Library is under Later.
- [x] Ready for several at once: `busy_timeout` beside WAL, sign-in limits per account and per
      address, and an end-to-end test with two accounts saving shots at the same time.
- [x] Password in the app: change your own in Settings (asks for the current one). The
      administrator gives another account a one-time password, changed at its next sign-in, and
      signs out its devices. `scripts/reset-password.mjs` stays, for the administrator's own.
      No e-mail: nothing to set up.
- [x] Administrator settings: password sign-in on or off when single sign-on is set up (never
      the last way in), single sign-on making accounts, removing an account and its journal.
- [x] Backup for the administrator only (it holds every account's password hash); everyone else
      has Export everything.
- [x] Restore in the app: upload a backup in Administration, or on "Create your account". It is
      checked first, the current database is kept beside it in `/data`, and every device is
      signed out. The README's terminal steps stay as the fallback.
- [x] Automatic backups: every night into `/data/backups`, the last 7 kept, listed in
      Administration to download or restore.
- [x] Docker image for arm64 too (Raspberry Pi, most NAS), beside amd64.
- [ ] Single sign-on tried with Pocket ID, Authelia, Authentik and Tinyauth, with a short setup
      for each in the README.

## 3.0: More ways to brew
Goal: the journal works for cold brew and pour over, not only espresso.
- [x] A brew method on the recipe, from the brewer's gear kind. It goes into the fingerprint only
      when it is not espresso, so no recipe changes identity and nothing is migrated.
- [x] Cold brew: ratio, steep time in hours, in the fridge or at room temperature, diluted or
      not. A brewer (jar, toddy) as gear.
- [x] Pour over: bloom (water and time), pours, total time, water temperature. Dripper and
      filter as gear.
- [x] Home, the Journal and Insights per method.
- [ ] The Library per brew method. Today it is espresso's: My setup can't start a pour over or
      cold brew from your own gear and values, Add gear offers a "Machine" without saying it is
      espresso's, and only espresso has prep (puck prep). Input to design from: a My setup for
      each method; Gear grouped by method (a page per method between Gear and the kinds); prep
      for every method, not only puck prep. Design it before building (SPEC §4.9, §3).

## Later
- [ ] AeroPress and French press, on what 3.0 builds.
- [ ] Households: share Library items between accounts (the `shared` columns are in place).
- [x] More Insights cards: grind vs. time, sour/bitter vs. ratio, flavor families, grinders and
      baskets (score by roaster is built).
- [ ] Tap to type on the Setup sheet and pressure profile rows (−/+ only: 18 taps to 9.0 bar).
- [ ] A choice of units (degrees Fahrenheit, ounces).
- [ ] Tablet layouts, a light theme, focus and hover styles, and a layout for small phones.
- [ ] Measuring gear (scales, refractometers) and a marker for a burr change or recalibration.
- [x] A read-only API with a token per account, for Home Assistant (last shot, grams left).
