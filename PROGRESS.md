# Progress / handoff
**Last updated:** 2026-12-09. **Latest release:** 2.1.0 (details in `CHANGELOG.md`).
How things work: `docs/SPEC.md`.

## Current state
The whole app is built: the shot form, the Journal and shot detail, the Library (Beans, Gear per
brew method, Brew prep, Tags), My setup for each brew method, Home, Insights, the step-by-step start, offline use as an installed
app, Settings with steps, exports and import, and single sign-on (OpenID Connect and a
sign-in proxy header) beside the password. The first account is the administrator; only it sees
Administration (the server's accounts, adding one, giving one a new one-time password or removing it
with its journal, sign-in options when single sign-on is set up, downloading or restoring the backup, and the nightly automatic backups in `/data/backups`, the last 7 kept) in Settings. Everyone changes their own password in Settings.
Every journal is private to its account. For contributors: `CONTRIBUTING.md`,
`CODE_OF_CONDUCT.md`, and in `.github/` the bug report and feature request forms and the pull
request template.

**Verified:**
- Every screen has an end-to-end test at 412 × 915 against the production build, on an empty
  and on a seeded database. Domain logic and repository functions have unit and integration tests.
- On a Pixel 8a (2026-10-26): installed from Chrome, the app opens standalone with the status bar,
  and Android's gesture bar is dark. Offline use works in Chrome, Vanadium and Firefox.
- On a Pixel 8a (2026-10-27): the app left open across an update, then opened in airplane mode,
  runs the new version's own scripts.
- No secrets in the git history (2026-10-30): every commit on every branch searched for keys,
  tokens, private keys, passwords and committed `.env` or database files. Only `.env.example` and
  the published test passwords turned up.
- The Docker image is public (2026-10-30): `ghcr.io/albertflindt/coffee-nerd:latest` downloads
  without signing in.
- `main` is protected (2026-12-02): a ruleset with no bypass requires a pull request and the checks
  Check, lint, test, build; End-to-end tests; Docker image (passes once the amd64 and arm64 images
  both pass); Version and changelog; No Claude session links. Force pushes and deleting `main` are blocked.
- The release path (2026-12-02): Release run by hand published 1.5.0 from its merge after CI there
  was cancelled. On `main`, "Publish image" pushes the image the Docker image job tested, and the
  end-to-end tests run in Playwright's container image.

**Not verified:**
- The arm64 image on a real Raspberry Pi or NAS: CI builds and tests it on GitHub's arm64 runner.
- Single sign-on against a running Pocket ID, Authelia, Authentik or Tinyauth: the setups in `docs/single-sign-on.md` are
  written from each one's docs and checked against the code, and CI signs in through a test provider
  with their quirks (`tests/e2e/oidc-provider.mjs`) and a header sent from the test machine.
- Cold brew and pour over on the phone at the brew station, and the Library per brew method: tried
  in the tests and at 412 × 915 in Chromium only.
- The read-only API with a real Home Assistant: the REST sensor in `docs/home-assistant.md` is written from Home
  Assistant's docs; the tests read the API with Playwright's request client.
- The best recipe by standing (`docs/SPEC.md` §4.3) on a real journal: whether it picks the recipe you
  would; "Looks promising" is seen in unit tests only, as the demo data has no such recipe.
- Motion and feel (`docs/SPEC.md` §4.10) on the phone: the cross-fades, rolling numbers and buzz are
  tried in Chromium at 412 × 915 only; whether the buzz is felt on the Pixel 8a is not checked.
- Safari on iPhone and iPad on a device. CI runs the daily path (log, edit and delete a shot) in WebKit,
  Safari's engine (`tests/e2e/safari-shot.test.ts`); WebKit doesn't run on the Arch development machine.

## Next steps
The immediate ones. The milestones after them are in `ROADMAP.md`.
1. Try single sign-on with a real provider (under "Not verified").
2. Try the Library per brew method on the phone (Gear per method, a pour over My setup, a brew prep
   routine for pour over), then release milestone 3.0.
3. Try the new look on the phone (`docs/SPEC.md` §4.11): the screens are checked at 412 × 844 and
   412 × 915 in Chromium only. The design source does not have the new components yet: carry them
   over at its next sync.
4. The release of the CHANGELOG's "2.2.0 (unreleased)" is **3.0.0**, not 2.2.0: it carries milestone
   3.0, and a done milestone is a major (release skill). Bump it with `version.mjs bump 3.0.0` in the
   release pull request.

## Known issues / limitations
- **Offline, another brew method's form** opens only if the phone has kept it: it keeps the form "+" opens.
- **A server that does not answer** in 4 seconds counts as away: a kept page opens from its copy; a
  page the phone hasn't kept waits as long as the browser does.
- **What the phone keeps:** Home, the Journal (as last filtered) and the shot form for every open
  bean, after every change and at most once a minute. Other pages only once opened online.
  Reloading the shot form offline when the Journal opened it opens Home instead.
- **Across an update:** while a new version waits, a window still on the old scripts that moves
  between pages offline reads the newer version's data.
- **Shot form drafts** have no look of their own. A Save that reached the server just as the app
  closed opens again as an unsaved form; saving it again updates that same shot.
- **Waiting shots** are sent when the app opens, when the phone is back online, every 30 seconds
  while shots wait and right after a shot is kept. One that finishes its bean gets no "Undo" bar
  when it arrives. The next shot copies a waiting shot's values as they are; routine and gear
  changes since apply once the server has it. Over plain http a save that can't reach the server
  also waits on the phone.
- **A password reset** clears a phone's kept pages only when that phone next reaches the server.
- **A one-time password does not expire:** it works until it is replaced, however long it sits on
  paper. The administrator can give a new one at any time, which ends the old one.
- **Sign-in limits live in memory:** a restart forgets them. Behind a reverse proxy the per-address
  limit is one for everyone unless `ADDRESS_HEADER` is set (`docs/reverse-proxy.md`; never with a sign-in proxy).
  A wrong password a minute keeps that name waiting (SPEC §3, Sign-in limits).
- **Single sign-on making accounts** makes a second account for someone who already has one but
  signs in unlinked; they link first. Removing an account cannot be undone outside a backup.
- **The backup copies every account** on the server, password hashes included, so only the administrator can download it.
- **Restoring a backup** keeps the earlier database in `/data` (`coffee-nerd-before-restore-*.db`) until the operator deletes it; a backup over `BODY_SIZE_LIMIT` needs the terminal steps in `docs/backup-and-restore.md`.
- **Automatic backups** sit on the data volume (`docs/backup-and-restore.md`: copy them elsewhere); their last failure is
  kept in memory, so a restart forgets it until the next run fails again.
- **Import:** outside Docker, `node build` takes files up to 512 KB (about 600 shots) unless `BODY_SIZE_LIMIT` is set.
- **Editing a shot on an exact tie** between two recipes: the form and the server can pick a
  different recipe for the tag.
- **A routine kept only by a Brew next mark** counts as used, so it is archived, not deleted.
- **Chart rows under 44 px:** Home's Roast age and Consistency rows are 30 px and Insights' chart
  rows 30–40 px, as the design draws them. The weekly line and the hour grid pick what is under
  a sliding finger instead. Two recipes with the same grind and dose read the same on
  Consistency, the second with "(2)".
- **The score row** has 11 buttons (0–10), about 31 px wide, where `design-system/components.md`
  still says 1–10 in 10 buttons: the next design-system sync should take 0–10 and its words.
- **Edit My setup** with more than two of your own features scrolls its form area.
- **Two end-to-end tests fail now and then, cause unknown:** `tab-home.test.ts` "Save shot" from Home
  (the Journal heading doesn't show after deleting the shot it saved) and `tab-app.test.ts` "on the first
  visit the app is ready offline" (Home isn't kept within 15 s). Each failed once in about 16 full local
  runs. CI keeps a trace of a failed test in the `playwright-report` artifact: read it before changing either.
- **The push guard** also blocks a command whose commit text looks like a push to `main`. Safe side.
- **`npm audit`:** 4 moderate advisories from an old esbuild inside drizzle-kit (development only,
  not in the Docker image). Recheck when drizzle-kit updates.
