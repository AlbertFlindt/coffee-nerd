import { listAccounts, requireAdministrator } from '#lib/server/auth/administrator.ts';
import { getDb } from '#lib/server/db/connection.ts';
import type { PageServerLoad } from './$types';

// Administration, under Settings: for the administrator only (403 for any other account). The accounts on
// the server and "Download backup" (/settings/backup, checked there too); adding accounts and sign-in
// options come here as well.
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
