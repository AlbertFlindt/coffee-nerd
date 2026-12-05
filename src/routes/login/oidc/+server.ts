import { error, redirect } from '@sveltejs/kit';
import { startOidc } from '#lib/server/auth/oidc.ts';
import { publicOrigin } from '#lib/server/auth/single-sign-on.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import type { RequestHandler } from './$types';

// "Sign in with …" on the sign-in page: off to the provider (docs/SPEC.md §3, `user`).
export const GET: RequestHandler = async ({ locals, cookies, request, url }) => {
  const { oidc } = ssoConfig();
  if (!oidc) error(404);
  if (locals.user) redirect(303, '/');
  let to: URL;
  try {
    to = await startOidc(oidc, cookies, request, publicOrigin(request, url), 'sign-in');
  } catch (problem) {
    console.error('Single sign-on could not reach the provider', problem);
    redirect(303, '/login?problem=unreachable');
  }
  // Only to the provider's own authorization endpoint.
  redirect(303, to.href, { external: [to.origin] });
};
