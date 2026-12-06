import type { Cookies } from '@sveltejs/kit';
import * as client from 'openid-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startOidc } from './oidc';
import type { OidcConfig } from './single-sign-on';

vi.mock('openid-client', async (actual) => ({
  ...(await actual<typeof import('openid-client')>()),
  discovery: vi.fn()
}));
const discovery = vi.mocked(client.discovery);

const SLASHED = 'https://auth.home.example/application/o/coffee-nerd/';

/** What openid-client throws when the provider names another issuer than the one set up. */
const issuerMismatch = (issuer: string, code = 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED') =>
  new client.ClientError('discovered metadata issuer does not match the expected issuer', {
    code,
    cause: { expected: 'set up', body: { issuer }, attribute: 'issuer' }
    // Its constructor takes the code with the cause; the published types leave the code out.
  } as ErrorOptions);

const provider = (issuer: string) =>
  new client.Configuration(
    { issuer, authorization_endpoint: `${issuer}authorize`, token_endpoint: `${issuer}token` },
    'coffee-nerd'
  );

// A fresh settings object per test, so nothing discovered before is reused.
const settings = (issuer: string): OidcConfig => ({
  issuer: new URL(issuer),
  clientId: 'coffee-nerd',
  clientSecret: 'not-a-real-secret',
  name: 'Authentik'
});

const start = (oidc: OidcConfig) =>
  startOidc(
    oidc,
    { set: vi.fn() } as unknown as Cookies,
    new Request('https://coffee.home.example/login'),
    'https://coffee.home.example',
    'sign-in'
  );

describe('finding the provider', () => {
  beforeEach(() => discovery.mockReset());

  it('an issuer set without the slash the provider uses is found again with the provider’s own form', async () => {
    discovery
      .mockRejectedValueOnce(issuerMismatch(SLASHED))
      .mockResolvedValueOnce(provider(SLASHED));
    const to = await start(settings('https://auth.home.example/application/o/coffee-nerd'));
    expect(to.href.startsWith(`${SLASHED}authorize?`)).toBe(true);
    expect(discovery).toHaveBeenCalledTimes(2);
    expect(discovery.mock.calls[1][0].href).toBe(SLASHED);
  });

  it('a provider that names a different issuer is refused without a second try', async () => {
    discovery.mockRejectedValueOnce(
      issuerMismatch('https://auth.home.example/application/o/other/')
    );
    await expect(
      start(settings('https://auth.home.example/application/o/coffee-nerd'))
    ).rejects.toThrow('issuer does not match');
    expect(discovery).toHaveBeenCalledTimes(1);
  });

  it('another failure is not retried, even with an issuer that differs only by the slash', async () => {
    discovery.mockRejectedValueOnce(issuerMismatch(SLASHED, 'OAUTH_RESPONSE_IS_NOT_JSON'));
    await expect(
      start(settings('https://auth.home.example/application/o/coffee-nerd'))
    ).rejects.toThrow();
    expect(discovery).toHaveBeenCalledTimes(1);
  });
});
