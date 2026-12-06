import { describe, expect, it } from 'vitest';
import { parseBodySize } from './body-size';

describe('the largest request the server takes', () => {
  it('reads BODY_SIZE_LIMIT as adapter-node does, 512 KB when unset', () => {
    expect(parseBodySize(undefined)).toBe(512 * 1024);
    expect(parseBodySize('16M')).toBe(16 * 1024 * 1024);
    expect(parseBodySize('64k')).toBe(64 * 1024);
    expect(parseBodySize('1000')).toBe(1000);
    expect(parseBodySize('Infinity')).toBe(Infinity);
  });
});
