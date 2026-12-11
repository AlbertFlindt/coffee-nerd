<p align="center">
  <img src="design-system/logo/coffee-nerd-mark.svg" alt="" width="128">
</p>

<h1 align="center">Coffee Nerd</h1>

<p align="center">
  Data that backs up the home barista. A self-hosted coffee journal for your phone:<br>
  log a shot in seconds at the machine, see what changed, and learn which beans and recipes you like.
</p>

<p align="center">
  <a href="https://github.com/AlbertFlindt/coffee-nerd/releases/latest"><img src="https://img.shields.io/github/v/release/AlbertFlindt/coffee-nerd?label=release" alt="Latest release"></a>
  <a href="https://github.com/AlbertFlindt/coffee-nerd/actions/workflows/ci.yml"><img src="https://github.com/AlbertFlindt/coffee-nerd/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="#license"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#requirements">Requirements</a> ·
  <a href="#installation">Installation</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="#running-from-source">Running from source</a>
</p>

<p align="center">
  <img src="docs/images/hero.webp" alt="Coffee Nerd's Home with the last shot and a dial-in graph, the new shot form, and Insights">
</p>

| Feature | What it does |
|---|---|
| **Shot form** | Starts from your best recipe, so a shot is a few taps. Shows what changed and whether you reused a recipe. |
| **Journal** | Every shot by day, filtered by bean, recipe or unrated. Open one to see, edit or delete it. |
| **Library** | Your beans, gear and My setup for each brew method, brew prep routines and flavor tags. |
| **Home** | The last shot, bean freshness, this week, the best recipe for your bean and your dial-in progress. |
| **Insights** | What you like, your progress, dial-in and fair comparisons, with σ and distributions. |
| **Offline** | Install it on your phone's home screen. It opens offline and sends shots saved offline later. |
| **Your data** | A full backup in one file, nightly backups, exports as CSV and JSON, and moving to a new server. |
| **Sign-in** | Accounts for a household, a password, and single sign-on with your homelab's login. |

Coffee Nerd stores everything on your own server and makes no outside requests: no fonts,
analytics or CDNs.

## Features

### Shot form

The form starts from the recipe you'd brew next: the bean's last shot, the recipe you picked in
Library, or your best recipe from the bag before. Grind, dose, yield and time each have −/+, the
ratio follows, and a line says whether you are reusing a recipe ("Recipe reused 10×") or what
changed since the last one. Setup and Tasting fold away until you need them. Espresso, pour over
and cold brew each keep their own values.

<p align="center">
  <img src="docs/images/shot.webp" alt="The new shot form with grind, dose, yield and time, and a saved shot with its score ring" width="560">
</p>

### Journal

Every shot by day, with what changed from the shot before in sage and shots of the same recipe
joined by a thread. Filter by bean, recipe or unrated shots, and rate a shot later straight from the
list. Open a shot to see its setup, brew prep and tasting, how it compares with the recipe's other
shots, and to edit or delete it.

<p align="center">
  <img src="docs/images/journal.webp" alt="The Journal grouped by day, and a shot's detail compared with its recipe" width="560">
</p>

### Library

Your beans as a row of cards with their roast age, each with its recipes ranked by average and
spread. Gear has a page per brew method (Espresso, Pour over, Cold brew) with its own My setup, plus
the grinders they share. Brew prep routines and flavor tags live here too. Rows you've brewed with
are archived, never deleted, so the journal stays whole.

<p align="center">
  <img src="docs/images/library.webp" alt="Library with bean cards, gear and brew prep, and a bean with its ranked recipes" width="560">
</p>

### Home

The bean you're on and how many days since it was roasted, your last shot with a ring to rate it,
this week's shots, and a graph to choose: dial-in, time against yield, roast age or consistency. It
counts the grams left in the bag and marks it finished when the doses add up.

### Insights

Cards that answer questions from your own shots: which processes, origins and roasters you score
highest, whether you're getting better and steadier, how many seconds one grind step adds, whether a
longer ratio tastes more bitter, and which routine or machine feature really makes a difference.
Each card says how many shots it stands on, and Insights show one brew method at a time.

<p align="center">
  <img src="docs/images/insights.webp" alt="Insights cards for progress, grind and shot time, and consistency by routine and bean" width="840">
</p>

### Offline

Install it on your phone's home screen. Home, the shot form and the Journal open without a
network, and a shot saved offline waits on the phone, marked in the Journal, until the server
answers again. The shot form keeps a draft, so reloading never loses what you typed. Needs https:
see [Behind a reverse proxy](docs/reverse-proxy.md).

### Your data

The administrator downloads the whole server as one backup file, and the server writes one by itself
every night and keeps the last 7. Everyone can export their own journal as CSV for spreadsheets or
as JSON, and move it to a new server without a terminal.
See [Back up and restore](docs/backup-and-restore.md).

<p align="center">
  <img src="docs/images/data.webp" alt="Settings with exports and imports, and Administration with accounts and backups" width="560">
</p>

### Sign-in

The first account is the administrator, who adds an account for each person in the household. Every
journal stays private, the administrator's included. Sign in with a password, or with your
homelab's login through OpenID Connect (Pocket ID, Authelia, Authentik …) or a forward-auth proxy
(Tinyauth …). See [Accounts and passwords](docs/accounts-and-passwords.md) and
[Single sign-on](docs/single-sign-on.md).

<p align="center">
  <img src="docs/images/sign-in.webp" alt="The sign-in screen" width="280">
</p>

## Requirements

- A server with Docker, 64-bit: x86-64 (amd64) or ARM (arm64: a Raspberry Pi 4 or 5 with a 64-bit
  OS, most NAS). Docker pulls the image for your server by itself.
- For installing it on a phone and using it offline: https, through a
  [reverse proxy](docs/reverse-proxy.md).

## Installation

Coffee Nerd is one container with one data volume. A `compose.yaml`:

```yaml
services:
  coffee-nerd:
    image: ghcr.io/albertflindt/coffee-nerd:latest
    ports:
      - '3000:3000'
    volumes:
      - data:/data
    restart: unless-stopped

volumes:
  data:
```

Run `docker compose up -d` and open port 3000. Create your account: the app then walks you through
your machine, grinder, basket, My setup and first bean, one step at a time. Coming from another
server? Choose **Move my journal** ([Back up and restore](docs/backup-and-restore.md#move-to-a-new-server)).

**Put it behind https** to install it on your phone and use it offline:
[Behind a reverse proxy](docs/reverse-proxy.md).

**Image tags:** `:latest` is the newest release. The three newest releases also keep their version
tag (`:1.5.0`), to stay on one or go back. `:pre-release` is the next version, to try before it's
out: it holds every merge since the latest release and moves to each new one (after a stable
release, it is that release).

### Updating

Run `docker compose pull && docker compose up -d`. Your shots stay in the `data` volume, and
database changes are applied when the app starts. Download a backup first
([Back up and restore](docs/backup-and-restore.md)) if you want a way back.

## Documentation

Everything about running it on your own server is in [docs](docs/README.md):

- [Behind a reverse proxy](docs/reverse-proxy.md): https, forwarded headers, sign-in limits.
- [Single sign-on](docs/single-sign-on.md): OpenID Connect and forward-auth proxies, step by step
  for Pocket ID, Authelia, Authentik and Tinyauth.
- [Accounts and passwords](docs/accounts-and-passwords.md): more accounts, a forgotten password, a
  lockout, starting over.
- [Back up and restore](docs/backup-and-restore.md): backups, exports, moving and restoring.
- [Home Assistant and the API](docs/home-assistant.md): a read-only token and a REST sensor.
- [How it works](docs/SPEC.md): the specification, from the data model to recipe matching and
  Insights.

## Running from source

Needs Node 26.

```sh
npm ci
npm run db:seed        # optional: the reference setup (Demo / coffee-nerd)
npm run dev            # http://localhost:5173
npm run check && npm run lint && npm test && npm run test:e2e
docker compose up --build   # the production image on port 3000
```

SvelteKit (Svelte 5, TypeScript), SQLite with Drizzle ORM, Vitest and Playwright.

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Changes

See [CHANGELOG.md](CHANGELOG.md) and the [releases](https://github.com/AlbertFlindt/coffee-nerd/releases).
What's planned: [ROADMAP.md](ROADMAP.md).

## License

Coffee Nerd is free software, licensed under the GNU Affero General Public License, version 3
only (AGPL-3.0-only). If you run a changed version for others over a network, you must offer them
its source. The full text is in [LICENSE](LICENSE).
