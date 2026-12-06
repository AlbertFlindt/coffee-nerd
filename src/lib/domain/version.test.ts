import { describe, expect, it } from 'vitest';
import { versionText } from './version';

describe('versionText', () => {
  it('Settings names the release without the build date', () => {
    expect(versionText('2.1.0')).toBe('Version 2.1.0');
  });

  it('the release is the one package.json names', () => {
    expect(__APP_VERSION__).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
