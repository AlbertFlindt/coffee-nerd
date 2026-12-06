// The OpenID Connect sign-in: the authorization code flow with PKCE, a state and a nonce, kept for ten
// minutes in a cookie only this server reads. The provider's settings are fetched once, when first
// needed, and fetched again after a failure.
import type { Cookies } from '@sveltejs/kit';
import * as client from 'openid-client';
import { z } from 'zod';
import { isHttps } from './csrf';
import { issuerUpToSlash, oidcIdentity, type OidcConfig } from './single-sign-on';

export const OIDC_COOKIE = 'oidc';
export const CALLBACK_PATH = '/login/oidc/callback';

/** Why a sign-in did not finish, as the sign-in page and Settings name it. */
export type OidcPurpose = 'sign-in' | 'link';

const pendingSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  purpose: z.enum(['sign-in', 'link'])
});

let discovered: { key: OidcConfig; config: Promise<client.Configuration> } | null = null;

function discover(oidc: OidcConfig, issuer: URL): Promise<client.Configuration> {
  return client.discovery(
    issuer,
    oidc.clientId,
    undefined,
    client.ClientSecretBasic(oidc.clientSecret),
    // A provider on the home network may speak plain http; https stays required otherwise.
    issuer.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : undefined
  );
}

function configuration(oidc: OidcConfig): Promise<client.Configuration> {
  if (discovered?.key !== oidc) {
    const config = discover(oidc, oidc.issuer)
      .catch((problem) => {
        // The provider names itself with or without a trailing slash where the setting differs: use
        // its own form, which its ID tokens carry. Any other difference stays an error.
        const named = issuerUpToSlash(oidc.issuer, problem?.cause?.body?.issuer);
        if (problem?.code !== 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED' || !named) throw problem;
        return discover(oidc, named);
      })
      .catch((problem) => {
        discovered = null;
        throw problem;
      });
    discovered = { key: oidc, config };
  }
  return discovered.config;
}

/** Starts a sign-in (or linking) at the provider: returns where to send the browser. */
export async function startOidc(
  oidc: OidcConfig,
  cookies: Cookies,
  request: Request,
  origin: string,
  purpose: OidcPurpose
): Promise<URL> {
  const config = await configuration(oidc);
  const verifier = client.randomPKCECodeVerifier();
  const pending = {
    state: client.randomState(),
    nonce: client.randomNonce(),
    verifier,
    purpose
  };
  cookies.set(OIDC_COOKIE, JSON.stringify(pending), {
    path: CALLBACK_PATH,
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps(request),
    maxAge: 600
  });
  return client.buildAuthorizationUrl(config, {
    redirect_uri: origin + CALLBACK_PATH,
    scope: 'openid',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256'
  });
}

export type OidcResult =
  /** `name`: what the provider calls the person, for an account single sign-on makes. */
  | { outcome: 'identified'; identity: string; name: string; purpose: OidcPurpose }
  | { outcome: 'failed'; purpose: OidcPurpose }
  /** This browser started no sign-in, or it was used already (the Back button, a reload). */
  | { outcome: 'not-started' };

/**
 * Finishes at the callback: checks the answer against the cookie, trades the code for the ID token and
 * returns the identity it names with the purpose it was started for. The cookie is used once.
 */
export async function finishOidc(
  oidc: OidcConfig,
  cookies: Cookies,
  request: Request,
  callbackUrl: URL
): Promise<OidcResult> {
  const raw = cookies.get(OIDC_COOKIE);
  cookies.delete(OIDC_COOKIE, { path: CALLBACK_PATH, secure: isHttps(request) });
  if (!raw) return { outcome: 'not-started' };
  let pending: z.infer<typeof pendingSchema>;
  try {
    pending = pendingSchema.parse(JSON.parse(raw));
  } catch {
    return { outcome: 'not-started' };
  }
  try {
    const config = await configuration(oidc);
    const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true
    });
    const claims = tokens.claims();
    if (!claims) return { outcome: 'failed', purpose: pending.purpose };
    return {
      outcome: 'identified',
      identity: oidcIdentity(claims.iss, claims.sub),
      name: claimName(claims.preferred_username) ?? claimName(claims.name) ?? '',
      purpose: pending.purpose
    };
  } catch (problem) {
    console.error('Single sign-on did not finish', problem);
    return { outcome: 'failed', purpose: pending.purpose };
  }
}

const claimName = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
