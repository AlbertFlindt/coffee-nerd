# Roadmap

Each milestone is a major version. Its items land as minor releases on the way; the major
release comes when the milestone is done. Order within a section is a suggestion. What's being
worked on right now is in `PROGRESS.md`; how things work is in `docs/SPEC.md`.

## 2.0: Moving and signing in without a terminal
Goal: moving to a new server, or signing in with the homelab's login, takes no terminal.
- [x] Import "Export everything" in Settings, and on "Create your account" for a new server.
- [x] Single sign-on: OpenID Connect and a sign-in proxy header, beside the password.

## 2.x: A server for more than one person
Goal: a household shares one server. The first account runs it, from the app, not a terminal.
Minor releases before 3.0.
- [ ] The version line in Settings without the build date: "Version 2.1.0".
- [ ] The first account is the administrator (a migration marks today's one account). Settings
      gets an Administration section that only it sees.
- [ ] More accounts: the administrator adds one. To decide: a one-time password, or an invite
      link. With single sign-on, a new identity can get an account by itself (off by default).
      Every journal stays private; sharing the Library is under Later.
- [ ] Ready for several at once: `busy_timeout` beside WAL, sign-in limits per account and per
      address, and an end-to-end test with two accounts saving shots at the same time.
- [ ] Password in the app: change your own in Settings (asks for the current one). The
      administrator gives another account a one-time password, changed at its next sign-in, and
      signs out its devices. `scripts/reset-password.mjs` stays, for the administrator's own.
      No e-mail: nothing to set up.
- [ ] Administrator settings: password sign-in on or off when single sign-on is set up (never
      the last way in), single sign-on making accounts, removing an account and its journal.
- [ ] Backup for the administrator only (it holds every account's password hash); everyone else
      has Export everything.
- [ ] Restore in the app: upload a backup in Administration, or on "Create your account". It is
      checked first, the current database is kept beside it in `/data`, and every device is
      signed out. The README's terminal steps stay as the fallback.
- [ ] Automatic backups: every night into `/data/backups`, the last 7 kept, listed in
      Administration to download or restore.
- [ ] Docker image for arm64 too (Raspberry Pi, most NAS), beside amd64.
- [ ] Single sign-on tried with Pocket ID, Authelia, Authentik and Tinyauth, with a short setup
      for each in the README.

## 3.0: More ways to brew
Goal: the journal works for cold brew and pour over, not only espresso.
- [ ] A brew method on the recipe (`recipe.method` is in place). It goes into the fingerprint,
      so recipe identity changes: agree the migration first. Espresso stays the default.
- [ ] Cold brew: ratio, steep time in hours, in the fridge or at room temperature, diluted or
      not. A brewer (jar, toddy) as gear.
- [ ] Pour over: bloom (water and time), pours, total time, water temperature. Dripper and
      filter as gear.
- [ ] Home, the Journal and Insights per method.

## Later
- [ ] AeroPress and French press, on what 3.0 builds.
- [ ] Households: share Library items between accounts (the `shared` columns are in place).
- [ ] More Insights cards: grind vs. time, sour/bitter vs. ratio, flavor families, grinders and
      baskets (score by roaster is built).
- [ ] Tap to type on the Setup sheet and pressure profile rows (−/+ only: 18 taps to 9.0 bar).
- [ ] A choice of units (degrees Fahrenheit, ounces).
- [ ] Tablet layouts, a light theme, focus and hover styles, and a layout for small phones.
- [ ] Measuring gear (scales, refractometers) and a marker for a burr change or recalibration.
- [ ] A read-only API with a token per account, for Home Assistant (last shot, grams left).
