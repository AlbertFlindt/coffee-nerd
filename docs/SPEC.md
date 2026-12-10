# Coffee Nerd — specification

How Coffee Nerd works today: the data model, recipe matching, prefill, best recipe, the Insights
query system, the offline queue and the read-only API. Release history is in `CHANGELOG.md`; open work is in
`PROGRESS.md`.

---

## 1. Principles

1. **Recipe = intent, shot = result**. A recipe is never edited. Saving a shot with different values finds or creates another recipe.
2. **History never changes**. A recipe stores a snapshot of its setup values together with the labels and units as they were.
3. **Hand-set and custom things are JSON**, each shape checked by one schema (Zod) in shared TypeScript code. Things Insights filters or groups by constantly get real columns.
4. **Decimal numbers are stored as whole numbers in thousandths.** 18.0 g is stored as `18000`, grind 1.6 as `1600`. Floating-point values drift (0.1 + 0.2 is not exactly 0.3), and drift would break recipe matching. The code converts at the edges; nobody sees thousandths in the UI.
5. **IDs are UUID version 7** strings. They can be made on the phone (needed for the offline queue), never collide, and sort by creation time.
6. **Everything a person creates belongs to their account** (`owner_id`). Library items also carry `shared` (off by default, no UI yet).
7. **Things that shots point to are archived, not deleted** (`archived_at`). Archived beans, gear, steps and routines disappear from pickers, but past shots keep their links. Gear and routines that a My setup uses (any brew method's) cannot be archived. A bean that no shot points to can be deleted.
8. **Times are stored in UTC** (milliseconds). The user's time zone decides what "Today" and "this week" mean; weeks start on Monday (ISO weeks).
9. **Every recipe has a brew method** (`espresso`, `cold_brew`, `pour_over`): the kind of gear in its brewer slot decides it (a machine brews espresso). It is part of the recipe's identity, but only when it is not espresso, so every recipe from before brew methods kept its fingerprint and nothing was migrated (§3, `recipe`).

---

## 2. Entities at a glance

| Entity | What it is | Main links |
|---|---|---|
| `user` | An account | owns everything below |
| `user_settings` | Espresso's My setup and preferences | one per user; points to gear and a routine |
| `method_setup` | My setup of another brew method | one per user and method; points to gear and a routine |
| `app_state` | Fast-changing state: Home's bean, Brew next, last graph | one per user; points to a bean and a recipe |
| `bean` | One bag of coffee | may point to an earlier bag ("Same as before") |
| `gear` | A machine, grinder or basket | used by recipes |
| `prep_step` | One brew prep step and its setting | used inside routines |
| `routine` | An ordered list of steps with values, for one or more brew methods | used by recipes |
| `recipe` | What you set: bean, gear, routine, grind, dose, setup | has many shots |
| `shot` | What you got: yield, time, taste | belongs to one recipe |
| `tag` | A flavor note in a fixed family | linked to shots |
| `shot_tag` | Which flavor notes a shot has | shot ↔ tag |

```mermaid
erDiagram
  USER ||--|| USER_SETTINGS : "has"
  USER ||--|| APP_STATE : "has"
  USER ||--o{ BEAN : "owns"
  USER ||--o{ GEAR : "owns"
  USER ||--o{ PREP_STEP : "owns"
  USER ||--o{ ROUTINE : "owns"
  USER ||--o{ TAG : "owns"
  BEAN |o--o{ BEAN : "re-buy of"
  BEAN ||--o{ RECIPE : "dialed in as"
  GEAR ||--o{ RECIPE : "machine, grinder, basket"
  ROUTINE |o--o{ RECIPE : "brew prep"
  ROUTINE }o--o{ PREP_STEP : "ordered steps (JSON)"
  RECIPE ||--o{ SHOT : "attempts"
  SHOT ||--o{ SHOT_TAG : "tagged"
  TAG ||--o{ SHOT_TAG : "used in"
  APP_STATE |o--o| RECIPE : "brew next"
  APP_STATE |o--o| BEAN : "current bean"
```

---

## 3. Entities in detail

Every table also has `created_at` and `updated_at`. Decimal quantities are in thousandths (principle 4).

### `user`
`id`, `name`, `email` (optional, unused for now), `password_hash`, `oidc_subject` (the linked OpenID Connect identity, `<issuer> <sub>`, unique), `proxy_user` (the linked name a sign-in proxy sends, unique), `is_admin` (0/1, default 0: the administrator), `must_change_password` (0/1, default 0: signed in with a one-time password, migration 0010). `name_key` (unique, migration 0011). Every name that comes in (adding an account, signing in, the reset script) is read in Unicode NFC without surrounding spaces, so "é" typed as one character or as "e" and an accent is one name; names are unique ignoring case, and `name_key` (that name lowercased, computed in app code since SQLite's `lower()` knows only ASCII) lets the database refuse a second one even when two requests race. Migration 0011 gives existing rows `lower(trim(name))` and the server sets the exact key when it starts.

The first visit creates the first account on "Create your account" (a name, and a password of at least 8 characters typed twice), choosing **New journal** (the default; the step-by-step start follows) or **Move my journal** (an "Export everything" file is imported with the account, §4.8, and Home opens), or **Restore backup** (a whole server's backup, below; no account is made here, the backup's accounts sign in); after that, signed-out visits go to "Sign in". Each password field has a button that shows or hides what was typed. A wrong name or password says only that they do not match; after 5 wrong passwords for one name within 15 minutes, signing in with that name waits a minute, and after 20 from one address, that address waits a minute (**Sign-in limits**, below). A forgotten password: the administrator gives the account a one-time password (below); the administrator's own, or a lockout, is reset on the server (`scripts/reset-password.mjs [name]`: the administrator's, or the named account's, ignoring case; an empty name is refused rather than taken for the administrator; it signs out that account's devices, clears `must_change_password`, as the password is typed there, and turns password sign-in back on if it was off). The password is stored as a salted scrypt hash with its parameters (N = 2^14, r = 8, p = 5, 16 MB per check); a hash made with older parameters is replaced at the next sign-in.

**Single sign-on** sits beside the password, which stays unless the administrator turns it off (**Administration › Sign-in**, below). The server turns it on with environment variables; a method half set up stops the server from starting, naming what is missing.
- **OpenID Connect** (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, optional `OIDC_NAME`, default "single sign-on"): the sign-in page shows "Sign in with {name}" under the primary action. It is the authorization code flow with PKCE (S256), a state and a nonce, kept ten minutes in an http-only cookie on the callback path, the client authenticated with its secret (basic), scope `openid`; the callback is `<address>/login/oidc/callback`, the address being the host the browser used, https only when the reverse proxy forwards `X-Forwarded-Proto: https`. An `http://` issuer is allowed for a provider on the home network. The provider's settings are fetched when first needed; their `issuer` must be `OIDC_ISSUER`, except that a trailing slash may differ (Authentik's ends in one), in which case the provider's own form is used. The ID token may be signed with any algorithm the provider lists, and must not be encrypted. The ID token's issuer and subject are the identity, so the subject must not change: Pocket ID and Authelia use a fixed user ID; in Authentik keep the subject mode on the hashed user ID.
- **Sign-in proxy** (`TRUSTED_HEADER`, such as `Remote-User`, and `TRUSTED_PROXY`, IP addresses or CIDR ranges, comma-separated): a request straight from one of those addresses that names, in that header, the linked name (exactly as sent) is signed in for that request, without a page in between. No session is kept for it, so signing out at the proxy, or another user there, counts at once. The header from any other address is ignored. The address is that of the connection: with `ADDRESS_HEADER` set the server does not start, as that header could be sent by anybody.
- **Nothing signs in until linked.** Settings always has a **Sign-in** section ("Change password" first); its single sign-on rows show when the server has either method. Signed in, "Link {name}" goes through the provider and back and stores its identity; "Link sign-in proxy" stores the name the proxy sends with that very request (only shown when one is sent; otherwise "Open Coffee Nerd through your proxy to link it"). "Unlink …" removes it at once. An identity linked to another account is refused.
- A sign-in through the provider that did not finish, or with an identity no account linked, opens the sign-in page with a line saying so ("This {name} account is not linked to the journal. Sign in with your password, then link it in Settings."); a provider that cannot be reached says so too.
- Signing out ends the session; while the proxy still names the linked user, the next visit signs in again. Back at the callback after it was used (the Back button), a signed-in browser goes on to Home, a signed-out one to the sign-in page with "Signing in with {name} did not finish. Try again."
- Linking and unlinking open Settings afresh; a link that is refused or did not finish says so under the section ("Linking did not finish. Nothing was changed.", "That account is already linked to another journal.", "Your proxy did not name you on this visit. Nothing was changed.").
- Requests to the provider are the only ones the server makes, and only when single sign-on is set up.

**The administrator** is the account with `is_admin`. The account made on "Create your account" is the administrator (and the seeded "Demo"); on a server from before 2.1, migration 0009 marks the oldest account (by `created_at`, then `id`), which until then was the only one. `is_admin` is read with the session on every request, so a change counts at once. Only the administrator sees an **Administration** section in Settings, whose row "Accounts and backup · Who uses this server, and a copy of it all" leads to **Administration** (`/settings/administration`, built without a design from the Settings rows): **Accounts**, every account on the server, oldest first, each with its name and "Administrator" or "Account" ("You · …" on your own), the list alone scrolling; and **Backup** › **Download backup** (below). Under the list, **Sign-in** when the server has single sign-on, then **Add an account** (below). The server checks every administrator page and action itself (403 "Only the administrator can open this page." for anyone else), never only by hiding the way there. Administration is on its own page because Settings is one screen of the account's own things (where the phone has less height, its rows scroll so Sign out and the version, last, stay within reach), and the server's things belong apart. It is never kept on the phone for offline use (§6).

**Add an account** (Administration, administrator only, checked on the server): a name (at most 60 characters, not one already used ignoring case: "There is already an account named Bea.") and the button "Add an account". The server creates the account with a **one-time password** and shows it once in place of the form: "One-time password for Bea", the password, and "Give it to Bea in person. Bea signs in with it, then chooses a password of their own. It is shown only this once."; "Done" brings the form back. The password is four groups of four lowercase letters and digits without 0, 1, i, l and o (`9fqx-3gaw-zfp6-kqgd`, about 79 bits, drawn with `crypto.randomInt`), easy to read out and type on a phone; it is stored only as a hash, like any password, and the page never shows it again. A one-time password instead of an invite link: no e-mail to set up, no need for the server to know its public address, and the same mechanism resets a password later. The new account is not the administrator and starts with what first run sets up and nothing else: `user_settings` (My setup empty, the administrator's time zone until its own browser sends one), `app_state` and the built-in flavor notes, so the step-by-step start follows.

**Change password** (Settings › Sign-in › "Change password · Asks for your current one first", `/settings/password`, built without a design from the Administration header and the sign-in fields): "Current password", "New password" (at least 8 characters) and "New password again", each with the show/hide button, the primary "Change password" and "Changing it signs out your other devices, not this one." The new ones are checked first ("The two new passwords are not the same.", "Use a password of at least 8 characters.", "Choose a new password other than your current one."); then the current one goes through the sign-in limits as a sign-in to this account from this address, counted before it is checked: wrong, "That is not your current password."; too many, "Too many tries. Wait a minute and try again." Changed, every other session of the account ends and this device's stays ("Password changed. Your other devices are signed out."); through a sign-in proxy, which keeps no session, every session ends. Every account has a password hash (`password_hash` is not null), so every account can use it; one whose password nobody knows gets a one-time password from the administrator.

**Give a one-time password** (Administration, administrator only, checked on the server): each account row is a button. Another account's opens a confirmation, "Give Bea a one-time password?", "Bea's password stops working and Bea is signed out on every device. Bea signs in with the new one, then chooses a new password.", with "Give a one-time password" as the muted-red choice (it deletes the account's password and sign-ins) and "Keep it". Giving it replaces the password with a new one-time password, sets `must_change_password` and deletes every `session` row of the account, in one transaction; the password is shown once under the heading "One-time password", like a new account's, with "Bea's devices are signed out". An account that has not yet replaced its one-time password says "Has not chosen a password yet" in the list. Since 2.1.0 another account's row first opens a dialog with its name, its line and its number of shots, and the choices "Give a one-time password", "Remove account and journal" and "Close" (with password sign-in off, a row goes straight to removing it). Your own row opens "This is your own account": change it in Settings (a "Change password" link), or with the reset script when forgotten; the server refuses it too ("Change your own password in Settings, or with the reset script on the server."), so an administrator never locks themself into "Choose a new password" with a password only they just saw. A one-time password does not expire: it works until replaced, and giving a new one ends the old one (an expiry would need its own column and a check on every way in, for little gain while the administrator can reissue at any time).

**Choose a new password** (`/choose-password`, built from "Create your account"): while `must_change_password` is set, every page, form action and endpoint (the offline list and the queue too) answers with a redirect there, checked in the server's hook; only it and Sign out work. It says "Welcome, Bea. You signed in with a one-time password. Choose your own to go on.", with "New password" (at least 8 characters) and "New password again", each with the show/hide button, "Save password", "Sign out" and "Your journal is private. Saving signs out your other devices." The new password must differ from the one-time password ("Choose a password other than the one-time password."). Only an account with the flag can use it (checked again when saving). Saving it clears the flag, ends every session of the account and signs this device in again, takes the browser's time zone, and opens the step-by-step start (Home when nothing is missing). The flag counts for every way in, single sign-on and the sign-in proxy included: the one-time password is known to the administrator and may be on paper, so it must not keep opening the account because its owner happens to sign in another way. (A new account can only link single sign-on after signing in with its password anyway.) The page is never kept on the phone, and a redirect to it counts as signed out for what the phone keeps (§6).

**Every journal is private.** Every query is scoped by the signed-in account (`owner_id` / `user_id`); ids are UUID v7 and can be guessed, so an id of another account in an address or a form answers as one that does not exist (404, or the form's "not found"), changes nothing and shows nothing; a filter naming one is ignored. A shot id another account uses is refused, never reused; an import whose ids belong to another account is refused whole ("This file holds entries of another account on this server. Nothing was imported."), into an empty journal too. The administrator sees the accounts' names and how many shots each holds (said before removing one), nothing else of their journals, except in the backup. `src/lib/server/db/privacy.test.ts` calls every repository function as one account with the other's ids. Sharing the Library between accounts comes later.

**Remove account and journal** (Administration, administrator only, checked on the server): a confirmation names what goes, "Remove Bea and their journal?", "Bea's account and journal are deleted: 214 shots, and every bean, piece of gear, routine, flavor note and setting. Bea is signed out on every device. This cannot be undone.", with "Remove account and journal" as the muted-red choice and "Keep it". The server deletes the account's `user` row and every row with its id as `owner_id` or `user_id` (shots and their `shot_tag` rows, recipes, beans, gear, prep steps, routines, tags, `tag_merged`, `tag_pair_kept`, `user_settings`, `app_state`, sessions) in one transaction, foreign keys checked at its end; other accounts' rows are never touched (`auth/admin-settings.test.ts` checks every table). Never your own account ("You cannot remove your own account.") and never the last administrator. Afterwards: "Bea and their journal are removed." A deletion, not an archive: the journal belongs to the person, who keeps it with Export everything first; the backup still holds it. Shots still waiting on a removed account's phone (§6) stay there and are never sent: they belong to an account the server no longer has, and the queue sends an entry only for its own account. While single sign-on makes accounts, someone removed who signs in with it again gets a new, empty account; turn that off first to keep them out.

**Administration › Sign-in** (only when the server has single sign-on), two switches, saved as they are tapped:
- **"Sign in with a password"**, on by default. Off: the sign-in page shows no name and password, only "Sign in with {name}" as the primary action (with only a sign-in proxy, "Open Coffee Nerd through your sign-in proxy to sign in."), and "Password sign-in is off on this server."; the server refuses a password sent anyway (403), as it does Change password (gone from Settings; its page goes back there), adding an account and giving a one-time password (a one-time password could not be used; Administration says so in place of "Add an account"). An account still flagged `must_change_password` is not sent to "Choose a new password" while it is off, and that page refuses a password too (403; it opens Home). **Never the last way in:** it can only be turned off while the administrator's own account has a linked identity for a method the server has (an OpenID Connect identity from the configured issuer, or a proxy name), otherwise the switch is dimmed with "Link single sign-on to your account in Settings to turn this off" and the server refuses ("Link single sign-on to your own account in Settings first, so you can still sign in."). It counts as on, whatever is stored, whenever no administrator could sign in with single sign-on as the server starts now (single sign-on removed from the environment, or another method); the stored value stays, so it is off again once that changes back. While it is off, no account can unlink its last way in ("Password sign-in is off, so this is your only way to sign in. Nothing was changed."). The emergency way in is `scripts/reset-password.mjs`: it also turns password sign-in back on.
- **"Single sign-on makes accounts"**, off by default ("Only accounts linked in Settings sign in"). On ("Someone new who signs in gets a journal of their own"): an OpenID Connect identity, or a proxy name, that no account linked gets a new account, linked to it, then the step-by-step start. Its name is the ID token's `preferred_username`, else `name`, else the proxy's name, folded to NFKC and stripped of control and invisible format characters (a zero-width space, a right-to-left override), so whoever sets `preferred_username` cannot pass for an existing account in Administration, then made unique by adding " 2", " 3" … ("Account" when there is none; letters of another script that only look alike are a different name, a second row in the list); it is not the administrator; it starts like an added account in the administrator's time zone. Its `password_hash` is the hash of 32 random bytes nobody is told, so no password signs it in and nothing else needs a special case; `must_change_password` is 0; the administrator can give it a one-time password should it want one. Should two requests make it at once, the second finds the first's. Someone who already has an account links it first; signing in unlinked would make a second one. With it off and password sign-in off, the unlinked identity reads "This {name} account has no journal here. Ask the administrator."

**Download backup** (`POST /settings/backup`) is the whole database as one file, `coffee-nerd-backup-<date>.db`, without sign-ins (the `session` table is emptied and the copy compacted). It holds every account's journal and password hash, so only the administrator gets it: it sits in Administration, not in Settings › Your data, and the server answers anyone else with 403 ("Only the administrator can download the backup of this server."; the pages say "… can open this page."). In Administration rather than in Settings for the administrator, because it is the server's copy, not the account's, and the restores and nightly backups that follow belong beside it. Every account keeps its own data with **Export everything** (§4.8), which leaves the account row and so `is_admin` out. Restoring a backup keeps who the administrator is.

**Restore a backup** puts a whole server back from the file "Download backup" saved: in Administration › Backup (administrator only, 403 otherwise), or as the third choice on "Create your account" (only while the server has no account). Administration's row "Restore a backup · Replace everything on this server with a backup file" opens the file picker; the chosen file opens a confirmation, "Restore this backup?", "Everything on this server is replaced by {file}: every account, journal and setting. The data on the server now is kept beside it as a file. Every device is signed out, this one too; sign in again with an account from the backup.", with "Restore backup" as the muted-red choice (it replaces the data) and "Keep it". On first run there is nothing to replace, so no confirmation: the choice "Restore backup" (the three choices each fit on one line at 412 px) asks for no name or password ("Bring back a whole server from its backup. Its accounts and passwords sign in afterwards."), only the backup file, and the primary "Restore backup". Both then open Sign in with "The backup is restored. Sign in with an account from it." (the backup's accounts and passwords apply; it keeps who the administrator is).
- **Checked first, on a temporary copy** in the database's folder (`db/restore.ts`), never on the live database: it must start with SQLite's header, pass `PRAGMA integrity_check`, have Coffee Nerd's tables and its migration table; its migrations must be this app's first ones in order (one newer: "This backup comes from a newer version of Coffee Nerd. Update this server first, then restore it."; a gap is refused, as the migrator never fills one), and, before anything in the file runs, its schema must be exactly what those migrations make, compared with them replayed on an empty database in memory: the same tables, columns (type, default, generated), CHECK constraints, foreign keys and indexes (unique, partial, expressions), no trigger and no view but `shot_facts` (the migrator's own table and SQLite's are left out). A file changed by something else (a default that makes accounts administrators, a missing unique index) is not taken. The file is at most `BODY_SIZE_LIMIT`, so the checks' work is bounded; views are not read and `trusted_schema` is off while checking; then it is brought up to date there as the app opens any database (a backup from before 2.1 gets its administrator from migration 0009) and must have an administrator. Otherwise nothing changes and the page says why: "This file is not a Coffee Nerd backup. Choose the file "Download backup" saved.", "This backup is damaged and cannot be restored. Nothing was changed.", "This backup has no administrator, …". On first run, "This server already has an account." (403) once one exists, checked again at the moment of the swap (in Administration likewise: an account no longer administrator by then gets 403), so two first visits racing restore once (or one restores and the other's account is refused).
- **The swap:** the current database is written whole beside it as `coffee-nerd-before-restore-<UTC date and time>.db` (`VACUUM INTO`, which reads it in one transaction, the write-ahead log included), the app's connection is closed (which folds its log in and removes it, and the `-shm` file), any `-wal`/`-shm` left beside the old file removed (they must never be read as the backup's), the checked copy renamed over the database file (same folder, so one atomic rename on the volume: the path always names a whole database; the folder is then synced), the connection opened again and every `session` and `api_token` row deleted, so every device is signed out and every API token stops working. From checking to reopening everything runs synchronously, so no other request runs in between; a request that began before and still holds the old connection fails instead of writing into the kept file. Kept copies stay in `/data` until the operator deletes them (they hold the journals and password hashes too). The app reads the restored data at once, without a restart. A failure before the rename leaves the current database in place and no temporary copy; if the database cannot be opened afterwards, the next request tries again rather than using the closed connection.
- **Size:** a request larger than `BODY_SIZE_LIMIT` (16 MB in the Docker image, 512 KB for `node build` alone) is refused by the server before the app sees it, so the page compares the file first: "This backup is larger than this server takes (16 MB). Restore it with the steps in the README." A backup of about 20,000 shots fits in 16 MB; the terminal steps (`docs/backup-and-restore.md`, linked from the README) remain for larger ones and for a server that does not start.
- On the phone, the redirect to signing in after the next change or page counts as signed out (§6): its kept pages go. Shots waiting on a phone are sent only to their own account, so they reach a restored account with the same id after it signs in and no other.

**Automatic backups** (`lib/server/backups/`): every night at 03:00 on the administrator's clock (the oldest administrator's time zone, Settings › Time zone; a stored zone this runtime does not know, say from a restored backup, counts as UTC, so it never stops the scheduler or Administration; on a night the clocks skip 03:00, the hour after), and once 30 seconds after the server starts when the newest is more than 24 hours old (or there is none), the server writes the database into `backups/` beside it (`/data/backups` in the Docker image), as "Download backup" makes it (`backupDatabase`: a consistent snapshot without sign-ins). Nothing is written before the first account exists (a server started empty makes its first backup the first night).
- **Files:** `coffee-nerd-automatic-backup-<YYYY-MM-DD>.db`, the day in the administrator's time zone; a second run on the same day replaces that day's file. Each is written to `.coffee-nerd-automatic-backup-<uuid>.tmp` (mode 600), synced, then renamed (atomic in one folder; the folder is synced), so a crash never leaves a half file under a backup's name. The newest 7 by day are kept; older ones, and temporary files a crash left, are deleted. A file named for a day after today (a clock once set wrong) is not counted among the 7, never deleted, ignored by the start-up check, and listed with "dated after today, not counted". Only files with exactly these names are listed, served or deleted: anything else in the folder (an operator's own copies, `coffee-nerd-backup-*.db`) is left alone, and a link is never listed or followed (nor a FIFO or device: opened non-blocking, then checked to be a plain file).
- **Never twice at once:** a run while one is going does nothing, and the folder's lock file `.coffee-nerd-automatic-backup.lock` (created exclusively) keeps a second server process on the same volume from writing at the same time. The lock holds the pid, host name, a token and the start time; it is taken over when older than an hour, or when written on this host by a process that no longer runs (or by this pid: a restarted container), and a run removes it only while it is still its own. A run skipped for another process's lock says so in Administration ("The automatic backup on … was skipped: another server process using this data folder was writing one."). Scheduling never throws (if it fails, it tries again in an hour; starting never stops the server). The scheduler runs in the server process only, started by `hooks.server.ts` (never during the build or in Vitest), on an injectable clock.
- **Requests:** only taking the snapshot is synchronous (as for "Download backup", tens of milliseconds for a large journal, at night); the file is written asynchronously.
- **Failures** (a full disk, a folder the server may not write) never stop the server: the run is logged, and Administration › Backup says "The automatic backup on {day} at {time} failed. The disk is full." (or "The server may not write to the backups folder.", or "It could not be written; the server's log says why.") until a run succeeds; the next night tries again. The message is kept in the server process's memory, so a restart clears it.
- **Administration › Backup › Automatic backups:** a row "Automatic backups · {n} kept · next {Monday 7 December at 03:00}" opens a dialog (the ConfirmDialog of the other confirmations; built without a design, the plainest option beside the accounts list): "Every night at 03:00 the server keeps a backup in the backups folder beside its data; the last 7 are kept. Next: …", then the kept backups, newest first, each "{Sunday 6 December}" with "{03:00} · {1.2 MB}". A backup opens "Backup of {day}" with **Download**, **Restore this backup** and **Back**. Download is `POST /settings/backup/automatic` with the file's name (a download for the service worker: offline it changes nothing and the page says so, §6): administrator only (403 otherwise, worded as for "Download backup"), 404 for any name that is not exactly an automatic backup's (so no path), the file streamed as it is from disk (`no-store`). Restore asks "Restore this backup?" as for an uploaded file and runs the same checked restore (`?/restoreAutomatic`, 403 for another account, 404 for a file that is gone); there is no size limit, as nothing is uploaded. The backups stay in place after a restore.
- They live on the same volume as the data: a lost or broken disk takes them too. `docs/backup-and-restore.md` says to copy them elsewhere.

**Sign-in limits** (`auth/throttle.ts`), in the server's memory, so a restart forgets them. Two limits, each counting wrong passwords within the last 15 minutes and, once full, letting one more try through a minute after the last: **per account name**, 5, for the name as typed (its `name_key`, so "bea" and " BEA " are one), whether or not an account has it, so the answers and their timing never tell which names exist; **per address**, 20, whatever the names, so trying a few passwords at each of many names is no faster. An attempt waits while either is full; it counts before its password is checked, so guesses sent at once are limited like guesses sent one after another. The wrong current password on Change password counts against the signed-in account's name and the address. A right password takes back only its own attempt and clears nothing else, not even its own account's failures: they may be someone else's guesses, and clearing them on every sign-in of the account (or of another account, as before 2.1.0) would hand a guesser a fresh 5. So someone who mistyped 4 times and then signed in waits a minute after a fifth typo within the 15 minutes. The address is the connection's, as `getClientAddress` gives it; an IPv4 address arriving as IPv6 counts as itself, and an IPv6 address by its first 64 bits (one household's or phone's; the rest it may change at will). Behind a reverse proxy every request comes from the proxy, so the address limit is one for everyone behind it unless the server is told where the browser's address is (adapter-node's `ADDRESS_HEADER=X-Forwarded-For` and `XFF_DEPTH`, `docs/reverse-proxy.md`); a request lacking that header counts as the address "unknown". The per-name limit holds either way. Memory stays bounded: a name or address is dropped once its last failure is 15 minutes old, and at most 10,000 of each are kept, the longest quiet going first; the names of existing accounts (looked up for every name typed, so a missing one takes no less time) are never pushed out by that cap, only by time, since wrong passwords for 10,000 made-up names from many addresses would otherwise wipe an account's failures and buy fresh guesses. Because a right password clears nothing, anyone can keep one name waiting by sending a wrong password for it every minute; single sign-on is not limited, and the account's owner can also wait it out. `ADDRESS_HEADER` and a sign-in proxy exclude each other: the server refuses to start with both (above), so with a sign-in proxy the address limit is the proxy's.

**Several at once.** The app has one connection to the SQLite file; requests take turns on it, each transaction running to its end. The file is in WAL mode, so readers go on while a write runs, and every connection (the app's, `npm run db:migrate`, the seed and `scripts/reset-password.mjs`, all set up by `db/sqlite.js`) has `busy_timeout` = 5000 ms: a second writer, such as the reset script while the app runs, waits up to 5 seconds for the lock instead of failing at once with `SQLITE_BUSY` (`db/busy-timeout.test.ts` shows a write failing without it). Two accounts saving shots at the same moment all land, each in its own journal (`tests/e2e/tab-several-at-once.test.ts`).

### `server_settings`
Settings for the whole server (Administration › Sign-in, above): one row, `id` 1 (a check allows no other), made by migration 0012, with a typed column per setting, `password_sign_in` (0/1, default 1), `sso_makes_accounts` (0/1, default 0), and `updated_at`. One row rather than key/value pairs, so each setting has its type, default and not-null in the database and reads as a column; later settings are new columns. It is in the backup; Export everything leaves it out.

### `session`
`id` (a hash of the token in the sign-in cookie; the token itself is never stored), `user_id`, `expires_at`. Renewed on each visit; deleted on sign-out and by the password reset.

### `api_token`
`token_hash` (the SHA-256 of the token; the token itself is never stored), `user_id` (unique: at most one per account), `created_at`, `last_used_at` (null until used). Deleted with its account, by Revoke and by the password reset script; left out of backups and deleted on restore, like sessions (§8).

### `user_settings` — espresso's My setup
| Column | Notes |
|---|---|
| `user_id` | primary key |
| `default_machine_id`, `default_grinder_id`, `default_basket_id` | → `gear` |
| `default_routine_id` | → `routine` |
| `default_grind`, `default_dose`, `default_yield` | starting values for a bean's first shot |
| `default_features` | JSON, same shape as a recipe's feature values (temperature, pressure profile) |
| `time_zone` | IANA name, e.g. `Europe/Copenhagen` |
| `dose_step`, `yield_step`, `time_step` | −/+ steps for the shot form and Edit My setup; default 100, 100 and 1000 (0.1 g, 0.1 g, 1 s); chosen in Settings from 100, 500 and 1000 |

### `app_state`
| Column | Notes |
|---|---|
| `user_id` | primary key |
| `current_bean_id` | Home's bean scope |
| `brew_next_recipe_id` | Brew next. One column, so there can only ever be one mark |
| `home_graph` | last chosen graph on Home: `dial-in`, `time-yield`, `roast-age` or `consistency` (§4.7); Dial-in when unset |
| `basket_step_skipped` | The step-by-step start's basket step was skipped, so it is not asked again |
| `next_routine_id` | Set by "Use it for new shots"; the next shot starts with this routine. Cleared by the next saved shot, and by saving My setup with another routine. No foreign key; ignored when archived or gone |

Kept apart from settings because it changes with almost every visit.

### `method_setup` — My setup of another brew method
Where a bean's first pour over or cold brew starts (§4.9). Primary key `user_id` + `method` (`cold_brew` or `pour_over`; espresso's is `user_settings`).

| Column | Notes |
|---|---|
| `brewer_id`, `grinder_id` | → `gear`: the method's brewer or dripper, and a grinder |
| `holder_id` | → `gear`: a pour over's filter, or empty; always empty for cold brew |
| `routine_id` | → `routine`, one for this method, or empty |
| `grind`, `dose` | |
| `features` | JSON, the method's own features (§4.9) with their values: the water, a cold brew's steep time |

### `bean`
| Column | Notes |
|---|---|
| `id`, `owner_id`, `shared` | |
| `rebuy_of_id` | → `bean`. Set by "Same as before" |
| `name` | required |
| `roaster`, `region`, `variety` | optional text |
| `country_code` | ISO 3166-1 two-letter code from the country picker |
| `process` | `washed` · `natural` · `honey` · `anaerobic` · `other` |
| `altitude_min_m`, `altitude_max_m` | optional; one value fills both |
| `roast_level` | `light` · `medium_light` · `medium` · `dark` |
| `roast_date` | required, a calendar date |
| `bag_weight` | optional |
| `status` | `open` · `finished` |
| `finished_at`, `finished_automatically` | the second one drives the undo message |

**Never stored, always calculated:** roast age, grams left (bag weight minus the doses of its shots), best score, number of recipes and shots.

**Bags of one bean:** bags with the same name and roaster (ignoring case and surrounding spaces) are one bean where bags are listed together: "Same as before" offers it once, as its latest bag, and the Journal's bean filter shows it once, named by the bag brewed last, with the shots of every bag. In that filter, recipes of different bags with the same machine and fingerprint and doses within 0.2 g are one recipe. Everywhere else, including recipe matching (§4.1), each bag stays its own.

### `gear`
One table for all Gear, because Gear is one concept. A future kind (scales) needs a new spec shape, not a new table.

| Column | Notes |
|---|---|
| `id`, `owner_id`, `shared`, `archived_at` | |
| `kind` | `machine` · `grinder` · `basket` · `brewer` (cold brew) · `dripper` · `filter` (pour over) |
| `name` | |
| `spec` | JSON; its shape depends on `kind` (below) |

**Spec shapes** (sizes in millimetres are decimals, stored in thousandths like every decimal):

- **Machine:** `type` (`automatic` · `semi_auto` · `lever` · `manual`), `groupSizeMm`, `features` (a list of feature definitions).
- **Grinder:** `type` (`electric` · `hand`), `burrs` (`flat` · `conical`), `burrSizeMm`, `dial` (`mode`: `stepped` or `stepless`, `step`, `finest`, `coarsest`).
- **Brewer** (cold brew): `type` (`jar` · `toddy` · `other`). Its recipes' values are the same for every brewer (§4.9).
- **Dripper** (pour over): `type` (`cone` · `flat` · `other`). **Filter** (pour over): `material` (`paper` · `cloth` · `metal`); a pour over keeps its filter where espresso keeps its basket (`recipe.basket_id`).
- **Basket:** `brand`, optional `sizeG` (the row's `name` is kept as "VST · 18 g" for lists and old shots), `type` (`precision` · `standard` · `pressurized`), `shotSize` (`single` · `double` · `triple`), `diameterMm`, optional `doseRange` (`from`, `to`).

**Feature definition** (built-in and custom):

| Field | Notes |
|---|---|
| `key` | stable ID that never changes: `temperature`, `flat_pressure`, `preinfusion`, `low_bar_start`, `low_bar_end`, or `custom-<uuid>` |
| `label` | what the UI shows; can be renamed freely |
| `builtIn` | true for the five above. New machines offer only `temperature`, `flat_pressure` and `preinfusion`; `low_bar_start` and `low_bar_end` stay on a machine that has them switched on |
| `enabled` | the switch in "What it can do" |
| `switchable` | whether it has an on/off switch per shot: true for phases and custom features, false for temperature and flat pressure |
| `value` | a value definition (below) |

**Value definition** (shared by machine features and brew prep steps, so both behave alike):

| `kind` | Extra fields |
|---|---|
| `number` | `unit`, `step`, optional `min` / `max` |
| `seconds` | `step`, optional `min` / `max` |
| `toggle` | none (on/off only) |
| `choice` | `options`: list of `{ id, label }` |
| `phase` | `step` for seconds, optional `pressure` (`step`, `min`, `max`) — the pressure profile phases; built-in only for now |

### `prep_step`
`id`, `owner_id`, `shared`, `archived_at`, `name`, `setting` (JSON: a value definition, or `{ kind: "none" }`, plus `startsAt`).

### `routine`
`id`, `owner_id`, `shared`, `archived_at`, `name`, `steps` (JSON: an ordered list of `{ stepId, value }`), `methods` (JSON: the brew methods it is offered for, at least one, in the order espresso, cold brew, pour over; routines from before brew prep are `["espresso"]`).
A routine is a straight line, so an ordered list matches it exactly. Editing a routine only affects future recipes.

### `recipe`
| Column | Notes |
|---|---|
| `id`, `owner_id` | |
| `method` | `espresso`, `cold_brew` or `pour_over`; the brewer's gear kind decides it, never the browser |
| `bean_id`, `machine_id` | the matching scope; `machine_id` is the brewer, whatever the method |
| `grinder_id`, `basket_id`, `routine_id` | basket and routine can be empty (e.g. a bean-to-cup machine); `basket_id` holds a pour over's filter |
| `grind`, `dose` | the dose of the recipe's first shot; shots within 0.2 g of it belong to it |
| `setup` | JSON snapshot (below) |
| `fingerprint` | a hash of everything that makes the recipe what it is, except the dose |

**Unique:** `owner_id` + `bean_id` + `machine_id` + `fingerprint` + `dose`. The database guarantees one recipe per identical setup and dose; matching keeps doses of one setup more than 0.2 g apart (§4.1).

**Setup snapshot:**
```json
{
  "features": {
    "temperature":   { "label": "Temperature", "unit": "°C", "on": true, "value": 93000 },
    "preinfusion":   { "label": "Preinfusion", "on": true, "value": 4000, "pressure": 2000 },
    "low_bar_end":   { "label": "Low bar end", "on": false },
    "custom-7f3a…":  { "label": "Paddle position", "on": true, "choice": "mid" }
  },
  "routine": {
    "name": "Daily routine",
    "steps": [
      { "stepId": "…", "name": "WDT", "unit": "s", "value": 20000 },
      { "stepId": "…", "name": "Tamp", "unit": "kg", "value": 15000 }
    ]
  }
}
```

**Fingerprint** = SHA-256 of a canonical (sorted, fixed-format) list of: the brew method (only when it is not espresso, so espresso recipes kept the fingerprints they had before methods existed), grinder, basket, routine, grind, every feature's `key` with its `on`/`value`/`pressure`/`choice`, and every routine step's `stepId` and `value` in order. **Labels, units and names are left out**, so renaming a feature or step never creates a new recipe. A switched-off feature counts only as "off", whatever value it had. The dose is left out: it is matched within 0.2 g instead (§4.1).

### `shot`
| Column | Notes |
|---|---|
| `id` | UUID version 7, may be made on the phone (offline queue) |
| `owner_id`, `recipe_id` | |
| `brewed_at` | |
| `dose` | the exact dose brewed, for the ratio and grams left; within 0.2 g of its recipe's dose |
| `yield`, `time` | the result |
| `score` | 0–10 whole numbers, 0 undrinkable and 10 divine, each with its word on the score row (Undrinkable, Awful, Bad, Poor, Below par, Mediocre, Drinkable, Good, Very good, Excellent, Divine); empty = "not rated", never 0 |
| `balance` | −10 (sour) … 0 (balanced) … +10 (bitter); whole numbers; empty = not set |
| `body`, `sweetness`, `aftertaste` | 0–10; whole numbers; empty = not set |
| `notes` | free text, never used by Insights; entered on the shot form itself, under Setup and Tasting |

**Never stored, always calculated:** ratio (yield ÷ the shot's dose), roast age at the time (brew date minus roast date).

### `tag` and `shot_tag`
`tag`: `id`, `owner_id`, `shared`, `archived_at`, `name`, `family` (`fruity` · `sweet` · `floral` · `nutty_roasty` · `other`, a fixed list in code), `built_in`. Names are unique per account, ignoring case. A removed note that shots used is archived; one no shot used is deleted. Typing an archived note's name brings it back.
`tag_pair_kept`: `owner_id`, `tag_id`, `other_tag_id` (the lower id first): two notes the duplicate finder no longer suggests merging, after "Keep both".
`tag_merged`: `tag_id` (primary key), `owner_id`, `into_tag_id`: a note merged into another, which is deleted. A shot saved later with the old id (an open form, a shot waiting offline) gets the note it went into, following merges in turn; a note deleted since is left off the shot. No foreign keys to `tag`.
`shot_tag`: `shot_id` + `tag_id`.
These are real tables rather than JSON on purpose: usage counts are one query, and merging two tags is one update.

---

## 4. How the key behaviors work

### 4.1 Recipe matching
1. While you edit the shot form, a shared function `recipeFingerprint(form)` runs in the browser.
2. It looks the fingerprint up among this bean's recipes on this machine (cached on the phone, so it also works offline).
   **Dose:** a recipe matches when the fingerprint is equal and its dose is within 0.2 g (200 thousandths) of the form's; the closest dose wins, and on a tie the recipe brewed most recently (then the one made first). A new recipe takes the shot's dose. The shot stores its own exact dose. Databases from before dose matching are matched again once when the server starts (`PRAGMA user_version` 1): in order of creation, a recipe within 0.2 g of an earlier one with the same new fingerprint gives it its shots and Brew next mark and is deleted.
3. **Found** → "Recipe reused N×" (N = the recipe's shot count). The faint previous-score marker is the score of that recipe's latest rated shot.
4. **Not found** → "New recipe · grind changed": the form is compared field by field with the recipe of **this bean's last shot** to name what changed (method, grind, dose, machine, grinder, basket, routine, or a feature by its label); with several changes, the first two are named and the rest counted, in the order method, grind, dose, machine, grinder, basket, routine, features; with nothing to name, just "New recipe".
5. **On save** the server recomputes the fingerprint itself (it never trusts the browser's), then finds or creates the recipe and saves the shot, in one transaction. Flavor notes added on the Tasting tab are created in that transaction too, in the family Other, or matched to an existing note ignoring case.
6. **Editing a shot** runs step 5 again. The shot may move to another recipe. A recipe left with no shots is removed, unless it is marked Brew next. **Deleting a shot** does the same for its recipe, in the same transaction.

### 4.2 Prefill — one pure, tested function
In this order:
1. **Brew next is set** → that recipe's bean, values and setup; yield and time from its latest shot. The form shows "Recipe chosen from Library".
2. **Otherwise, the current bean has shots** → the latest shot's recipe, yield and time.
3. **Otherwise, the bean is a re-buy** ("Same as before") → follow the chain of earlier bags back to the nearest one with shots; its best recipe, with yield and time from that recipe's latest shot (without rated shots: its latest shot), as a new recipe for this bag. Its scores are not carried over.
4. **Otherwise** → My setup defaults, with the current bean. Time starts empty. A yield or time with nothing to copy starts empty; −/+ count from 0. A first tap on an empty value with a range lands inside it: a 15–30 s feature starts at 15.

Taste always starts empty. Features switched on since the copied shot start from My setup if it has a value, otherwise switched off (a feature without an off switch starts on with an empty value). Features since switched off on the machine are left out. Archived gear or an archived routine is replaced by My setup's. A routine chosen with "Use it for new shots" (`app_state.next_routine_id`) replaces the copied routine in steps 2 and 3, and My setup's in step 4, not for Brew next. The routine starts as it is now: current steps, copied values where a step is still there, the routine's values for new steps.

### 4.3 Best recipe
Among a bean's recipes, the one with the highest **standing**: the average score of its rated shots less σ ÷ √n, n its rated shots, so a recipe needs both a good average and enough shots to be sure of it. σ is the recipe's own spread (sample, n − 1) from 3 rated shots; with 1 or 2, the spread of every rated shot being compared (0 when there is only one rated shot). One lucky shot therefore does not beat many good ones, and a recipe that swings stands below a steady one with the same average; a recipe rated once still is the best recipe when it is the only one rated. Unrated shots do not count. Ties (standings within 10⁻⁹): more rated shots, then most recent. The standing itself is never shown. The bean's best score is the best recipe's average with one decimal ("7.7"), or a whole number when the recipe has one rated shot ("8"). The bean detail page lists recipes in the same order ("Best first"); each row shows its average with one decimal over its spread ("8.4", "± 0.3"), or with one rated shot the score over "1 rated". A recipe with 1 or 2 rated shots whose average is above the best recipe's reads "Looks promising, brew it again to be sure": its Brew next button is the way to find out. The Journal's recipe filter marks the bean's best recipe for each brew method "Best", over the shots of every bag (the same recipe brewed from several bags as one). Calculated, never stored.

### 4.4 Brew next
`app_state.brew_next_recipe_id`. Saving a shot clears it (and `next_routine_id`) in the same transaction, and makes the shot's bean `current_bean_id`. Tapping the button again or "Use last shot recipe" also clears it. Whenever the mark is cleared or moves, a recipe that only the mark kept (no shots) is removed (§4.1, step 6). On a finished bean, marking a recipe reopens the bean.

### 4.5 Custom features and step settings
Definitions live on the gear (`spec.features`) and on the step (`setting`); values live in the recipe's setup snapshot under the feature `key` or the `stepId`. One set of schemas checks all of them, in the browser and on the server.

### 4.6 Grams left and finishing a bean
After a shot is saved: if the bean has a bag weight and the doses add up to it, the bean is marked finished with `finished_automatically`, and the response tells the app to show the undo. Home's bean sheet shows each open bag's grams left on its bean tile; once the bag holds three of the last shot's doses or fewer it counts shots instead ("about 2 shots left", "less than a shot left"), so a new bag can be bought in time.

### 4.7 Home's graphs
A chip row picks one of four graphs for the bean on Home; the choice is kept in `app_state.home_graph`. Each reads the shot facts (§5) and is calculated, never stored. Dial-in reads only the bag on Home, since its recipes start again with each bag; the other three read every bag of the bean (the same name and roaster, as the Journal does), with the same recipe brewed from several bags as one (§4.1's dose rule).
- **Dial-in:** the score of the last 12 rated shots, oldest first, a recipe change marked where the recipe differs from the shot before. Needs 2 rated shots.
- **Time vs. yield:** the last 30 shots with a time and a yield, time across and yield up; shots scored 8 or more are amber. Needs 2 such shots.
- **Roast age:** average score ± 1 σ per whole week since roast (0–6, 7–13, 14–20, 21–27, 28+ days). A range needs 2 rated shots, the graph 2 ranges. The best range is amber when it leads the next by more than half a point.
- **Consistency:** shot time ± 1 σ of each recipe with 3 or more timed shots, the 4 with the most shots (the one brewed last first on a tie), named "1.6 · 18.0 g" (grind and dose; "(2)" after a second recipe that reads the same). The best recipe (§4.3) is amber.

### 4.8 Export and import
Settings › **Export everything** writes all the account holds as JSON: every row of §3 except the account itself, sign-ins and the tag merge records, archived rows included, with the ids kept so the links hold. Quantities are decimals in their units (thousandths divided by 1000, also inside JSON values), times are UTC in ISO 8601. Importing reads such a file back, for moving to a new server: **Move my journal** when creating the account, or Settings › **Import everything**:
- Into an **empty journal** (no gear, beans, brew prep steps, routines or shots) the file is taken whole, and the new account's built-in flavor notes give way to the file's.
- Into a journal with content it **adds what isn't here yet**: rows whose id is already here are skipped (an id that belongs to another account stops the import), a tag with the same name (case ignored) and a recipe with the same bean, machine, fingerprint and dose are the one already here, and the file's shots link to them. My setup, the −/+ steps, the time zone and Brew next stay as they are. Importing the same file twice adds nothing.
- The file's rows keep their ids and times. Decimals go back to thousandths, every JSON value is checked with the schema the app saves it with, and each recipe's fingerprint is worked out again (§4.1), never read from the file. A recipe whose method is not the one its brewer brews, or a basket slot that is not a basket for espresso or a filter for pour over (cold brew has none), is refused. The My setup of each other method (`methodSetups`) is checked the same way: its brewer brews its method, its filter is a filter, at most one per method. Files from before brew prep and My setup per method read as routines for espresso and no other My setup.
- Every link must point to a row of the right kind in the same file (a recipe's grinder is a grinder), recipe identities and flavor note names must be unique, and taste values in range. Otherwise nothing is imported and the file is called "not an export, or changed after the export".
- Into an empty journal, My setup, the −/+ steps, the time zone and Brew next come from the file; the account's name and password stay. One transaction: an import that fails changes nothing, and on first run makes no account.
- The request size: the Docker image accepts files up to 16 MB (`BODY_SIZE_LIMIT`, about 20,000 shots); `node build` alone accepts 512 KB (about 600 shots) unless `BODY_SIZE_LIMIT` is set.

### 4.9 Brew methods
Espresso, cold brew once you have a brewer (Gear › Cold brew › **Add brewer**: a name and Jar · Toddy · Other), and pour over once you have a dripper (Gear › Pour over › Add gear › **Dripper**: Cone · Flat bottom · Other; **Filter**: Paper · Cloth · Metal). A recipe's method is its brewer's: the brewer or dripper sits where a machine does (`recipe.machine_id`) and the server takes the method from its gear kind (§1.9). A pour over's filter sits where espresso's basket does; cold brew has neither. Every method can have brew prep (below).
- **Gear** is a page per method. Library › Gear lists **Espresso**, **Pour over**, **Cold brew** and **Grinders**, each with its gear counted ("1 dripper · 1 filter", or "No dripper yet") and, for a method with its brewer, "My setup ready" or "My setup not set up yet"; the Archived row ends the list. A method's page (`/library/gear/pour-over`) has its cream My setup card (Dripper, Grinder, Filter, Brew prep; then "Dose 16.0 g · Water 260 g · Grind 2.2" and its setup) with **Edit**, then its gear by kind (Machines and Baskets; Drippers and Filters; Brewers), the Default chip on what its My setup uses. **Add gear** asks for one of the method's kinds; a page with one kind says "Add brewer" or "Add grinder" and opens it. **Grinders** lists the grinders every method shares, the Default chip on any a My setup uses. A gear page goes back to its method's page. `/library/gear/setup` and `/library/puck-prep` lead to espresso's My setup and Brew prep.
- **My setup per method.** Each method has its own, edited on the same form as espresso's (screen 13, `/library/gear/pour-over/setup`): its brewer or dripper where the machine is, a filter for pour over, the routines for the method, Dose, its card values (Water; a cold brew's Steep) and Grind, the ratio as water ÷ dose, and its other features as rows. Never saved, it starts as a first brew of the method does (below) with espresso's grinder and grind. Saved for cold brew or pour over in `method_setup`; the card values must have a value, and a routine must be for the method.
- **Brew prep.** Library › Brew prep (once Puck prep) holds the routines and their steps for every method. A routine is **Used for** one or more methods (chips Espresso · Cold brew · Pour over in the routine builder; a new routine is espresso's; the last method can't be taken off, nor a method whose My setup uses the routine); for espresso alone its flow runs from "Dose in basket" to "Lock in and brew", otherwise from "Grind and dose" to "Brew". Its card names its methods ("Pour over · No shots yet"). The shot form and My setup offer only the routines for their method; a pour over's or cold brew's Setup sheet shows **Brew prep** once there is a routine for it (or the shot has one). The routine goes into the recipe and its fingerprint as espresso's does (§3); a recipe without one keeps its fingerprint. "Use it for new shots" makes it the My setup routine of each method it is for that has a My setup (espresso's once it has a machine), and the next shot of every method it is for starts with it. The question says which: "Daily routine becomes the My setup routine for Espresso, and your next shot starts with it." Methods without a My setup are named after it ("Pour over has no My setup yet, so there it is only for the next shot."); with none at all it reads "Your next shot starts with Rinse. Pour over has no My setup yet, so this is only for the next shot."
- **Values.** A method other than espresso has a fixed list of features, kept in the setup snapshot like a machine's (so they go into the fingerprint, §3), the same for every brewer of it and not editable in Gear. Cold brew: `water` (grams, −/+ 10 g), `steep_time` (hours, −/+ 1 h, 1–96), `steep_place` (a list without an off switch: In the fridge · At room temperature) and `diluted` (on/off). Grind and dose as for espresso; a cold brew has no yield or time. Pour over: `water` (grams, −/+ 5 g), `temperature` ("Water temperature", °C, 70–100), `bloom_water` ("Bloom", grams, switchable), `bloom_time` (seconds, switchable) and `pours` (a list without an off switch, 1 pour … 6 pours); its total time is the shot's `time`, and it has no yield.
- **The shot form** shows a **Brew method** choice above the bean card (Espresso · Cold brew · Pour over, each once you have its brewer or dripper, not archived); choosing one opens that method's form for the bean (`/shot/new?method=`), and its draft is kept apart. Editing a shot keeps its method and offers no choice. The title is "New cold brew" or "New pour over". A cold brew's four cards are Grind, Dose, **Water** and **Steep**; a pour over's Grind, Dose, **Water** and **Time** (total time); Ratio is water ÷ dose. A cold brew's Setup sheet holds Steeps and Diluted, without basket, and the bean card's line reads "In the fridge · Diluted"; a pour over's holds Water temperature, Bloom, Bloom time, Pours and **Filter** ("No filter" or one of yours). The gear sheet picks the brewer or dripper and the grinder. The recipe tag names a changed brewer, dripper or filter by that word.
- **Which method "+" opens:** the one asked for, else that of a recipe marked Brew next, else that of your latest shot, else espresso. Brew next applies only to the form of its own method.
- **Prefill** (§4.2) follows the same steps within the method: the bean's last shot, Brew next and the re-buy chain count only shots and recipes of that method, and the recipe tag only compares with them. In place of espresso's My setup, a bean's first cold brew starts from the method's own My setup while its brewer and grinder are not archived (an archived filter or routine is left out), else from your latest cold brew of any bean (its brewer, grinder, filter and routine while not archived, its grind, dose and setup), else from the method's start with your first brewer or dripper and filter by name and My setup's grinder and grind: for cold brew 100 g of coffee in 800 g of water, 18 hours in the fridge, not diluted; for pour over 15 g in 250 g at 94 °C, a 45 g bloom for 40 s, 3 pours.
- **Waiting shots** (§6) carry their method on the phone: a new form starts only from a waiting shot of its own method.
- **Home** follows the method of the bean's last shot, as "+" does: the Last shot card shows a brew's water as **Water** (and a cold brew's steep time as **Steep** where espresso's time is), with Ratio as water ÷ dose; the best recipe, rated-shot count and graphs read only that method's shots (the best recipe's title shows the water where espresso's yield is, and a cold brew's steep time); grams left and This week count every shot.
- **The Journal** shows a row of another method with **water g** where espresso's **out g** is and a cold brew's **steep** (hours) where the time is, under a group heading that names the method; a brew's water and time show whole grams and seconds unless they have decimals (on Home and the shot detail too). Its filters stay bean, recipe and unrated. The **shot detail** shows Grind, Dose, then **Water** and **Time** for a pour over, **Water** and **Steep** for a cold brew; its ratio is water ÷ dose; a cold brew is compared with its recipe on the score alone (its steep time is the recipe's).
- **Insights** (§5) show one method at a time: the one asked for (`/insights?method=`) when it has shots, else that of your latest shot. With shots of more than one method a **Brew method** choice (as on the shot form, only the methods with shots) sits under the header; the header counts and every card read only that method's shots.

### 4.10 Motion and feel
Small, quick and never in the way; with reduced motion asked for by the phone (`prefers-reduced-motion`) all of it is left out except the buzz (`src/lib/motion.ts`).
- **Screens cross-fade** (180 ms) where the browser has View Transitions; the tab bar stays in place.
- **A −/+ on a value card** rolls the new number in from the side it moved to (160 ms) and buzzes briefly (8 ms) where the phone can vibrate (Android; not Safari). Typed and prefilled values just appear. **Save** buzzes once (20 ms).
- **Graph lines** (Home's dial-in, Insights' weekly line) draw themselves from the oldest point when they appear (500 ms).
- **A row of chips that scrolls sideways** (Home's graphs) fades out at a side with more chips, instead of cutting a chip off.
- **Lines of text** break where they read well: headings balanced, other text without a lone last word. A line of a bean's numbers (Library › Beans) that wraps starts without a separating dot.

---

### 4.11 Screens
How the screens lay out what they show (`design-system/components.md` names the components). A screen has at most one HeroCard, only where one thing is what the screen is about.
- **Home:** the last shot as the hero (its score ring, grind, time, in and out with the ratio in the out label, the recipe tag, and "Your best · 7.6 ± 0.5" for the bean's best recipe, §4.3), this week's shots as week bars with the average score, then the graphs (§4.7). The dial-in graph names "New recipe" under it only when it marks a recipe change. Tapping the bean opens the bean sheet: the open bags as a rail of bean tiles with roast age and grams left (§4.6); the bag on Home is marked.
- **Journal:** shots grouped by day, each group headed with its count and average score, a subheading wherever the bean, roaster or method changes. A row shows the score (or Rate), grind, in, out and time as small numbers, and a thread on the left joins shots of the same recipe that follow each other. A value that differs from the same bean's shot before it is sage.
- **Shot detail:** the bean as title, the shot as the hero with its values (sage where they changed since the bean's shot before) and the recipe's average ± spread; gear, setup and brew prep as fields; the taste; "Compared with this recipe" as range bands. The notes open from "Notes ›" in a sheet, so the screen fits the installed app's height.
- **Shot form:** on a new shot the four values share the hero, the ratio on its own line under them; editing a shot has no hero. The setup sheet shows the brew prep routine as a chain of its steps, each value in amber.
- **Library:** your bags as a rail of bean tiles in the hero: open bags newest first, then the 8 most recently finished, greyed out and marked "Finished". Beans lists open and finished bags in two group cards, a finished one with its roast age greyed and the date it was finished; each shows its best recipe's score with its spread (or "1 rated"). A bean's page has the roast age, about lines and its numbers (best, spread, recipes, shots) in the hero, its recipes as rows of grind, in, out and average time. Brew prep leads with the first routine in use as the hero, with its method, shots, average and spread. My setup's default values on a gear section are numbers; My setup draws the pressure profile as a chain.
- **Insights:** the bag in numbers is the hero, its numbers as Metrics, the shot time and its spread as two.
- **Settings and sign-in:** rows that belong together share a card; Settings may scroll. The sign-in, welcome and choose-password forms are a hero under the logo; the API token is the hero of its page, what it can read as fields.

## 5. Insights query system

Four layers, each testable on its own:

1. **`shot_facts` view** — one wide row per shot with everything a chart might need: IDs (shot, recipe, bean, machine, grinder, basket, routine) and their names, the recipe's brew method, brew time, score and all taste values, dose, yield, time, grind, the recipe's dose, bean facts (roast date, process, country, roaster, roast level), how many shots the recipe has, and the setup JSON. Values stay as stored. Reading it for one account (`src/lib/server/insights/facts.ts`) adds what needs the user's time zone or the units module: the local day, the hour on the clock, the week (named by its Monday), the roast age in days and the ratio (yield ÷ dose; water ÷ dose for another brew method), and from the shot's notes their flavor families. Home's graphs read from it too. The view is not made by a migration: the server drops it before migrating and creates it again after, because SQLite cannot rebuild a table (as drizzle-kit does for a column change) while a view reads it.
2. **Registry of measures and dimensions** (TypeScript), each reading a shot's facts; the database query filters by account, bean, recipe and time:
   - *Measures:* score, time, yield, dose, ratio, grind, balance, body, sweetness, aftertaste.
   - *Dimensions:* bean, process, country, roaster (names typed differently in case or spacing are one roaster), roast level, recipe, routine, grinder, basket, week, roast age range (not in the registry yet; Home's Roast age graph uses whole weeks since roast: 0–6, 7–13, 14–20, 21–27 and 28+ days), **`feature:<key>`** (any machine feature, read from the JSON) and **`step:<stepId>`** (any step setting).
   - *Filters:* bean, recipe, date range, rated shots only, reused recipes only.
   - *Hold constant:* compare only within the same bean or the same recipe — the "fair comparison" rule. Comparing routines holds the bean and every other part of the recipe constant (machine, grinder, grind, dose within 0.2 g, basket, setup), since the routine is part of the recipe. "Within 0.2 g" is not transitive, so recipes are taken from the most brewed down (the first brewed on a tie) and each joins the closest one within reach, as §4.1 matches a dose to the closest recipe. A bean's consistency is the pooled σ within its reused recipes.
   - A query is `{ measure, groupBy, filters, holdConstant }` and returns the values per group.
3. **Statistics module** (pure TypeScript): count, mean, sample standard deviation (σ, divided by n − 1), median and quartiles (one documented method), range, histogram bins, fitted normal curve, how many σ one shot is from its recipe's average, and pooled σ within groups (for "hold constant").
4. **Insight definitions** — data, not code: `{ id, topic, query, chart, minimum shots per group, sentence template, "not enough data" message }`. A card about single shots (a scatter, a list of shots) reads the facts itself and has no query. Chart types: box plot, mean ± σ, line with σ band, bell curve, σ bars, scatter with a line, a list of shots, a grid of figures, bars from zero, and a weekday × hour grid.

A new insight is a new definition. A new kind of data becomes usable everywhere by adding one registry entry.

### 5.1 The cards
Topics in order: What I like, Progress, Dial-in, Comparisons, Numbers. A card can be for some brew methods only (§4.9). A card without enough data says what it needs. Groups with fewer than 10 shots are named in the basis line ("treat with care"). Score cards need rated shots; the rest count every shot with the value they read, so they show from a few shots of one bag.
- **What I like:** score by bean process (box plot), by origin and by roaster (average ± 1 σ); 2 groups of 5 rated shots. *Score by flavor family:* average ± 1 σ of the rated shots with a note of each family (Fruity, Sweet, Floral, Nutty & roasty, Other; archived notes count); a shot with notes of two families counts in both; 2 families of 5 rated shots.
- **Progress:**
  - *Weekly average score* over 12 weeks; 4 weeks with 2 rated shots.
  - *The bag in numbers:* the last finished bag with shots, else the bean on Home ("so far"); from 2 shots. Shots, grams of dose, days from first to last shot, shots to dial in, roast age at the first and last shot, shot time average ± σ, average ratio and average score when there are values.
  - *Dial-in speed:* per bag with 3 shots or more, the shots brewed before the first shot of the recipe the bag was brewed most with (the first brewed on a tie); the 6 latest bags, oldest first. The latest against the average of the others: more than half a shot fewer is "faster". Needs 2 bags.
- **Dial-in** (the bean on Home, its bag):
  - *Grind and shot time:* every timed shot on the grinder of the latest one (one dial scale), grind across and time up, with a robust line (Theil–Sen: the median slope between any two shots at different grinds, so one choked shot barely moves it). The sentence says the seconds per dial step of the latest shot's grinder; under half a second is "barely". Needs 3 timed shots at 2 grinds.
  - *Sour or bitter by ratio:* the bean's shots with a balance, ratio across (1 : x) and balance up (Sour … Bitter, −10 to 10), with the same robust line. The sentence says the points of balance per 0.1 of ratio and toward which side; under half a point is "barely". Needs 3 such shots at 2 ratios.
  - *Shot time spread:* each shot against its own recipe's average, over recipes with 2 timed shots or more, as a bell curve; σ is pooled within recipes, so changing the recipe is not spread. Up to 1.5 s is "under control". Needs 5 such shots.
  - *Shots out of line* (every bean): a shot whose time is more than 3 σ from the average of at least 4 other shots of the same bean, machine, grinder, basket and grind and a dose within 0.2 g (σ counted as at least 1 s); the latest 3, each opening the shot.
- **Comparisons:** shot time by routine and the most consistent beans (σ of score within reused recipes), each 2 groups of 5; *machine features:* for a switchable feature, the score with it on against off, counting only beans brewed both ways, with each bean's level taken out (each score moved by the middle of its bean's on and off averages to the level of all these shots), 5 rated shots each way; the feature with the most such shots. Half a point is a clear difference. *Score by grinder* and *score by basket* (average ± 1 σ, as by roaster; 2 groups of 5 rated shots); for pour over the basket card compares filters ("Score by filter"), and a cold brew has no basket card.
- **Numbers** (every shot): *ratio* and *flow* (yield per second) as bell curves in bins of 0.1 (wider, past 40 bins), from 5 shots; *when you brew*, shots per weekday and hour from the earliest to the latest hour brewed, with the busiest hour and day, from 5 shots; *coffee per month*, grams of dose in each of the last 6 months from the first shot's, the title counting the last 30 days.
*Why statistics in TypeScript, not SQL:* SQLite has no standard deviation or percentiles, the data is small (thousands of rows), and pure functions are easy to test exactly.
*Speed:* indexes on shots by account and time, shots by recipe, and the recipe's unique key. If one JSON dimension gets heavy use, an index can be added on that JSON path without changing the schema.

---

## 6. Offline queue

- Needs https or localhost; over plain http the app works online only.
- The service worker caches the app and what the shot form needs: open beans, their recipes and latest shots, gear, routines, tags, My setup and app state. Home, the shot form and the Journal always open offline; other pages already visited open read only. It keeps them as the pages and their data (`__data.json`) as the server renders them: Home, the Journal and the shot form for every open bean from a list the server gives (`/offline`), fetched as copies that take no "Shot saved" message and set no cookie; other pages as they are opened, except Choose a new password and Administration (§3, `user`), which lists the server's accounts and is of no use offline: opened offline from inside the app it says "Administration needs a connection." (other pages the phone hasn't kept say "This page is not on the phone yet. Open it once with a connection to keep it."), from outside it Home opens. Changes offline are not sent.
- A shot saved offline (new or edited, or a score from the Rate sheet) goes into a queue on the device (IndexedDB, one entry per shot, the latest change winning) with its own ID and its account, and is sent in order when the connection returns (`POST /queue`, one change at a time). A new shot gets the phone's time at Save as its brew time, never later than the server's clock; an edit or a score keeps the shot's brew time. Sending the same shot twice changes nothing. An entry is only sent for its own account.
- The next shot starts from the newest waiting shot.
- A queued shot the server refuses stays on the device, marked "Not saved", until it is fixed or deleted.
- The shot form keeps a local draft, so reloading the page never loses input; Save, Back and deleting the shot end it, and a draft left for a week is forgotten. A new shot's draft keeps its shot's id: when its first Save reached the server just before the app closed, saving it again updates that shot (keeping its brew time), as the queue does with a new shot the server already has.
- The "Offline" line names the phone when it has no network, and the server when the phone has a network but the server did not answer (it restarts during an update): "The server is not answering". The service worker then asks `/health` again every 5 seconds, and the line goes once it answers.
- Library changes need a connection.
- The latest change wins if the same shot was edited twice.
- The Journal and Home's Last shot card mark shots that are still waiting.
- Signing out removes the cache, the draft and the queue, after asking when shots are waiting. A new app version takes over only when the app next opens.

---

## 7. Not modelled yet

- Measuring gear such as scales and refractometers — a new gear kind plus result fields.
- Burr change and recalibration markers — a dated `gear_event` table.
- Household sharing — the `shared` columns are in place; rules and UI are not.

---

## 8. Read-only API

For Home Assistant and other tools on the home network. Settings › **API token** (`/settings/api`) shows the address (`<the app's address>/api/v1/summary`) and makes, replaces or revokes the account's one token. A new token (`cn_` and 43 random characters) is shown once; the server keeps only its SHA-256 (§3, `api_token`). Replacing it stops the old one at once. The page shows when the token was made and last used.

- **Request:** `GET /api/v1/summary` with `Authorization: Bearer <token>`. Nothing else signs in: not the session cookie, never a token in the URL. A missing, wrong or revoked token is `401` with `WWW-Authenticate: Bearer` and a JSON `error`. Answers are `Cache-Control: no-store`. The API skips the sign-in redirects (`hooks.server.ts`) and changes nothing but `last_used_at`.
- **Answer:** JSON for the token's account only. `bean`: the bean on Home (`id`, `name`, `roaster`, `roastDate`, `roastAgeDays`, `gramsLeft` as on Home, null without a bag weight, `shots` of this bag), null without an open bean. `lastShot`: the latest shot of any bean (`id`, `brewedAt` in ISO 8601 UTC, `bean`, `method`, `grind`, `dose`, `yield`, `water`, `time`, `steep`, `score`), null before the first. Quantities are plain numbers in grams, seconds and hours; what a shot does not have is null.

