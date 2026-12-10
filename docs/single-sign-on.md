# Single sign-on

[← Documentation](README.md)

Sign in with your homelab's login as well as the password, which keeps working. Set it on the
container's `environment:`, restart, then sign in with the password and link it under Settings ›
**Sign-in**. Nothing signs in until it is linked there.

Coffee Nerd takes two kinds: [OpenID Connect](#openid-connect) and
[a forward-auth proxy](#a-forward-auth-proxy).

## OpenID Connect

For Pocket ID, Authelia, Authentik, Keycloak and others. Register Coffee Nerd at your provider as a
confidential client with the redirect URL `https://<your address>/login/oidc/callback`, then set

```yaml
OIDC_ISSUER: https://id.example.home   # the issuer URL, as the provider shows it
OIDC_CLIENT_ID: coffee-nerd
OIDC_CLIENT_SECRET: <the client secret>
OIDC_NAME: Pocket ID                   # the name on the button
```

The app asks for the `openid` scope only, sends the secret as HTTP basic auth and always uses PKCE
(S256). Coffee Nerd must reach the issuer URL from its container.

### Pocket ID

Administration › OIDC Clients › Add OIDC Client, a confidential client with the callback URL above.
Copy the client ID and secret (the secret is shown once), and allow your users on the **Access**
tab. `OIDC_ISSUER` is Pocket ID's `APP_URL`.

### Authelia

Add a client under `identity_providers.oidc.clients`. Make the secret with
`authelia crypto hash generate pbkdf2 --variant sha512 --random --random.length 72 --random.charset rfc3986`:
the digest goes into Authelia, the plain secret into `OIDC_CLIENT_SECRET`. `OIDC_ISSUER` is
Authelia's own address.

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

### Authentik

Applications › New Application, provider type OAuth2/OpenID, client type Confidential, a strict
redirect URI as above. Keep a signing key (RS256), no encryption key and the subject mode "Based on
the User's hashed ID". `OIDC_ISSUER` is the provider's **OpenID Configuration Issuer**,
`https://<authentik>/application/o/<application slug>/`.

## A forward-auth proxy

For Tinyauth, Authelia, oauth2-proxy and others that name the signed-in user in a header. Set the
header and the address the proxy connects from (IP or CIDR, comma-separated):

```yaml
TRUSTED_HEADER: Remote-User
TRUSTED_PROXY: 172.30.0.0/24
```

Coffee Nerd believes that header from those addresses, so:

- **Every request** to the app goes through the forward-auth check: no paths left out of it, and
  the app not reachable around the proxy.
- **The proxy replaces a `Remote-User` the browser sends** with the one from the auth answer, or
  removes it. Otherwise anybody can sign in by sending the header. Traefik's `authResponseHeaders`
  does this, Caddy's `copy_headers` from 2.11.2 on; the `request_header` line below covers older
  versions.
- **Docker:** give the network the proxy and the app share a fixed subnet
  (`ipam: config: - subnet: 172.30.0.0/24` under `networks:`), so the proxy's address stays inside
  `TRUSTED_PROXY` across restarts. `ADDRESS_HEADER` ([reverse proxy](reverse-proxy.md)) must not be
  set: the app refuses to start with it.

Signing out of Coffee Nerd behind such a proxy signs you straight back in; sign out at the proxy.

### Tinyauth

Tinyauth answers the forward-auth request with `Remote-User` (the username; after a login provider,
its `preferred_username`), which the reverse proxy copies onto the request. `TRUSTED_PROXY` is the
reverse proxy's address, not Tinyauth's.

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

## Password sign-in off, and accounts from single sign-on

Once single sign-on works, the administrator can go further in Settings › **Administration ›
Sign-in**:

- **Turn password sign-in off.** Possible only after linking single sign-on to the administrator's
  own account.
- **Let single sign-on make an account** for anyone it signs in who has none. Off by default: with
  it on, everyone your provider or proxy lets through gets a journal.

Locked out anyway? [Resetting a password on the server](accounts-and-passwords.md#a-lockout) sets a
password and turns password sign-in back on.
