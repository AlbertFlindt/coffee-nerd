// Sets a new password for an account, signs out its devices and revokes its API token: the
// administrator's, or the account named after the script (ignoring case).
// On the server: docker compose exec coffee-nerd node scripts/reset-password.mjs [name]
// Locally: DATABASE_PATH=./data/coffee-nerd.db node scripts/reset-password.mjs [name]
// Reads the new password twice: hidden at a terminal, or as two lines on standard input.
import { createInterface } from 'node:readline';
import Database from 'better-sqlite3';
import { accountName, accountNameKey } from '../src/lib/server/auth/account-name.js';
import { hashPassword } from '../src/lib/server/auth/password.js';
import { setUpConnection } from '../src/lib/server/db/sqlite.js';

const MIN_LENGTH = 8;
const path = process.env.DATABASE_PATH || './data/coffee-nerd.db';

/** At a terminal: asks for one line without showing what is typed. */
function askHidden(rl, question) {
  return new Promise((resolve) => {
    rl.output.write(question);
    rl._writeToOutput = () => {};
    rl.question('', (answer) => {
      delete rl._writeToOutput;
      rl.output.write('\n');
      resolve(answer);
    });
  });
}

/** The new password twice: hidden prompts at a terminal, otherwise the first two lines of input. */
async function readPasswords(name) {
  if (!process.stdin.isTTY) {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    const [first = '', second = ''] = text.split(/\r?\n/);
    return [first, second];
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const first = await askHidden(rl, `New password for ${name}: `);
  const second = await askHidden(rl, 'Same password again: ');
  rl.close();
  return [first, second];
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const db = new Database(path, { fileMustExist: true });
// Waits for the app's writes rather than failing while it runs (sqlite.js).
setUpConnection(db);
// The administrator first (the oldest, should there be several), then the other accounts, oldest first.
const users = db.prepare('select id, name from user order by is_admin desc, created_at, id').all();
if (users.length === 0) fail('There is no account yet. Open the app to create it.');
const accounts = `Accounts: ${users.map((u) => u.name).join(', ')}.`;
// Without a name, the administrator. A name that is empty or only spaces is a mistake (an unset shell
// variable, say), not a request for the administrator.
const named = process.argv.length > 2;
if (named && !accountName(process.argv[2]))
  fail(`Name the account, or leave the name out for the administrator. ${accounts}`);
// Matched as the app matches names: NFC, ignoring surrounding spaces and case (account-name.js).
const wanted = named ? accountNameKey(process.argv[2]) : null;
const account = wanted ? users.find((u) => accountNameKey(u.name) === wanted) : users[0];
if (!account) fail(`No account is named ${accountName(process.argv[2])}. ${accounts}`);

const [password, repeat] = await readPasswords(account.name);

if (password.length < MIN_LENGTH) fail(`Use a password of at least ${MIN_LENGTH} characters.`);
if (password !== repeat) fail('The two passwords are not the same. Nothing was changed.');

const hash = await hashPassword(password);
const now = Date.now();
let turnedOn = false;
db.transaction(() => {
  // Typed here by the account's owner (or for them), so it is not a one-time password.
  db.prepare(
    'update user set password_hash = ?, must_change_password = 0, updated_at = ? where id = ?'
  ).run(hash, now, account.id);
  db.prepare('delete from session where user_id = ?').run(account.id);
  // Its API token too: it could read the journal. The table is there once the app has started 2.2.0.
  if (db.prepare("select 1 from sqlite_master where name = 'api_token'").get())
    db.prepare('delete from api_token where user_id = ?').run(account.id);
  // The emergency way in: password sign-in, if the administrator turned it off, is on again
  // (docs/SPEC.md §3, `server_settings`). The table is there once the app has started this version.
  if (db.prepare("select 1 from sqlite_master where name = 'server_settings'").get())
    turnedOn =
      db
        .prepare(
          'update server_settings set password_sign_in = 1, updated_at = ? where password_sign_in = 0'
        )
        .run(now).changes > 0;
})();
console.log(
  `Password changed for ${account.name}. Every device of ${account.name} is signed out, and its API token no longer works.`
);
if (turnedOn) console.log('Password sign-in was off and is on again.');
