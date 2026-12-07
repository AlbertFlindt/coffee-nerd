<p align="center">
  <img src="design-system/logo/coffee-nerd-mark.svg" alt="" width="128">
</p>

<h1 align="center">Coffee Nerd</h1>

<p align="center">
  Data that backs up the home barista. A self-hosted espresso journal for your phone:<br>
  log a shot in seconds at the machine, see what changed, and learn which beans and recipes you like.
  Coffee Nerd stores everything on your own server and makes no outside requests.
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
  <a href="#back-up-and-restore">Back up and restore</a> ·
  <a href="#running-from-source">Running from source</a>
</p>

## Features

| Feature       | What it does                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| **Shot form** | Starts from your best recipe, so a shot is a few taps. Shows what changed and whether you reused a recipe. |
| **Journal**   | Every shot by day, filtered by bean, recipe or unrated. Open one to see, edit or delete it.                |
| **Library**   | Your beans, gear and My setup for each brew method, brew prep routines and flavor tags.                    |
| **Home**      | The last shot, bean freshness, this week, the best recipe for your bean and your dial-in progress.         |
| **Insights**  | What you like, your progress, dial-in and fair comparisons, with σ and distributions.                      |
| **Offline**   | Install it on your phone's home screen. It opens offline and sends shots saved offline later.              |
| **Your data** | A full backup in one file (administrator), exports as CSV and JSON, and import of the JSON on a new server. |
| **Sign-in**   | A password, and single sign-on with your homelab's login (OpenID Connect or a sign-in proxy).              |

## Requirements
- A server with Docker, 64-bit: x86-64 (amd64) or ARM (arm64: a Raspberry Pi 4 or 5 with a 64-bit OS, most NAS). Docker pulls the image for your server by itself.
- For installing on a phone and using it offline setup a reverse proxy for https.

## Installation
Coffee Nerd is one container with one data volume. The newest release is
`ghcr.io/albertflindt/coffee-nerd:latest`. The three newest releases also keep their version
tag (`:1.5.0`), to stay on one or go back.
The next version, to try before it's out, is `:pre-release`: it holds every merge since the latest release and moves to each new one (after a stable release, it is that release).

**Docker compose**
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


The app then walks you through your machine, grinder, basket, My Setup and first bean, one step at a time. Coming from another server? Choose **Move my journal** (see [Back up and restore](#back-up-and-restore)).

**Put it behind https** to install it on your phone and use it offline (see below).

### Behind a reverse proxy
Point your proxy to port 3000 and forward `X-Forwarded-Proto`, so the sign-in cookie is marked secure. If the proxy changes the host name, forward `X-Forwarded-Host` too, or forms are refused.

Wrong passwords are limited per account name (5 in 15 minutes) and per address (20). Behind a proxy every request comes from the proxy's address, so the second limit is shared by everyone unless you tell the app where the browser's address is. Do this only if the app is reachable through the proxy alone (anyone else could send the header), and not with a forward-auth proxy (below): that one is trusted by the address the connection comes from, so the app refuses to start with both set, and the address limit is then the proxy's.

```yaml
ADDRESS_HEADER: X-Forwarded-For   # the header your proxy sets; never together with TRUSTED_HEADER
XFF_DEPTH: 1                      # how many proxies are in front of the app
```

### Single sign-on
Sign in with your homelab's login as well as the password, which keeps working. Set it on the container's `environment:`, restart, then sign in with the password and link it under Settings › **Sign-in**. Nothing signs in until it is linked there.

**OpenID Connect** (Pocket ID, Authelia, Authentik, Keycloak …): register Coffee Nerd at your provider as a confidential client with the redirect URL `https://<your address>/login/oidc/callback`, then set

```yaml
OIDC_ISSUER: https://id.example.home   # the issuer URL, as the provider shows it
OIDC_CLIENT_ID: coffee-nerd
OIDC_CLIENT_SECRET: <the client secret>
OIDC_NAME: Pocket ID                   # the name on the button
```

The app asks for the `openid` scope only, sends the secret as HTTP basic auth and always uses PKCE (S256). Coffee Nerd must reach the issuer URL from its container.

- **Pocket ID**: Administration › OIDC Clients › Add OIDC Client, a confidential client with the callback URL above. Copy the client ID and secret (the secret is shown once), and allow your users on the **Access** tab. `OIDC_ISSUER` is Pocket ID's `APP_URL`.
- **Authelia**: add a client under `identity_providers.oidc.clients`. Make the secret with `authelia crypto hash generate pbkdf2 --variant sha512 --random --random.length 72 --random.charset rfc3986`: the digest goes into Authelia, the plain secret into `OIDC_CLIENT_SECRET`. `OIDC_ISSUER` is Authelia's own address.
  ```yaml
  - client_id: coffee-nerd
    client_name: Coffee Nerd
    client_secret: '$pbkdf2-sha512$...'
    require_pkce: true
    pkce_challenge_method: S256
    redirect_uris: ['https://coffee.example.home/login/oidc/callback']
    scopes: [openid]
    token_endpoint_auth_method: client_secret_basic
  ```
- **Authentik**: Applications › New Application, provider type OAuth2/OpenID, client type Confidential, a strict redirect URI as above. Keep a signing key (RS256), no encryption key and the subject mode "Based on the User's hashed ID". `OIDC_ISSUER` is the provider's **OpenID Configuration Issuer**, `https://<authentik>/application/o/<application slug>/`.

**A forward-auth proxy** (Tinyauth, Authelia, oauth2-proxy …) that names the signed-in user in a header: set the header and the address the proxy connects from (IP or CIDR, comma-separated). Coffee Nerd believes that header from those addresses, so:

- **Every request** to the app goes through the forward-auth check: no paths left out of it, and the app not reachable around the proxy.
- **The proxy replaces a `Remote-User` the browser sends** with the one from the auth answer, or removes it. Otherwise anybody can sign in by sending the header. Traefik's `authResponseHeaders` does this, Caddy's `copy_headers` from 2.11.2 on; the `request_header` line below covers older versions.
- **Docker:** give the network the proxy and the app share a fixed subnet (`ipam: config: - subnet: 172.30.0.0/24` under `networks:`), so the proxy's address stays inside `TRUSTED_PROXY` across restarts. `ADDRESS_HEADER` must not be set (the app refuses to start with it).

```yaml
TRUSTED_HEADER: Remote-User
TRUSTED_PROXY: 172.30.0.0/24
```

- **Tinyauth** answers the forward-auth request with `Remote-User` (the username; after a login provider, its `preferred_username`), which the reverse proxy copies onto the request. `TRUSTED_PROXY` is the reverse proxy's address, not Tinyauth's.
  ```yaml
  # Traefik: labels on the Tinyauth container
  traefik.http.middlewares.tinyauth.forwardauth.address: http://tinyauth:3000/api/auth/traefik
  traefik.http.middlewares.tinyauth.forwardauth.authResponseHeaders: remote-user
  # and on the Coffee Nerd container, so its router uses it
  traefik.http.routers.coffee-nerd.middlewares: tinyauth
  ```
  ```
  # Caddy: the Coffee Nerd site block
  coffee.example.home {
      # route keeps this order: drop the browser's header, ask Tinyauth, pass on
      route {
          request_header -Remote-User
          forward_auth tinyauth:3000 {
              uri /api/auth/caddy
              copy_headers Remote-User
          }
          reverse_proxy coffee-nerd:3000
      }
  }
  ```

Signing out of Coffee Nerd behind such a proxy signs you straight back in; sign out at the proxy.

Once single sign-on works, the administrator can go further in Settings › **Administration › Sign-in**: turn password sign-in off (possible only after linking single sign-on to the administrator's own account), and let single sign-on make an account for anyone it signs in who has none (off by default: with it on, everyone your provider or proxy lets through gets a journal). Locked out anyway? `scripts/reset-password.mjs` (above) sets a password and turns password sign-in back on.

## Updating
Run `docker compose pull && docker compose up -d`. Your shots stay in the `data` volume, and database changes are applied when the app starts. Download a backup first (see below) if you want a way back.

## Accounts, passwords and starting over
**More accounts:** the first account is the administrator. In Settings › **Accounts and backup**, **Add an account** takes a name and shows a one-time password once: give it to that person. They sign in with it and choose their own password. Every journal stays private; no account sees another's, the administrator's included.

**Passwords:** everyone changes their own in Settings › **Change password** (it asks for the current one). Someone who forgot theirs: the administrator taps their account in Administration › **Give a one-time password**, which signs out their devices; they sign in with it and choose a new one.

**The administrator's own password, or a lockout:** `docker compose exec coffee-nerd node scripts/reset-password.mjs` on the server sets a new one for the administrator, signs out its devices and revokes its API token. It can also reset another account (`… reset-password.mjs Bea`) when no administrator can sign in.

**Home Assistant:** Settings › **API token** makes a read-only token for your journal (shown once). The address on that page answers with the bean on Home, its grams left and your last shot as JSON. A REST sensor:

```yaml
rest:
  - resource: http://coffee-nerd.local:3000/api/v1/summary
    headers:
      Authorization: !secret coffee_nerd_token # "Bearer cn_…"
    scan_interval: 300
    sensor:
      - name: Coffee left
        value_template: "{{ value_json.bean.gramsLeft }}"
        unit_of_measurement: g
      - name: Last shot
        value_template: "{{ value_json.lastShot.brewedAt }}"
        device_class: timestamp
```

**Start over:** stop the app and delete its `data` volume (`docker volume rm coffee-nerd_data`).

## Back up and restore
**Back up** in the app: Settings › **Administration** › **Download backup** saves the whole database as one file, `coffee-nerd-backup-<date>.db`. Only the administrator (the first account) has it. Keep it somewhere private: it holds every account's journal, including the passwords in scrambled form. Everyone else keeps their own journal with **Export everything**.
**Automatic backups:** every night at 03:00 (the administrator's time zone) the server also writes a backup into `/data/backups` and keeps the last 7, as `coffee-nerd-automatic-backup-<date>.db`. They are listed in Settings › **Administration** › **Automatic backups**, each to download or restore. Keep `/data` on a volume (the compose file above mounts `data:/data`). The backups live on that same volume, so a lost disk takes them too: copy them somewhere else as well, for example `docker compose cp coffee-nerd:/data/backups ./coffee-nerd-backups` from a nightly job on another machine. If a backup fails (a full disk), Administration says so.
**Export shots**: a CSV for spreadsheets
**Export everything**: Export everything to a  JSON.

**Move to a new server** without a terminal: Settings › **Export everything** on the old one. On the new one, choose **Move my journal** when you create your account, and pick that file. (An account made with a new journal can still import under Settings › **Import everything** until you add anything to it.)

**Restore** in the app: Settings › **Administration** › **Restore a backup**, or **Restore backup** on "Create your account" of a new server. The file is checked first (a damaged file, another file, a backup changed by another program or one from a newer Coffee Nerd is refused, and nothing changes); then the data on the server now is kept in `/data` as `coffee-nerd-before-restore-<date>.db` and every device is signed out. Sign in with an account from the backup. The Docker image takes backups up to 16 MB (`BODY_SIZE_LIMIT`, about 20,000 shots); `node build` alone takes 512 KB unless it is set. Delete the kept copies from `/data` when you no longer need them: like a backup, they hold every journal.

**Restore** on the server, when the backup is larger than that or the app does not start: it replaces all data in the app with the backup.

1. Stop the app: `docker compose stop`.
2. Put the backup file in a folder on the server, open a terminal there and run, with your file's name:

   ```sh
   docker run --rm -v coffee-nerd_data:/data -v "$PWD":/backup debian:bookworm-slim sh -c \
     'rm -f /data/coffee-nerd.db-wal /data/coffee-nerd.db-shm &&
      cp /backup/coffee-nerd-backup-2026-10-30.db /data/coffee-nerd.db &&
      chown 1000:1000 /data/coffee-nerd.db'
   ```

   Removing the `-wal` and `-shm` files matters: they belong to the old database.
3. Start the app again: `docker compose start`. A backup from an older version is brought up to date when the app starts.
   Every device signs in again.

## Running from source
Needs Node 26.

```sh
npm ci
npm run db:seed        # optional: the reference setup (Demo / coffee-nerd)
npm run dev            # http://localhost:5173
npm run check && npm run lint && npm test && npm run test:e2e
docker compose up --build   # the production image on port 3000
```

SvelteKit (Svelte 5, TypeScript), SQLite with Drizzle ORM, Vitest and Playwright. How the app works
inside, from the data model to recipe matching and Insights, is in [docs/SPEC.md](docs/SPEC.md).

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
