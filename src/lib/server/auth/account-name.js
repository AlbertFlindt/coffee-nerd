// Account names (docs/SPEC.md §3, `user`). Plain JavaScript so that scripts/reset-password.mjs can use
// it on the server without a build step.
// Every name that comes in (adding an account, signing in, the reset script) is read the same way:
// Unicode NFC, so "é" typed as one character or as "e" and an accent is one name, and without
// surrounding spaces. Names are unique ignoring case: `user.name_key` holds the key below, with a
// unique index, so the database refuses a second "bea" even if two requests race.

/**
 * A name as it is stored and shown: NFC, without surrounding spaces.
 * @param {string} name
 * @returns {string}
 */
export function accountName(name) {
  return name.normalize('NFC').trim();
}

/**
 * The key two names share when they are the same name ignoring case: "Åse", " åse " and "Åse".
 * @param {string} name
 * @returns {string}
 */
export function accountNameKey(name) {
  return accountName(name).toLowerCase().normalize('NFC');
}
