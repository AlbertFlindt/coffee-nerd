import { describe, expect, it } from 'vitest';
import { MIN_PASSWORD_LENGTH } from './account';
import {
  ONE_TIME_PASSWORD_ALPHABET,
  ONE_TIME_PASSWORD_BITS,
  oneTimePassword
} from './one-time-password';

describe('one-time passwords', () => {
  it('reads as four groups of four letters and digits, none of them easy to mix up', () => {
    for (let i = 0; i < 200; i++) {
      const password = oneTimePassword();
      expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
      expect(password).not.toMatch(/[01ilo]/);
    }
    expect(ONE_TIME_PASSWORD_ALPHABET).toHaveLength(31);
  });

  it('is long enough for a password and has more than 75 bits of chance in it', () => {
    expect(oneTimePassword().length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
    expect(ONE_TIME_PASSWORD_BITS).toBeGreaterThan(75);
  });

  it('is different every time and uses every character of its alphabet', () => {
    const many = Array.from({ length: 500 }, oneTimePassword);
    expect(new Set(many).size).toBe(many.length);
    const seen = new Set(many.join('').replaceAll('-', ''));
    expect([...seen].sort().join('')).toBe([...ONE_TIME_PASSWORD_ALPHABET].sort().join(''));
  });
});
