// How every connection to the database file is set up: the app's, migrations, seeding and
// scripts/reset-password.mjs. Plain JavaScript so that the reset script can use it on the server
// without a build step (copied into the Docker image).
//
// WAL lets readers go on while one connection writes. Only one connection writes at a time, so a
// second writer (the reset script while the app runs, say) waits up to BUSY_TIMEOUT for the lock
// instead of failing at once with SQLITE_BUSY. The app itself has one connection; requests take
// turns on it, each transaction running to its end before the next begins.

/** Milliseconds a connection waits for another's write to finish before giving up. */
export const BUSY_TIMEOUT = 5000;

/**
 * Sets up a better-sqlite3 connection: the wait first, as switching to WAL may itself wait.
 * @param {import('better-sqlite3').Database} client
 */
export function setUpConnection(client) {
  client.pragma(`busy_timeout = ${BUSY_TIMEOUT}`);
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
}
