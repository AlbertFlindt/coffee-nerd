import { describe, expect, it } from 'vitest';
import { accountName, accountNameKey } from './account-name.js';

describe('account names', () => {
  it('a name is stored in NFC without surrounding spaces', () => {
    expect(accountName('  Bea ')).toBe('Bea');
    expect(accountName('Åse')).toBe('Åse');
  });

  it('names that differ only in case, spaces or how an accent is typed share one key', () => {
    const key = accountNameKey('Åse');
    expect(accountNameKey(' åse ')).toBe(key);
    expect(accountNameKey('Åse')).toBe(key);
    expect(accountNameKey('åSE')).toBe(key);
    expect(accountNameKey('Bea')).not.toBe(key);
  });
});
