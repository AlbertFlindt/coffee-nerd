// The server's one AutomaticBackups (scheduler.ts), on the app's database and the backups folder
// beside it. hooks.server.ts starts it when the server starts; Vitest and the build never do.
import { DATABASE_PATH } from '$app/env/private';
import { getDb } from '../db/connection';
import { backupsFolder } from './files';
import { AutomaticBackups, systemClock } from './scheduler';

export const automaticBackupsFolder = () => backupsFolder(DATABASE_PATH);

export const automaticBackups = new AutomaticBackups({
  clock: systemClock,
  db: getDb,
  folder: automaticBackupsFolder()
});
