# Changelog

All notable changes to Coffee Nerd. Each version is a tag and a GitHub release; the version at the
top marked "(unreleased)" is out as a pre-release (`vX.Y.Z-pre`, moved to each merge).

## 3.0.1 (unreleased)

### Fixed
- **Basket hint no longer cut off.** On phones with less height, the line that says which dose
  your basket holds slipped under the edge of the values panel. It now sits just below it.

## 3.0.0 (2026-12-11)

Milestone 3.0 is done: more ways to brew. The journal now works for cold brew and pour over, not
only espresso.

### Added
- **Brew methods underneath.** Every recipe now knows how it was brewed. All your recipes are
  espresso and stay exactly as they were; cold brew and pour over build on this. An export with a
  recipe whose method doesn't match its brewer is refused on import.
- **Cold brew.** Add a cold brew brewer in Gear (a jar, a toddy) and the shot form offers
  Espresso · Cold brew. A cold brew keeps its grind, coffee, water, steep time in hours, whether it
  steeps in the fridge or at room temperature, and whether it is diluted; the ratio is water to
  coffee. The next cold brew starts from your last one, and "+" opens the method you brewed last.
- **Pour over.** Add a dripper and filters in Gear and the shot form offers Pour over: grind,
  coffee, water and total time on the form, the water temperature, the bloom (water and time), the
  number of pours and the filter on the Setup sheet.
- **Home, the Journal and Insights per method.** Home follows the method you brewed last with the
  bean; Journal rows and the shot detail show a brew's water and steep time; Insights show one
  method at a time, with a choice when you brew more than one.
- **A My setup for every brew method.** Gear now has a page per method (Espresso, Pour over,
  Cold brew) and one for the grinders they share. Each method's page has its own My setup and its
  own gear, and "Add gear" offers only that method's kinds. A bean's first pour over or cold brew
  starts from that method's My setup.
- **Brew prep for every method.** Puck prep is now Brew prep: a routine says which brew methods it
  is for, and pour over and cold brew offer their routines on the Setup sheet and in My setup.
  Your routines stay espresso's until you change them. Export and import carry both.
  "Use it for new shots?" names only the methods whose My setup takes the routine; for a method
  without a My setup it is only for the next shot.
- **More Insights cards:** score by flavor family, sour or bitter by ratio, and score by grinder
  and by basket (or filter, for pour over).
- **A read-only API for Home Assistant.** Settings › API token makes a token for your journal;
  `/api/v1/summary` answers with the bean on Home, its grams left and your last shot.

### Changed
- **A roomier look on every screen.** Each screen leads with a raised card for what it is about:
  Home your last shot with its score ring, a new shot its four values, Library your bags as a row
  of bean cards (finished ones greyed out), a bean its numbers, Brew prep the routine in use.
  Home shows this week as bars; the Journal joins shots of the same recipe with a thread and turns
  what changed sage; the shot detail fits the screen with its notes in a sheet; best scores show
  their spread everywhere. Every screen fits the height an installed app really gets on the phone.
- **The best recipe needs more than one lucky shot.** A recipe now ranks by its average less how
  unsure that average still is, so many good shots beat one great one, and a steady recipe beats
  one that swings. The bean page shows each recipe's average and spread ("7.0 ± 1.0") instead of
  its single best shot, a recipe with one or two shots above the best reads "Looks promising, brew
  it again to be sure", and the Journal's recipe filter marks the best recipe "Best". Home and a
  re-buy's first shot follow the same rule.
- **Smoother to use.** Screens fade into each other with the tab bar standing still, a −/+ rolls
  its new number in and gives a short buzz on Android, Save buzzes once, and graph lines draw
  themselves in. Asking your phone for reduced motion turns the movement off.

### Fixed
- Home's row of graph chips fades out at the side with more chips instead of cutting one off, and
  a bean's numbers in Library › Beans no longer start a new line with a dot. The roast-age block
  on a bean's card no longer squeezes its days when the card has no origin line.
- The dashed "Rate" on Home's last shot sits in the middle of its ring again, however tall the
  numbers beside it are.

## 2.1.0 (2026-12-07)

Milestone 2.x on the way: a household shares one server. The first stable release since 1.5.0:
it also brings everything in 2.0.0 below, which was only out as a pre-release.

### Added
- **Administration.** The first account is the server's administrator: Settings has an
  Administration section only it sees, leading to a page listing the accounts on the server.
  An existing installation's one account becomes the administrator when it updates.
- **More accounts.** The administrator adds an account in Administration with a name and gets a
  one-time password, shown once, to hand over. Signing in with it leads to **Choose a new password**
  before anything else, then to the step-by-step start of a new, empty journal. Every journal stays
  private: no account sees or changes another's.
- `scripts/reset-password.mjs` resets the administrator's password, or the account named after it.
- **Administration › Sign-in.** With single sign-on set up, the administrator can turn password
  sign-in off (only once their own account has single sign-on, so never the last way in; the reset
  script turns it back on) and let single sign-on make an account for someone new.
- **Remove an account and its journal** in Administration, after a confirmation that names what goes.
- **Restore a backup in the app:** in Administration, or on "Create your account" of a new server.
  The file is checked first; the data on the server now is kept beside it in `/data`, and every
  device is signed out. The terminal steps in the README remain for very large backups.
- **Automatic backups:** every night the server keeps a backup in `/data/backups`, the last 7, listed
  in Administration to download or restore.
- **Change password** in Settings: the current password, then the new one twice. Your other
  devices are signed out; this one stays signed in.
- **Give a one-time password.** The administrator taps another account in Administration to give it
  a new one-time password, for a forgotten password: its devices are signed out, and it chooses a new
  password at its next sign-in.

### Changed
- **Ready for several at once.** Wrong passwords are limited per account name and per address
  instead of once for the whole server, so one person mistyping no longer makes everyone wait,
  and signing in to your own account no longer clears the count of guesses at another. Saves
  from several people at the same moment wait their turn instead of failing.
- **Download backup** moved from Settings into Administration, for the administrator only: the
  file holds every account's journal and password hash. Everyone keeps their own journal with
  **Export everything**.
- **The version line in Settings** names the release alone ("Version 2.1.0"), without the date
  the app was built.

### Fixed
- **Single sign-on with Authentik** works when its issuer address is set without the trailing
  slash Authentik shows.
- **The version in Settings** shows again on a phone with less room, such as the installed app:
  Settings now scrolls to Sign out and the version instead of cutting them off.

## 2.0.0 (2026-12-07)

Milestone 2.0: moving to a new server, or signing in with the homelab's login, takes no terminal.
Backups, exports and installs from 1.x keep working.

### Added
- **More Insights from fewer shots.** Most new cards read shot time, yield and grind, which every
  shot has, so they show from a few shots of one bag, without a score:
  - *Dial-in:* **Grind and shot time** plots grind against time and says how many seconds one
    dial step moves the bean on Home. **Shots out of line** lists shots that ran far from others
    of the same bean, grind and dose; tap one to open it.
  - *Progress:* **your bag in numbers** (the last finished bag, or the bean on Home so far: shots,
    grams, days, shots to dial in, roast age, time, ratio and score) and **dial-in speed**, how many
    shots each bag took to settle on its recipe.
  - *Comparisons:* **machine features** compares your score with a feature switched on and off,
    on beans you brewed both ways.
  - A new **Numbers** topic: your ratio and flow (grams per second) as distributions, when you
    brew by weekday and hour, and grams of coffee per month.
- **Home warns before the bag runs out:** with three shots or fewer left it says "about 2 shots
  left" instead of the grams.
- **Single sign-on** beside the password: sign in with your homelab's login through OpenID Connect
  (Pocket ID, Authelia, Authentik …) or a forward-auth proxy that names you in a header (Tinyauth …).
  Turn it on with environment variables (see the README), then link it under Settings › Sign-in;
  nothing signs in until it is linked there.
- **Import into a journal with shots** adds what it doesn't have yet and skips what it has, so a
  second export can be brought in without doubles.

### Changed
- **Runs on Node 26**, the current long-term support release; the Docker image is built on it.
  Running outside Docker now needs Node 26.
- **Scores run from 0 to 10**, 0 undrinkable and 10 divine, and the chosen score reads as a word
  next to the title (Mediocre, Good, Very good, Excellent …), as the taste sliders do. Your
  earlier scores keep their numbers.
- **Shot time under Dial-in** now measures each shot against its own recipe's average across all
  of the bean's recipes you brewed twice or more, so it shows from 5 shots instead of 10 on one
  recipe.
- **Code comments** no longer point to the screen drawings that were removed from the project;
  nothing changes in the app.

### Fixed
- **No second shot from a draft.** When the app closed just after Save reached the server, the
  shot form opens again with what you entered; saving it again now updates that shot instead of
  adding a second one.
- **Drafts are tidied up:** deleting a shot also forgets its unsaved edits, and a draft left for a
  week is forgotten.
- **Security updates** for the web framework the server runs on (SvelteKit 3.4).
- **"The server is not answering"** replaces "Offline" when the phone has a network but the server
  doesn't answer (it restarts during an update), and the line goes by itself once it answers again.
- **Range fields** take "0 to 5" or "0 5" too, and open the full keyboard, since an iPhone's number
  keypad has no dash.
- **"+" on a Library page** goes back to that page after saving, with "Shot saved".
- **On a short phone** the shot form scrolls with Setup and Tasting kept in view at the bottom.
- **Easier to hit:** Home's graph chips are 44 px tall; the score row shows the number and its word
  above your finger; the weekly line and the hour grid follow a sliding finger; Grind and shot time
  lists every shot at a grind.
- **Insights:** the weekly line's first week reads "11 weeks ago", and long bean names are cut with
  "…" instead of running into the bars.

## 1.5.0 (2026-12-02)

### Added
- **Move your journal to a new server** without a terminal. Export everything on the old server;
  on the new one, choose "Move my journal" when you create your account and pick the file. Your
  beans, gear, puck prep, flavor notes, recipes, shots and My setup come across as they were.
  A new, still empty journal can also import under Settings › Import everything.
- **Three more graphs on Home:** chips above the graph switch between Dial-in, Time vs. yield,
  Roast age and Consistency, and Home opens on the one you chose last. Time vs. yield plots your
  last 30 shots with the ones scored 8 or more in amber. Roast age shows your average score per
  week since roast (0–6, 7–13, 14–20, 21–27 and 28+ days). Consistency shows how much the shot
  time wanders for each recipe you brewed 3 times or more. These three count every bag of the bean.
- **Score by roaster:** a new card under What I like in Insights compares your average score
  per roaster, the way Score by origin compares origins. It shows once two roasters have 5 rated
  shots each. A roaster typed differently on two bags ("Nordlys Roasters", "nordlys roasters")
  counts as one.

### Changed
- **Score by bean process:** the Insights card Score by process is now called Score by bean
  process, so it's clear it compares how your beans were processed (natural, washed, honey),
  as set on each bean, and not your puck prep.

### Fixed
- **A feature with a range starts inside it:** the first + on an empty feature with a range of
  15–30 s now gives 15 s, not 1 s.
- **Less memory on the server:** the app now stays around 100 MB, where it used to grow to
  several hundred megabytes, and the Journal opens faster.

## 1.4.0 (2026-10-31)

### Changed
- **Best recipe is picked by average:** a bean's best recipe is now the one with the highest
  average score across its rated shots, not the one with the single highest score. A recipe you
  have rated once counts with that score, so with only one shot, that shot's recipe is the best.
  The best score on Home and in the Library, the re-buy starting point and the "Best first" order
  all follow it.

## 1.3.1 (2026-10-31)

### Fixed
- **One entry per bean in the Journal:** bags of the same bean (the same name and roaster) are
  one bean in the Journal's bean list, with the shots of every bag, instead of two entries you
  can't tell apart. The same recipe brewed from several bags is one entry in the recipe list too.
- **The Journal's bean list shows the roaster:** each bean shows its roaster after its name, as
  in the shot form's bean list.

## 1.3.0 (2026-10-31)

### Changed
- **Notes are on the shot form:** the Notes field moved from the Tasting sheet to the form itself,
  under Setup and Tasting, since notes are about the shot as a whole. It starts as one line and
  grows a little as you type.
- **The bean list shows the roaster:** each open bean in the shot form's bean list shows its
  roaster after its name, so bags with the same name (say, two called "Crema") tell apart.

## 1.2.1 (2026-10-30)

### Fixed
- **Leaving a sheet:** the phone's back gesture closes an open sheet or confirmation instead of
  leaving the page, so it no longer throws away the shot you are logging. From a list inside the
  Setup sheet (Basket, Puck prep) it goes back to Setup first. A sheet also closes when you swipe
  it down anywhere, not only by its handle, as long as its content is scrolled to the top.

## 1.2.0 (2026-10-30)

### Added
- **Home:** on the score per shot graph, tapping the highlighted point again opens that shot. Its
  Back returns to Home.

## 1.1.0 (2026-10-30)

### Added
- **Shot detail shows the puck prep:** under the setup, the routine you used and each of its steps
  with its setting, as "Daily routine: WDT 20 s · Distributor · Tamp 15 kg · Puck screen". The
  routine's name moved there from the gear line.

## 1.0.2 (2026-10-30)

### Changed
- **Sign in and Create your account** have their own design: the logo, the name and the tagline
  welcome you, each password field has a button that shows what you typed, and a line under the
  button says how to reset a forgotten password or that everything stays on your server.

## 1.0.1 (2026-10-30)

### Changed
- **Installing:** the Docker image is public, so the server pulls it without signing in to GitHub.
  The README's install guide now covers creating your account right away, a reverse proxy with
  https (Caddy and nginx examples) and updating.
- **No sample setup in the Docker image:** `scripts/seed.mjs` and its Demo account are no longer in
  the image. They stay in the source for development (`npm run db:seed`).

## 1.0.0 (2026-10-30)

The first release: a self-hosted espresso journal for your phone.

### Added
- **Shot form:** a new shot starts from the recipe marked Brew next, this bean's best recipe or
  your My setup, so logging one is a few taps. Grind, dose, yield and time change with −/+ in your
  gear's steps; values changed since the last shot turn green, and the recipe tag says whether you
  reused a recipe or what changed. Score, balance, body, sweetness, aftertaste, flavor notes and
  your own notes, never filled in for you. Setup holds the machine's features, your own features
  and the puck prep routine.
- **Journal and shot detail:** your shots by day, filtered by bean, recipe or the unrated ones, and
  rated right from the list. A shot's page compares it with its recipe's other shots, and you can
  edit or delete it.
- **Library:** Beans (with "Same as before" for a re-buy, grams left, and bags that finish
  themselves), Gear (machines, grinders and baskets described by hand, with your own features),
  Puck prep (steps and routines) and Tags (flavor notes by family, with duplicates to merge).
  Archived items leave the lists; past shots keep them.
- **My setup:** the gear, routine and values every new bean starts from.
- **Home:** the last shot, bean freshness, this week, the best recipe for your bean and a graph of
  your score per shot while you dial in.
- **Insights:** What I like, Progress, Dial-in and Comparisons, each card a finding in plain words
  with its chart (box plots, mean ± σ, a weekly line with its spread, a bell curve) and the number
  of shots it rests on.
- **A step-by-step start** after you create your account: machine, grinder, basket, My setup and
  first bean.
- **Installable app:** over https, add it to your phone's home screen. Home, the Journal and the
  shot form open offline, and shots saved offline are sent when the server answers.
- **Settings:** the −/+ steps for dose, yield and time, a full backup as one file, exports of your
  shots as CSV and of everything as JSON, sign-out, and the version.
- **Self-hosted:** one Docker image with your data in one SQLite file, a password reset from the
  server's command line, and no outside requests.
