// A small OpenID Connect provider for the single sign-on tests, standing in for Pocket ID, Authelia or
// Authentik: discovery, an authorize page where the test picks who signs in, the token endpoint with
// PKCE and client authentication, and RS256 ID tokens. Test use only; nothing in the app imports it.
// It copies quirks of the real providers: an issuer with a path and a trailing slash, as Authentik's
// (the app is set up without the slash), a secret with RFC 3986 characters, as Authelia generates, which
// client_secret_basic sends URL-encoded, and the audience as a list.
//   node tests/e2e/oidc-provider.mjs   (PORT, default 4300)
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 4300);
const BASE = '/application/o/coffee-nerd';
const ISSUER = `http://localhost:${PORT}${BASE}/`;
export const CLIENT_ID = 'coffee-nerd';
export const CLIENT_SECRET = 'test-only~secret.with-rfc3986_characters';
const PEOPLE = { albert: 'Albert', stranger: 'Someone else', nora: 'Nora' };

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig', alg: 'RS256' };
const codes = new Map();

const formEncode = (value) =>
  encodeURIComponent(value).replace(
    /[-_.!~*'()]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
const b64 = (value) => Buffer.from(value).toString('base64url');
function idToken(claims) {
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test' }));
  const body = b64(JSON.stringify(claims));
  const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey);
  return `${head}.${body}.${signature.toString('base64url')}`;
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readForm(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return new URLSearchParams(text);
}

createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const path = url.pathname.startsWith(`${BASE}/`) ? url.pathname.slice(BASE.length) : null;
  if (path === '/.well-known/openid-configuration')
    return send(res, 200, {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}authorize`,
      token_endpoint: `${ISSUER}token`,
      jwks_uri: `${ISSUER}jwks`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic']
    });
  if (path === '/jwks') return send(res, 200, { keys: [jwk] });

  // The sign-in page: one link per person; "as" picks who signs in.
  if (path === '/authorize') {
    const p = url.searchParams;
    if (p.get('client_id') !== CLIENT_ID || p.get('code_challenge_method') !== 'S256')
      return send(res, 400, 'bad request', 'text/plain');
    const as = p.get('as');
    if (!as) {
      const links = Object.entries(PEOPLE)
        .map(([id, name]) => {
          const next = new URL(url);
          next.searchParams.set('as', id);
          return `<p><a href="${next.pathname}${next.search}">Continue as ${name}</a></p>`;
        })
        .join('');
      return send(res, 200, `<!doctype html><title>Test provider</title>${links}`, 'text/html');
    }
    const code = randomBytes(16).toString('hex');
    codes.set(code, {
      sub: `${as}-subject`,
      name: PEOPLE[as] ?? as,
      nonce: p.get('nonce'),
      challenge: p.get('code_challenge'),
      redirect: p.get('redirect_uri')
    });
    const back = new URL(p.get('redirect_uri'));
    back.searchParams.set('code', code);
    back.searchParams.set('state', p.get('state') ?? '');
    back.searchParams.set('iss', ISSUER);
    res.writeHead(302, { location: back.href });
    return res.end();
  }

  if (path === '/token' && req.method === 'POST') {
    const form = await readForm(req);
    const basic = Buffer.from(
      (req.headers.authorization ?? '').replace(/^Basic /, ''),
      'base64'
    ).toString();
    // client_secret_basic form-encodes id and secret first (RFC 6749 §2.3.1), so the secret's
    // "-._~" arrive as %2D %2E %5F %7E: only that form is accepted, as Authelia decodes it.
    const [id, secret] = basic.split(':');
    if (id !== formEncode(CLIENT_ID) || secret !== formEncode(CLIENT_SECRET))
      return send(res, 401, { error: 'invalid_client' });
    const grant = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const verifier = form.get('code_verifier') ?? '';
    if (
      !grant ||
      grant.redirect !== form.get('redirect_uri') ||
      createHash('sha256').update(verifier).digest('base64url') !== grant.challenge
    )
      return send(res, 400, { error: 'invalid_grant' });
    const now = Math.floor(Date.now() / 1000);
    return send(res, 200, {
      access_token: randomBytes(16).toString('hex'),
      token_type: 'Bearer',
      expires_in: 300,
      id_token: idToken({
        iss: ISSUER,
        sub: grant.sub,
        // What the app names an account single sign-on makes.
        preferred_username: grant.name,
        aud: [CLIENT_ID],
        iat: now,
        exp: now + 300,
        nonce: grant.nonce
      })
    });
  }
  send(res, 404, 'not found', 'text/plain');
}).listen(PORT);
