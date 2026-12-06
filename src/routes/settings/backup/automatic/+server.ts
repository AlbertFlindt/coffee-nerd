import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { requireAdministrator } from '#lib/server/auth/administrator.ts';
import { automaticBackupsFolder } from '#lib/server/backups/automatic.ts';
import { openBackup } from '#lib/server/backups/files.ts';
import type { RequestHandler } from './$types';

// Download an automatic backup (Administration › Backup › Automatic backups). Like "Download backup" it
// holds every account's journal and password hash: the administrator only (403 for anyone else). Only a
// file in the backups folder with an automatic backup's own name is sent (404 for any other name), read
// as it is from disk, never into memory whole.
export const POST: RequestHandler = async ({ locals, request }) => {
  requireAdministrator(
    locals.user,
    'Only the administrator can download the backup of this server.'
  );
  const name = String((await request.formData()).get('name') ?? '');
  const opened = await openBackup(automaticBackupsFolder(), name);
  if (!opened) error(404, 'This backup is no longer on the server.');
  const stream = opened.file.createReadStream({ autoClose: true });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
    headers: {
      'content-type': 'application/vnd.sqlite3',
      'content-length': String(opened.size),
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store'
    }
  });
};
