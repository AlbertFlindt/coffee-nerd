import { defineEnvVars } from '@sveltejs/kit/env';
import { DEFAULT_DATABASE_PATH } from './lib/server/db/paths';

/** An optional setting: unset and empty both mean "not set". */
const optional = (value: string | undefined) => value?.trim() || undefined;

export const variables = defineEnvVars({
  DATABASE_PATH: {
    description: 'Path of the SQLite database file.',
    schema: (value) => value || DEFAULT_DATABASE_PATH
  },
  OIDC_ISSUER: {
    description:
      'Single sign-on: the OpenID Connect issuer URL (Pocket ID, Authelia, Authentik …).',
    schema: optional
  },
  OIDC_CLIENT_ID: { description: 'Single sign-on: the client ID.', schema: optional },
  OIDC_CLIENT_SECRET: { description: 'Single sign-on: the client secret.', schema: optional },
  OIDC_NAME: {
    description: 'Single sign-on: the name on the button, such as "Pocket ID".',
    schema: optional
  },
  BODY_SIZE_LIMIT: {
    description:
      'The largest request adapter-node takes, such as 16M (default 512K): also the largest import or backup to restore.',
    schema: optional
  },
  TRUSTED_HEADER: {
    description: 'Sign-in proxy: the header that names the signed-in user, such as Remote-User.',
    schema: optional
  },
  TRUSTED_PROXY: {
    description: 'Sign-in proxy: the addresses (IP or CIDR, comma-separated) allowed to send it.',
    schema: optional
  }
});
