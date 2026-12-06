// One-time passwords: what the administrator hands over for a new account (docs/SPEC.md §3, `user`).
// Readable aloud and easy to type on a phone: lowercase letters and digits without 0, 1, i, l and o,
// in four groups of four. 16 characters from 31 are about 79 bits, drawn with crypto.randomInt
// (unbiased). It is stored hashed like any password, and the account must choose its own after
// signing in with it.
import { randomInt } from 'node:crypto';

export const ONE_TIME_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const GROUPS = 4;
const GROUP_LENGTH = 4;
export const ONE_TIME_PASSWORD_BITS =
  GROUPS * GROUP_LENGTH * Math.log2(ONE_TIME_PASSWORD_ALPHABET.length);

export function oneTimePassword(): string {
  const group = () =>
    Array.from(
      { length: GROUP_LENGTH },
      () => ONE_TIME_PASSWORD_ALPHABET[randomInt(ONE_TIME_PASSWORD_ALPHABET.length)]
    ).join('');
  return Array.from({ length: GROUPS }, group).join('-');
}
