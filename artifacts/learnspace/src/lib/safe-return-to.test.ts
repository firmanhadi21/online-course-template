import { describe, expect, it } from 'vitest';
import { getSafeReturnTo } from '@/lib/safe-return-to';

const ORIGIN = 'https://platform.example';

describe('safe auth return paths', () => {
  it('preserves internal paths with query strings and fragments', () => {
    expect(
      getSafeReturnTo(
        '?returnTo=%2Fcourse%2Fmapping%3Ftab%3Dlessons%23start',
        ORIGIN,
      ),
    ).toBe('/course/mapping?tab=lessons#start');
  });

  it.each([
    '?returnTo=https%3A%2F%2Fattacker.example',
    '?returnTo=%2F%2Fattacker.example',
    '?returnTo=%2F%5Cattacker.example',
    '?returnTo=%2F%255Cattacker.example',
  ])('rejects an external or ambiguous return target: %s', (search) => {
    expect(getSafeReturnTo(search, ORIGIN)).toBe('/learn');
  });
});