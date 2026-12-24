import { describe, expect, it } from 'vitest';
import { clean, webLink } from './mosques-clean.mjs';

const node = (id, lat, lon, tags = {}) => ({ type: 'node', id, lat, lon, tags });

describe('clean', () => {
  it('merges one mosque mapped as both a point and a building', () => {
    const building = { type: 'way', id: 2, center: { lat: 51.50001, lon: -0.1 }, tags: { name: 'Noor Masjid', website: 'https://noor.example.org' } };
    const list = clean([node(1, 51.5, -0.1, { name: 'Noor Mosque', phone: '020 7946 0000' }), building]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ website: 'https://noor.example.org/', phone: '020 7946 0000' });
  });

  it('keeps neighbours with different names, and the same name further away', () => {
    expect(clean([node(1, 51.5, -0.1, { name: 'Noor Mosque' }), node(2, 51.5001, -0.1, { name: 'Bilal Mosque' })])).toHaveLength(2);
    expect(clean([node(1, 51.5, -0.1, { name: 'Noor Mosque' }), node(2, 51.51, -0.1, { name: 'Noor Mosque' })])).toHaveLength(2);
    // Nothing distinctive in either name.
    expect(clean([node(1, 51.5, -0.1, { name: 'Central Mosque' }), node(2, 51.5001, -0.1, { name: 'Islamic Centre' })])).toHaveLength(2);
  });

  it('leaves out closed and private ones', () => {
    expect(clean([node(1, 51.5, -0.1, { disused: 'yes' }), node(2, 52, -0.1, { access: 'private' })])).toEqual([]);
  });

  it("says nothing about what isn't recorded", () => {
    expect(clean([node(1, 51.5, -0.1)])[0]).toMatchObject({ name: null, address: null, website: null, women: null });
  });
});

it('only lets ordinary web links through', () => {
  expect(webLink('example.org/times')).toBe('https://example.org/times');
  expect(webLink('http://a.org; http://b.org')).toBe('http://a.org/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://user:pw@example.org', 'none', '', undefined]) expect(webLink(bad)).toBeNull();
});
