import { describe, expect, it } from 'vitest';
import { rankPlaces, roughly, type Feature } from './geocode';
import type { Coords } from './types';

const LONDON: Coords = [51.5, -0.1];
const feature = (text: string, rest: string, center: [number, number], more: Partial<Feature> = {}): Feature => ({
  id: `${text}${rest}`,
  text,
  place_name: `${text}, ${rest}`,
  center,
  place_type: ['poi'],
  relevance: 1,
  ...more,
});
const city = (text: string, rest: string, center: [number, number]) =>
  feature(text, rest, center, { place_type: ['municipality'], properties: { place_designation: 'city' } });

const leeds = city('Leeds', 'United Kingdom', [-1.54, 53.8]);
const leedsStreet = feature('Leeds Street', 'Greater London', [-0.06, 51.61], { place_type: ['address'] });

describe('rankPlaces', () => {
  it('puts a city that was named ahead of streets nearby', () => {
    expect(rankPlaces('leeds', [leeds], [leedsStreet], LONDON).map((p) => p.name)).toEqual(['Leeds', 'Leeds Street']);
  });

  it("leaves out cities that weren't what was typed", () => {
    expect(rankPlaces('manch', [city('Joinville', 'Brazil', [-48.85, -26.3])], [], LONDON)).toEqual([]);
  });

  it('drops loose matches on the other side of the world, but keeps them nearby', () => {
    const far = feature('Biblioteca', 'Costa Rica', [-84, 9.9], { relevance: 0.7 });
    const close = feature('Library Street', 'Greater London', [-0.1, 51.5], { relevance: 0.7 });
    const poor = feature('E1', 'Greater London', [-0.06, 51.5], { relevance: 0.5 });
    expect(rankPlaces('soas library', [], [far, close, poor], LONDON).map((p) => p.name)).toEqual(['Library Street']);
  });

  it('shows each place once', () => {
    expect(rankPlaces('leeds', [leeds], [leeds, { ...leeds, id: 'other' }], LONDON)).toHaveLength(1);
  });

  it('splits the name from the rest, and puts latitude first', () => {
    expect(rankPlaces('leeds', [leeds], [], LONDON)[0]).toMatchObject({ name: 'Leeds', detail: 'United Kingdom', coords: [53.8, -1.54] });
  });
});

it('only says roughly where the map is', () => {
  expect(roughly([51.51234, -0.12789])).toBe('-0.1,51.5');
});
