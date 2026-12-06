import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/client';
import { createAccount } from './account';
import {
  issuerUpToSlash,
  linkedSignIns,
  oidcIdentity,
  proxyUserOf,
  publicOrigin,
  readSsoConfig,
  setOidcLink,
  setProxyLink,
  SsoConfigError,
  userByOidc,
  userByProxyUser
} from './single-sign-on';

const OIDC = {
  OIDC_ISSUER: 'https://id.home.example',
  OIDC_CLIENT_ID: 'coffee-nerd',
  OIDC_CLIENT_SECRET: 'not-a-real-secret'
};
const PROXY = { TRUSTED_HEADER: 'Remote-User', TRUSTED_PROXY: '172.18.0.0/16, 10.0.0.5, fd00::1' };

describe('the issuer the provider names', () => {
  it("Authentik's issuer ends in a slash; an address copied without it still finds the provider", () => {
    const configured = new URL('https://auth.home.example/application/o/coffee-nerd');
    const named = 'https://auth.home.example/application/o/coffee-nerd/';
    expect(issuerUpToSlash(configured, named)?.href).toBe(named);
  });

  it('an address with a slash the provider does not use finds it too', () => {
    const configured = new URL('https://sso.home.example/realms/home/');
    expect(issuerUpToSlash(configured, 'https://sso.home.example/realms/home')?.href).toBe(
      'https://sso.home.example/realms/home'
    );
  });

  it('a different issuer is still refused', () => {
    const configured = new URL('https://auth.home.example/application/o/coffee-nerd/');
    expect(issuerUpToSlash(configured, 'https://auth.home.example/application/o/other/')).toBe(
      null
    );
    expect(issuerUpToSlash(configured, 'https://evil.example/application/o/coffee-nerd')).toBe(
      null
    );
    expect(issuerUpToSlash(configured, undefined)).toBe(null);
    expect(issuerUpToSlash(configured, 'not a url')).toBe(null);
  });
});

describe('single sign-on settings', () => {
  it('with no single sign-on variables, only the password signs in', () => {
    expect(readSsoConfig({})).toEqual({ oidc: null, proxy: null });
  });

  it('OpenID Connect is on with issuer, client and secret, named "single sign-on" unless named', () => {
    expect(readSsoConfig(OIDC).oidc).toMatchObject({
      clientId: 'coffee-nerd',
      name: 'single sign-on'
    });
    expect(readSsoConfig({ ...OIDC, OIDC_NAME: 'Pocket ID' }).oidc?.name).toBe('Pocket ID');
  });

  it('half the OpenID Connect variables stop the server instead of quietly doing nothing', () => {
    expect(() => readSsoConfig({ OIDC_ISSUER: OIDC.OIDC_ISSUER })).toThrow(SsoConfigError);
    expect(() => readSsoConfig({ ...OIDC, OIDC_ISSUER: 'id.home.example' })).toThrow(
      SsoConfigError
    );
    expect(() => readSsoConfig({ ...OIDC, OIDC_ISSUER: 'ftp://id.home.example' })).toThrow(
      SsoConfigError
    );
  });

  it('a sign-in proxy needs both the header and the addresses it may come from', () => {
    expect(() => readSsoConfig({ TRUSTED_HEADER: 'Remote-User' })).toThrow(SsoConfigError);
    expect(() => readSsoConfig({ TRUSTED_PROXY: '10.0.0.5' })).toThrow(SsoConfigError);
    expect(readSsoConfig(PROXY).proxy?.header).toBe('remote-user');
  });

  it('a sign-in proxy with the client address read from a header is refused, as that can be forged', () => {
    expect(() => readSsoConfig({ ...PROXY, ADDRESS_HEADER: 'X-Real-IP' })).toThrow(
      'ADDRESS_HEADER'
    );
  });

  it('a proxy address that is not an IP or a CIDR range is refused, naming it', () => {
    for (const bad of ['proxy.local', '10.0.0.0/33', '10.0.0.0/8/1', '::1/129'])
      expect(() => readSsoConfig({ ...PROXY, TRUSTED_PROXY: bad })).toThrow(bad);
  });
});

describe('the sign-in proxy header', () => {
  const { proxy } = readSsoConfig(PROXY);
  const headers = new Headers({ 'Remote-User': 'albert' });

  it('counts from a trusted address, single or in a range', () => {
    expect(proxyUserOf(proxy, headers, '10.0.0.5')).toBe('albert');
    expect(proxyUserOf(proxy, headers, '172.18.4.2')).toBe('albert');
    expect(proxyUserOf(proxy, headers, 'fd00::1')).toBe('albert');
  });

  it('counts from a trusted IPv4 address that arrives written as IPv6', () => {
    expect(proxyUserOf(proxy, headers, '::ffff:172.18.0.2')).toBe('albert');
  });

  it('is ignored from any other address, where anybody could send it', () => {
    expect(proxyUserOf(proxy, headers, '10.0.0.6')).toBeNull();
    expect(proxyUserOf(proxy, headers, '192.168.1.20')).toBeNull();
    expect(proxyUserOf(proxy, headers, 'not an address')).toBeNull();
  });

  it('is ignored when the server has no sign-in proxy, or the header is missing or blank', () => {
    expect(proxyUserOf(null, headers, '10.0.0.5')).toBeNull();
    expect(proxyUserOf(proxy, new Headers(), '10.0.0.5')).toBeNull();
    expect(proxyUserOf(proxy, new Headers({ 'Remote-User': '  ' }), '10.0.0.5')).toBeNull();
  });
});

describe('the address the provider sends the browser back to', () => {
  it('is the address the browser used, https when the reverse proxy says so', () => {
    const behindProxy = new Request('http://coffee-nerd:3000/settings', {
      headers: {
        host: 'coffee-nerd:3000',
        'x-forwarded-host': 'coffee.home',
        'x-forwarded-proto': 'https'
      }
    });
    expect(publicOrigin(behindProxy, new URL(behindProxy.url))).toBe('https://coffee.home');
    const direct = new Request('http://192.168.1.10:3000/login', {
      headers: { host: '192.168.1.10:3000' }
    });
    expect(publicOrigin(direct, new URL(direct.url))).toBe('http://192.168.1.10:3000');
  });

  it('is plain http without the reverse proxy saying https, whatever the server assumed', () => {
    // adapter-node fills in https when it does not know the origin.
    const plain = new Request('https://192.168.1.10:3000/login', {
      headers: { host: '192.168.1.10:3000' }
    });
    expect(publicOrigin(plain, new URL(plain.url))).toBe('http://192.168.1.10:3000');
  });
});

describe('linked sign-ins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-sso-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const T0 = Date.UTC(2026, 11, 5, 9, 0);
  let db: Db;
  let userId: string;
  let counter = 0;
  beforeEach(async () => {
    db = openDatabase(join(dir, `sso-${counter++}.db`));
    userId = await createAccount(
      db,
      { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'Europe/Copenhagen' },
      T0
    );
  });

  it('a new account has nothing linked, so no provider identity or proxy name signs it in', () => {
    expect(linkedSignIns(db, userId)).toEqual({ oidc: false, proxyUser: null });
    expect(userByOidc(db, oidcIdentity('https://id.home.example', 'abc'))).toBeNull();
    expect(userByProxyUser(db, 'albert')).toBeNull();
  });

  it('a linked provider identity signs in the account; the same subject at another issuer does not', () => {
    setOidcLink(db, userId, oidcIdentity('https://id.home.example', 'abc'), T0);
    expect(userByOidc(db, oidcIdentity('https://id.home.example', 'abc'))).toEqual({
      id: userId,
      name: 'Albert',
      isAdmin: true,
      mustChangePassword: false
    });
    expect(userByOidc(db, oidcIdentity('https://other.example', 'abc'))).toBeNull();
    expect(linkedSignIns(db, userId).oidc).toBe(true);
  });

  it('a linked proxy name signs in the account only as sent exactly', () => {
    setProxyLink(db, userId, 'albert', T0);
    expect(userByProxyUser(db, 'albert')?.id).toBe(userId);
    expect(userByProxyUser(db, 'Albert')).toBeNull();
    expect(linkedSignIns(db, userId).proxyUser).toBe('albert');
  });

  it('unlinking stops either from signing in', () => {
    setOidcLink(db, userId, oidcIdentity('https://id.home.example', 'abc'), T0);
    setProxyLink(db, userId, 'albert', T0);
    setOidcLink(db, userId, null, T0);
    setProxyLink(db, userId, null, T0);
    expect(userByOidc(db, oidcIdentity('https://id.home.example', 'abc'))).toBeNull();
    expect(userByProxyUser(db, 'albert')).toBeNull();
  });
});
