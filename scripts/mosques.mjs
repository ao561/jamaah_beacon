// Refreshes src/data/mosques.json from OpenStreetMap: npm run mosques
// Run it before a release, look over the summary, and commit the result.

import { readFileSync, writeFileSync } from 'node:fs';
import { clean, toRow } from './mosques-clean.mjs';

const FILE = new URL('../src/data/mosques.json', import.meta.url);
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const QUERY =
  '[out:json][timeout:90];area["ISO3166-1"="GB"][admin_level=2]->.uk;nwr(area.uk)["amenity"="place_of_worship"]["religion"="muslim"];out center tags;';
const ATTEMPTS = 4;
/** Fewer than this share of last time's means something went wrong, not that they closed. */
const LEAST_SHARE = 0.9;

let saved = { updated: '', mosques: [] };
try {
  saved = JSON.parse(readFileSync(FILE, 'utf8'));
} catch {
  // The first time.
}
const before = saved.mosques;

const dateOf = (answer) => answer.osm3s.timestamp_osm_base.slice(0, 10);

async function download() {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const server = SERVERS[attempt % SERVERS.length];
    try {
      const response = await fetch(server, {
        method: 'POST',
        headers: { 'user-agent': 'mosque-list-refresh/1.0' },
        body: new URLSearchParams({ data: QUERY }),
        signal: AbortSignal.timeout(100_000),
      });
      const answer = response.ok ? await response.json() : null;
      // Some servers run days behind, which would undo newer corrections.
      if (answer && (answer.remark || dateOf(answer) >= saved.updated)) return answer;
      console.log(`${server}: ${answer ? `its copy is from ${dateOf(answer)}, older than ours` : response.status}`);
    } catch (err) {
      console.log(`${server}: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('No server had a newer list. They are shared and often busy, so try again later.');
}

const answer = await download();
if (answer.remark) throw new Error(`The answer is incomplete: ${answer.remark}`);
const { elements } = answer;
const mosques = clean(elements);
if (mosques.length < before.length * LEAST_SHARE) {
  throw new Error(`Only ${mosques.length} mosques, against ${before.length} before. Nothing was saved.`);
}

const rows = mosques.map((m) => JSON.stringify(toRow(m))).join(',\n');
writeFileSync(
  FILE,
  `{"licence":"© OpenStreetMap contributors, Open Database License (https://www.openstreetmap.org/copyright)","updated":"${dateOf(answer)}","mosques":[\n${rows}\n]}\n`,
);

const ids = new Set(before.map(([id]) => id));
const now = new Set(mosques.map((m) => m.id));
console.log(`${mosques.length} mosques (${elements.length - mosques.length} duplicates or closed left out)`);
console.log(`${mosques.filter((m) => !ids.has(m.id)).length} added, ${before.filter(([id]) => !now.has(id)).length} removed`);
for (const key of ['name', 'address', 'website', 'times', 'phone', 'women']) {
  console.log(`  ${key}: ${mosques.filter((m) => m[key] !== null).length}`);
}
