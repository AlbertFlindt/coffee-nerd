# Back up and restore

[← Documentation](README.md)

## Back up

**Download a backup** in the app: Settings › **Administration** › **Download backup** saves the
whole database as one file, `coffee-nerd-backup-<date>.db`. Only the administrator (the first
account) has it. Keep it somewhere private: it holds every account's journal, including the
password hashes.

**Automatic backups:** every night at 03:00 (the administrator's time zone) the server also writes a
backup into `/data/backups` and keeps the last 7, as `coffee-nerd-automatic-backup-<date>.db`. They
are listed in Settings › **Administration** › **Automatic backups**, each to download or restore.

- Keep `/data` on a volume (the compose file in the [README](../README.md#installation) mounts
  `data:/data`).
- The backups live on that same volume, so a lost disk takes them too. Copy them somewhere else as
  well, for example from a nightly job on another machine:
  `docker compose cp coffee-nerd:/data/backups ./coffee-nerd-backups`.
- If a backup fails (a full disk), Administration says so.

## Export your own journal

Everyone, not only the administrator, can export their own journal in Settings:

- **Export shots:** a CSV for spreadsheets.
- **Export everything:** your whole journal as one JSON file, to keep or to move.

## Move to a new server

Without a terminal: Settings › **Export everything** on the old server. On the new one, choose
**Move my journal** when you create your account, and pick that file.

An account made with a new journal can still import under Settings › **Import everything** until
you add anything to it.

## Restore in the app

Settings › **Administration** › **Restore a backup**, or **Restore backup** on "Create your
account" of a new server.

1. The file is checked first. A damaged file, another file, a backup changed by another program or
   one from a newer Coffee Nerd is refused, and nothing changes.
2. The data on the server now is kept in `/data` as `coffee-nerd-before-restore-<date>.db`, and
   every device is signed out.
3. Sign in with an account from the backup.

The Docker image takes backups up to 16 MB (`BODY_SIZE_LIMIT`, about 20,000 shots); `node build`
alone takes 512 KB unless it is set. Delete the kept copies from `/data` when you no longer need
them: like a backup, they hold every journal.

## Restore on the server

When the backup is larger than that, or the app does not start. It replaces all data in the app with
the backup.

1. Stop the app: `docker compose stop`.
2. Put the backup file in a folder on the server, open a terminal there and run, with your file's
   name:

   ```sh
   docker run --rm -v coffee-nerd_data:/data -v "$PWD":/backup debian:bookworm-slim sh -c \
     'rm -f /data/coffee-nerd.db-wal /data/coffee-nerd.db-shm &&
      cp /backup/coffee-nerd-backup-2026-10-30.db /data/coffee-nerd.db &&
      chown 1000:1000 /data/coffee-nerd.db'
   ```

   Removing the `-wal` and `-shm` files matters: they belong to the old database.

3. Start the app again: `docker compose start`. A backup from an older version is brought up to date
   when the app starts. Every device signs in again.
