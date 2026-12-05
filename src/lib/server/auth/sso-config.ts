// This server's single sign-on settings, read from the environment once.
import {
  OIDC_CLIENT_ID,
  OIDC_CLIENT_SECRET,
  OIDC_ISSUER,
  OIDC_NAME,
  TRUSTED_HEADER,
  TRUSTED_PROXY
} from '$app/env/private';
import { readSsoConfig, type SsoConfig } from './single-sign-on';

let config: SsoConfig | null = null;

export function ssoConfig(): SsoConfig {
  config ??= readSsoConfig({
    OIDC_ISSUER,
    OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET,
    OIDC_NAME,
    TRUSTED_HEADER,
    TRUSTED_PROXY,
    ADDRESS_HEADER: process.env.ADDRESS_HEADER
  });
  return config;
}
