// Turns OpenStreetMap's mosques into the short list the app ships with. Kept apart from the
// download so it can be tested.

/** Mapped twice, as a point and as a building, if they're this close with matching names. */
const SAME_PLACE_M = 60;

const text = (value) => value?.replace(/\s+/g, ' ').trim() || null;

/** Anyone can edit the source, so only ordinary web links get through. */
export function webLink(value) {
  const first = value?.split(';')[0].trim();
  if (!first) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(first) ? first : `https://${first}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username ? url.href : null;
  } catch {
    return null;
  }
}

const phone = (value) => {
  const first = value?.split(/[;,/]/)[0].trim();
  return first && /^\+?[\d\s().-]{9,20}$/.test(first) ? first : null;
};

function address(tags) {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  return text([tags['addr:housename'], street, tags['addr:city'], tags['addr:postcode']].filter(Boolean).join(', '));
}

function metres(a, b) {
  const x = (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(a.lat - b.lat, x) * 111_195;
}

const plain = (name) =>
  (name ?? '')
    .toLowerCase()
    .replace(/masjid/g, 'mosque')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .replace(/\b(the|and|of|mosque|islamic|centre|center|jamia|jamme|central)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const samePlace = (a, b) => {
  if (metres(a, b) > SAME_PLACE_M) return false;
  if (!a.name || !b.name || a.name === b.name) return true;
  const [x, y] = [plain(a.name), plain(b.name)];
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x));
};

const known = (m) => ['name', 'address', 'website', 'times', 'phone', 'women'].filter((k) => m[k] !== null).length;

function toMosque({ type, id, lat, lon, center, tags = {} }) {
  const at = center ?? { lat, lon };
  if (typeof at.lat !== 'number' || typeof at.lon !== 'number') return null;
  if (tags.disused === 'yes' || tags.abandoned === 'yes' || tags.access === 'private' || tags.access === 'no') return null;
  const women = tags.female ?? tags.women;
  return {
    // n, w or r, for node, way or relation.
    id: `${type[0]}${id}`,
    // About a metre.
    lat: Math.round(at.lat * 1e5) / 1e5,
    lng: Math.round(at.lon * 1e5) / 1e5,
    name: text(tags['name:en'] ?? tags.name),
    address: address(tags),
    website: webLink(tags.website ?? tags['contact:website'] ?? tags.url),
    times: webLink(tags['prayer_times:url'] ?? tags['service_times:url']),
    phone: phone(tags.phone ?? tags['contact:phone']),
    women: ['yes', 'no', 'limited'].includes(women) ? women : null,
  };
}

export function clean(elements) {
  const all = elements
    .map(toMosque)
    .filter(Boolean)
    // The best described first, so that's the one kept.
    .sort((a, b) => known(b) - known(a) || (a.id < b.id ? -1 : 1));
  const kept = [];
  for (const mosque of all) {
    const same = kept.find((k) => samePlace(k, mosque));
    if (!same) kept.push(mosque);
    else for (const key of Object.keys(mosque)) same[key] ??= mosque[key];
  }
  // Neighbours together, which makes the file smaller, and changes to it easy to read.
  return kept.sort((a, b) => a.lat - b.lat || (a.id < b.id ? -1 : 1));
}

/** One short row each: the names of the columns would be most of the file. */
export function toRow(m) {
  const row = [m.id, m.lat, m.lng, m.name, m.address, m.website, m.times, m.phone, m.women];
  while (row.at(-1) === null) row.pop();
  return row;
}
