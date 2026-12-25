import { describe, expect, it } from 'vitest';
import { isGuess, isRough } from './pin';

describe('isGuess', () => {
  it('is one when nobody has said where', () => {
    expect(isGuess('map', null)).toBe(true);
    expect(isGuess('area', 10)).toBe(true);
  });

  it('is one when the phone only shares roughly where it is', () => {
    expect(isGuess('gps', 3000)).toBe(true);
    expect(isGuess('gps', 80)).toBe(false);
    expect(isGuess('gps', null)).toBe(false);
  });

  it("isn't one once they've placed it, however poor the signal", () => {
    for (const source of ['adjusted', 'saved', 'existing', 'manual', 'place'] as const) expect(isGuess(source, 3000)).toBe(false);
  });
});

it('points out a rough fix', () => {
  expect([null, 20, 80, 3000].map(isRough)).toEqual([false, false, true, true]);
});
