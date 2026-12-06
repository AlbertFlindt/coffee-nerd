// Settings for the whole server, changed by the administrator in Administration › Sign-in
// (docs/SPEC.md §3, `server_settings`): whether passwords sign in, and whether single sign-on makes an
// account for an identity nobody linked. Password sign-in is never the last way in: it can only be
// turned off while single sign-on can sign the administrator in, and it counts as on whenever that is
// no longer so (the server started without single sign-on, or the administrator's link is gone).
import { eq } from 'drizzle-orm';
import type { Queryable } from '../db/client';
import { serverSettings, user } from '../db/schema';
import { AccountError } from './account';
import type { SsoConfig } from './single-sign-on';

export type StoredServerSettings = { passwordSignIn: boolean; ssoMakesAccounts: boolean };

/** The one row, as stored (migration 0012 makes it). */
export function storedServerSettings(db: Queryable): StoredServerSettings {
  const row = db
    .select({
      passwordSignIn: serverSettings.passwordSignIn,
      ssoMakesAccounts: serverSettings.ssoMakesAccounts
    })
    .from(serverSettings)
    .where(eq(serverSettings.id, 1))
    .get();
  return row ?? { passwordSignIn: true, ssoMakesAccounts: false };
}

export const hasSso = (sso: SsoConfig) => !!(sso.oidc || sso.proxy);

/** The issuer as written in a linked identity or in OIDC_ISSUER, without a trailing slash. */
const plainIssuer = (issuer: string) => issuer.replace(/\/+$/, '');

/**
 * Whether a single sign-on method this server has can sign this account in: an OpenID Connect
 * identity from the configured issuer, or a proxy name while a sign-in proxy is set up.
 */
export function canSignInWithSso(
  link: { oidcSubject: string | null; proxyUser: string | null },
  sso: SsoConfig
): boolean {
  if (sso.proxy && link.proxyUser) return true;
  if (!sso.oidc || !link.oidcSubject) return false;
  const issuer = link.oidcSubject.slice(0, link.oidcSubject.indexOf(' '));
  return plainIssuer(issuer) === plainIssuer(sso.oidc.issuer.href);
}

/** Whether some administrator can sign in with single sign-on as the server is set up now. */
function administratorHasSso(db: Queryable, sso: SsoConfig): boolean {
  return db
    .select({ oidcSubject: user.oidcSubject, proxyUser: user.proxyUser })
    .from(user)
    .where(eq(user.isAdmin, true))
    .all()
    .some((link) => canSignInWithSso(link, sso));
}

/**
 * Whether passwords sign in right now: as stored, except that it is on whenever turning it off would
 * leave no administrator a way in (no single sign-on on this start, or no administrator linked to it).
 */
export function passwordSignInOn(db: Queryable, sso: SsoConfig): boolean {
  if (storedServerSettings(db).passwordSignIn) return true;
  return !hasSso(sso) || !administratorHasSso(db, sso);
}

/** Whether single sign-on makes an account for an identity nobody linked (off without single sign-on). */
export function ssoMakesAccounts(db: Queryable, sso: SsoConfig): boolean {
  return hasSso(sso) && storedServerSettings(db).ssoMakesAccounts;
}

/** Whether the administrator `adminId` may turn password sign-in off: their own account has single sign-on. */
export function mayTurnPasswordsOff(db: Queryable, sso: SsoConfig, adminId: string): boolean {
  const link = db
    .select({ oidcSubject: user.oidcSubject, proxyUser: user.proxyUser, isAdmin: user.isAdmin })
    .from(user)
    .where(eq(user.id, adminId))
    .get();
  return !!link?.isAdmin && canSignInWithSso(link, sso);
}

/** "Sign in with a password". Turning it off needs the administrator's own single sign-on link. */
export function setPasswordSignIn(
  db: Queryable,
  sso: SsoConfig,
  adminId: string,
  on: boolean,
  now: number
): void {
  if (!on && !hasSso(sso))
    throw new AccountError('Password sign-in stays on while the server has no single sign-on.');
  if (!on && !mayTurnPasswordsOff(db, sso, adminId))
    throw new AccountError(
      'Link single sign-on to your own account in Settings first, so you can still sign in.'
    );
  db.update(serverSettings)
    .set({ passwordSignIn: on, updatedAt: now })
    .where(eq(serverSettings.id, 1))
    .run();
}

/** "Single sign-on makes accounts". */
export function setSsoMakesAccounts(db: Queryable, sso: SsoConfig, on: boolean, now: number): void {
  if (on && !hasSso(sso)) throw new AccountError('The server has no single sign-on.');
  db.update(serverSettings)
    .set({ ssoMakesAccounts: on, updatedAt: now })
    .where(eq(serverSettings.id, 1))
    .run();
}

/**
 * Whether this account may unlink a single sign-on method: not while password sign-in is off and it
 * would be left with no way to sign in.
 */
export function mayUnlink(
  db: Queryable,
  sso: SsoConfig,
  userId: string,
  method: 'oidc' | 'proxy'
): boolean {
  if (passwordSignInOn(db, sso)) return true;
  const link = db
    .select({ oidcSubject: user.oidcSubject, proxyUser: user.proxyUser })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!link) return true;
  const after = method === 'oidc' ? { ...link, oidcSubject: null } : { ...link, proxyUser: null };
  return canSignInWithSso(after, sso);
}
