import { describe, expect, it } from 'vitest';
import { isLibraryPage, originOf } from './origin';

describe('originOf', () => {
  it('"+" pressed on the Journal returns to the Journal', () => {
    expect(originOf('journal')).toBe('journal');
  });

  it('"+" pressed on a Library page returns to that page', () => {
    expect(originOf('/library')).toBe('/library');
    expect(originOf('/library/beans')).toBe('/library/beans');
    expect(originOf('/library/beans/0193f3c2-7b1a-7000-8000-000000000001')).toBe(
      '/library/beans/0193f3c2-7b1a-7000-8000-000000000001'
    );
  });

  it('anything else returns to Home', () => {
    expect(originOf(null)).toBe('home');
    expect(originOf('')).toBe('home');
    expect(originOf('/elsewhere')).toBe('home');
    expect(originOf('/library-other')).toBe('home');
    expect(originOf('//evil.example/library')).toBe('home');
    expect(originOf('/library/../logout')).toBe('home');
    expect(originOf('/library?x=1')).toBe('home');
  });
});

describe('isLibraryPage', () => {
  it('names a Library page apart from Home and the Journal', () => {
    expect(isLibraryPage('/library/gear')).toBe(true);
    expect(isLibraryPage('home')).toBe(false);
    expect(isLibraryPage('journal')).toBe(false);
  });
});
