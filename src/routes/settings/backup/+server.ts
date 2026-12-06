import { exportFileName } from '#lib/domain/export.ts';
import { requireAdministrator } from '#lib/server/auth/administrator.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { backupDatabase } from '#lib/server/db/export.ts';
import { loadSettings } from '#lib/server/db/settings.ts';
import { download } from '#lib/server/download.ts';
import type { RequestHandler } from './$types';

// "Download backup" in Administration: the whole database as one file, without sign-ins. It holds every
// account's journal and password hash, so only the administrator gets it (403 for anyone else).
export const POST: RequestHandler = ({ locals }) => {
  const admin = requireAdministrator(
    locals.user,
    'Only the administrator can download the backup of this server.'
  );
  const db = getDb();
  const { timeZone } = loadSettings(db, admin.id);
  return download(
    new Uint8Array(backupDatabase(db)),
    exportFileName('backup', Date.now(), timeZone),
    'application/vnd.sqlite3'
  );
};
