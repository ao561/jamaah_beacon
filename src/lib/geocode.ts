// Finding a place by name, address or postcode, with MapTiler's search. Each search is two
// requests: one for big places anywhere, and one for everything around the part of the map being
// looked at. With one alone, "leeds" typed in London finds a village in Kent.

import { MAPTILER_KEY } from './env';
import { distanceMeters } from './geo';
import type { Coords } from './types';


/** Shorter than this matches far too much to be useful. */
export const MIN_QUERY = 3;
const MAX_QUERY = 100;
const MAX_CITIES = 2;
const MAX_RESULTS = 7;
/** A loose match is only worth showing if it's around here. */
const LOOSE_MATCH_M = 100_000;

const AREAS = 'place,municipality,joint_municipality,joint_submunicipality,county,subregion,region';
const NEARBY = 'poi,address,postal_code,place,locality,neighbourhood,municipality,municipal_district,joint_municipality,joint_submunicipality,county';

export interface Place {
  id: string;
  name: string;
  /** The rest of its address, to tell places with the same name apart. */
  detail: string;
  coords: Coords;
  zoom: number;
}

/** The parts of a result that are used. */
export interface Feature {
  id: string;
  text: string;
  place_name: string;
  center: [lng: number, lat: number];
  place_type: string[];
  relevance: number;
  properties?: { place_designation?: string };
}

const zoomFor = ({ place_type: [type], properties }: Feature) =>
  type === 'poi' || type === 'address' || type === 'postal_code' ? 16 : properties?.place_designation === 'city' ? 13 : 14;

function toPlace(feature: Feature): Place {
  const { id, text, place_name, center } = feature;
  const detail = place_name.startsWith(text) ? place_name.slice(text.length).replace(/^[,\s]+/, '') : place_name;
  return { id, name: text, detail, coords: [center[1], center[0]], zoom: zoomFor(feature) };
}

/** Big places whose name was typed, then what's around here, without repeats. */
export function rankPlaces(query: string, cities: Feature[], around: Feature[], near: Coords): Place[] {
  const typed = query.trim().toLowerCase();
  const named = cities.filter(
    (f) => /^(city|town)$/.test(f.properties?.place_designation ?? '') && f.text.toLowerCase().includes(typed),
  );
  const relevant = around.filter(
    (f) => f.relevance >= 0.9 || (f.relevance >= 0.6 && distanceMeters(near, [f.center[1], f.center[0]]) < LOOSE_MATCH_M),
  );
  const seen = new Set<string>();
  return [...named.slice(0, MAX_CITIES), ...relevant]
    .filter((f) => {
      const repeat = seen.has(f.id) || seen.has(f.place_name);
      seen.add(f.id).add(f.place_name);
      return !repeat;
    })
    .slice(0, MAX_RESULTS)
    .map(toPlace);
}

async function lookUp(query: string, params: Record<string, string>, signal: AbortSignal): Promise<Feature[]> {
  const search = new URLSearchParams({ key: MAPTILER_KEY!, language: 'en', ...params });
  const response = await fetch(`https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json?${search}`, { signal });
  if (!response.ok) throw new Error(`Place search failed: ${response.status}`);
  return ((await response.json()) as { features: Feature[] }).features;
}

/** The searcher's area is only sent to the nearest ~10 km. */
export const roughly = ([lat, lng]: Coords) => `${lng.toFixed(1)},${lat.toFixed(1)}`;

export async function searchPlaces(typed: string, near: Coords, signal: AbortSignal): Promise<Place[]> {
  // A slash would change the address being asked for, and semicolons mean several searches at once.
  const query = typed.trim().replace(/[/;]/g, ' ').slice(0, MAX_QUERY);
  const [cities, around] = await Promise.all([
    lookUp(query, { limit: '3', types: AREAS }, signal),
    lookUp(query, { limit: '7', types: NEARBY, proximity: roughly(near) }, signal),
  ]);
  return rankPlaces(query, cities, around, near);
}
