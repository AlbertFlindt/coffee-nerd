import { listAccounts, requireAdministrator } from '#lib/server/auth/administrator.ts';
import { getDb } from '#lib/server/db/connection.ts';
import type { PageServerLoad } from './$types';

// Administration, under Settings: for the administrator only (403 for any other account). For now the
// accounts on the server; adding accounts, sign-in options and backups come here too.
export const load: PageServerLoad = ({ locals }) => {
  const admin = requireAdministrator(locals.user);
  return {
    accounts: listAccounts(getDb()).map(({ id, name, isAdmin }) => ({
      id,
      name,
      isAdmin,
      you: id === admin.id
    }))
  };
};
