// Single sign-on beside the password (docs/SPEC.md §3, `user`): an OpenID Connect provider, a sign-in
// proxy that names the user in a header, or both. Either one signs in only an identity that the account
// linked in Settings, so nobody else the provider or proxy knows gets into the journal.
import { BlockList, isIP } from 'node:net';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { user } from '../db/schema';
import { isHttps } from './csrf';
import type { SignedInUser } from './session';

/** What a linked sign-in reads of the account, as a session does. */
const signedInColumns = {
  id: user.id,
  name: user.name,
  isAdmin: user.isAdmin,
  mustChangePassword: user.mustChangePassword
};

export type OidcConfig = { issuer: URL; clientId: string; clientSecret: string; name: string };
export type ProxyConfig = { header: string; trusted: BlockList };
export type SsoConfig = { oidc: OidcConfig | null; proxy: ProxyConfig | null };

export type SsoEnv = {
  OIDC_ISSUER?: string;
  OIDC_CLIENT_ID?: string;
  OIDC_CLIENT_SECRET?: string;
  OIDC_NAME?: string;
  TRUSTED_HEADER?: string;
  TRUSTED_PROXY?: string;
  /** adapter-node's setting to read the client address from a header. */
  ADDRESS_HEADER?: string;
};

/** The setting is incomplete or invalid; the message names the variable. */
export class SsoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsoConfigError';
  }
}

/**
 * Reads the single sign-on settings. A method is on when its variables are set; setting only some of
 * them, or an address that is not an IP or CIDR, is a mistake that stops the server from starting.
 */
export function readSsoConfig(env: SsoEnv): SsoConfig {
  return { oidc: readOidc(env), proxy: readProxy(env) };
}

function readOidc(env: SsoEnv): OidcConfig | null {
  const { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: secret } = env;
  if (!issuer && !clientId && !secret) return null;
  if (!issuer || !clientId || !secret)
    throw new SsoConfigError(
      'Single sign-on needs OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET together.'
    );
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    throw new SsoConfigError('OIDC_ISSUER is not a URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new SsoConfigError('OIDC_ISSUER must start with https:// or http://.');
  return { issuer: url, clientId, clientSecret: secret, name: env.OIDC_NAME || 'single sign-on' };
}

function readProxy(env: SsoEnv): ProxyConfig | null {
  const { TRUSTED_HEADER: header, TRUSTED_PROXY: addresses } = env;
  if (!header && !addresses) return null;
  if (!header || !addresses)
    throw new SsoConfigError('A sign-in proxy needs TRUSTED_HEADER and TRUSTED_PROXY together.');
  // The trusted address must be the connection's own: a header could be sent by anybody.
  if (env.ADDRESS_HEADER)
    throw new SsoConfigError(
      'A sign-in proxy checks the address the connection comes from: unset ADDRESS_HEADER.'
    );
  if (!/^[A-Za-z0-9-]+$/.test(header))
    throw new SsoConfigError('TRUSTED_HEADER must be a header name, such as Remote-User.');
  const trusted = new BlockList();
  for (const entry of addresses
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)) {
    const [address, bits, extra] = entry.split('/');
    const family = isIP(address);
    const prefix = bits === undefined ? null : Number(bits);
    const max = family === 4 ? 32 : 128;
    if (
      !family ||
      extra !== undefined ||
      (prefix !== null && !(Number.isInteger(prefix) && prefix >= 0 && prefix <= max))
    )
      throw new SsoConfigError(`TRUSTED_PROXY: "${entry}" is not an IP address or CIDR range.`);
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (prefix === null) trusted.addAddress(address, type);
    else trusted.addSubnet(address, prefix, type);
  }
  return { header: header.toLowerCase(), trusted };
}

/** An IPv4 address that arrives as IPv6 (`::ffff:172.18.0.2`) is checked as IPv4. */
function plainAddress(address: string): { address: string; type: 'ipv4' | 'ipv6' } | null {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return { address: mapped[1], type: 'ipv4' };
  const family = isIP(address);
  return family ? { address, type: family === 4 ? 'ipv4' : 'ipv6' } : null;
}

/**
 * The name the sign-in proxy sends, or null: the header counts only on a request that comes straight
 * from one of the trusted addresses; from anywhere else anybody could send it.
 */
export function proxyUserOf(
  proxy: ProxyConfig | null,
  headers: Headers,
  clientAddress: string
): string | null {
  if (!proxy) return null;
  const from = plainAddress(clientAddress);
  if (!from || !proxy.trusted.check(from.address, from.type)) return null;
  const name = headers.get(proxy.header)?.trim();
  return name || null;
}

/**
 * The address users reach the app on, as the browser sees it: https only when the reverse proxy says
 * so (the Node server speaks http, and the URL SvelteKit gives assumes https when it is not told).
 */
export function publicOrigin(request: Request, url: URL): string {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host;
  return `${isHttps(request) ? 'https' : 'http'}://${host}`;
}

/**
 * The issuer the provider names in its settings, when it differs from the configured one only by a
 * trailing slash (Authentik's ends in "/", an address copied without it does not); otherwise null, and
 * the provider stays refused.
 */
export function issuerUpToSlash(configured: URL, named: unknown): URL | null {
  if (typeof named !== 'string' || !URL.canParse(named)) return null;
  const provider = new URL(named);
  const bare = (url: URL) => url.href.replace(/\/$/, '');
  return provider.href !== configured.href && bare(provider) === bare(configured) ? provider : null;
}

/** The identity an OpenID Connect provider signs in, as stored: its issuer and its subject. */
export const oidcIdentity = (issuer: string, subject: string) => `${issuer} ${subject}`;

export type Linked = { oidc: boolean; proxyUser: string | null };

export function linkedSignIns(db: Db, userId: string): Linked {
  const row = db
    .select({ oidc: user.oidcSubject, proxyUser: user.proxyUser })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  return { oidc: !!row?.oidc, proxyUser: row?.proxyUser ?? null };
}

/** The account that linked this OpenID Connect identity, or null. */
export function userByOidc(db: Db, identity: string): SignedInUser | null {
  return db.select(signedInColumns).from(user).where(eq(user.oidcSubject, identity)).get() ?? null;
}

/** The account that linked this proxy name (exactly as the proxy sends it), or null. */
export function userByProxyUser(db: Db, name: string): SignedInUser | null {
  return db.select(signedInColumns).from(user).where(eq(user.proxyUser, name)).get() ?? null;
}

/** Links (or with null, unlinks) the OpenID Connect identity that signs this account in. */
export function setOidcLink(db: Db, userId: string, identity: string | null, now: number): void {
  db.update(user).set({ oidcSubject: identity, updatedAt: now }).where(eq(user.id, userId)).run();
}

/** Links (or with null, unlinks) the proxy name that signs this account in. */
export function setProxyLink(db: Db, userId: string, name: string | null, now: number): void {
  db.update(user).set({ proxyUser: name, updatedAt: now }).where(eq(user.id, userId)).run();
}
