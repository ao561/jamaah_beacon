// Serves a build with Vercel's headers, plus a local stand-in for the database and map tiles.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
export function start(dist, port) {
  const rules = (() => {
    try {
      return JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers ?? [];
    } catch {
      return [];
    }
  })().map((r) => [new RegExp('^' + r.source + '$'), r.headers]);
  const O = `http://127.0.0.1:${port}`;
  const state = { beacons: 5, sent: 0, log: [] };
  const files = new Map();
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json',
  };
  const load = (p) => {
    if (files.has(p)) return files.get(p);
    let b = fs.readFileSync(path.join(dist, p));
    if (p.endsWith('.js'))
      b = Buffer.from(
        b
          .toString()
          .replace(/https:\/\/[a-z0-9]+\.supabase\.co/g, O + '/sb')
          .replaceAll('https://basemaps.cartocdn.com', O + '/tiles/main')
          .replaceAll('https://api.maptiler.com', O + '/tiles/backup')
          .replace(/https:\/\/[0-9a-f]+@[a-z0-9.]+sentry\.io\/\d+/g, `http://x@127.0.0.1:${port}/1`),
      );
    const text = /\.(js|css|html|svg|webmanifest)$/.test(p);
    const f = {
      body: text ? zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : b,
      text,
      etag: '"' + crypto.createHash('md5').update(b).digest('hex') + '"',
    };
    files.set(p, f);
    return f;
  };
  // Noise pads each image to the size of a real one of central London, so it can't be compressed away.
  const image = (kb) => {
    const w = 512,
      raw = Buffer.alloc((w + 1) * w, 230);
    for (let i = 0; i < 20000; i++) raw[(i * 13) % raw.length] = i % 7 ? 230 : 200;
    for (let y = 0; y < w; y++) raw[y * (w + 1)] = 0;
    const crc = (b) => {
      const o = Buffer.alloc(4);
      o.writeUInt32BE(zlib.crc32(b));
      return o;
    };
    const ch = (t, d) => {
      const l = Buffer.alloc(4);
      l.writeUInt32BE(d.length);
      const td = Buffer.concat([Buffer.from(t), d]);
      return Buffer.concat([l, td, crc(td)]);
    };
    const ih = Buffer.alloc(13);
    ih.writeUInt32BE(w, 0);
    ih.writeUInt32BE(w, 4);
    ih[8] = 8;
    const pad = crypto
      .randomBytes(kb * 1024)
      .toString('latin1')
      .replace(/\0/g, 'a');
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      ch('IHDR', ih),
      ch('tEXt', Buffer.from('c\0' + pad, 'latin1')),
      ch('IDAT', zlib.deflateSync(raw)),
      ch('IEND', Buffer.alloc(0)),
    ]);
  };
  const images = { sharp: image(72), standard: image(27), backup: image(113) };
  const N = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
  const rows = () =>
    Array.from({ length: state.beacons }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      salah_name: N[i % 5],
      latitude: 51.5074 + Math.sin(i * 2.4) * 0.0008 * Math.sqrt(i + 1),
      longitude: -0.1278 + Math.cos(i * 2.4) * 0.0009 * Math.sqrt(i + 1),
      location_name: `Test place ${i}`,
      location_notes: 'Ground floor',
      iqamah_time: new Date(Date.now() + (i % 7 === 0 ? -3 : 5 + (i % 100)) * 60000).toISOString(),
      sisters_friendly: i % 2 === 0,
      wudu_nearby: i % 3 === 0,
      attendee_count: 1 + (i % 9),
      created_at: new Date().toISOString(),
    }));
  state.rows = rows;
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, O);
    const p = u.pathname;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (q.method === 'OPTIONS') {
      r.writeHead(204, cors);
      return r.end();
    }
    if (state.hook) {
      const a = state.hook(p, u, q);
      if (a === 'hang') return;
      if (a === 'drop') return q.socket.destroy();
      if (a) {
        r.writeHead(a.status ?? 200, { ...cors, 'content-type': 'application/json' });
        return setTimeout(() => r.end(JSON.stringify(a.body)), a.delay ?? 0);
      }
    }
    if (p.startsWith('/sb/rest/v1/prayers')) {
      r.writeHead(200, { ...cors, 'content-type': 'application/json' });
      const b = JSON.stringify(rows());
      state.sent += b.length;
      return r.end(b);
    }
    if (p.startsWith('/sb')) {
      r.writeHead(200, { ...cors, 'content-type': 'application/json' });
      return r.end('null');
    }
    // As the real one does: CARTO has nothing closer than zoom 18.
    if (p.startsWith('/tiles/main') && Number(p.match(/\/(\d+)\/\d+\/\d+(@2x)?\.png$/)?.[1]) > 18) {
      r.writeHead(403, cors);
      return r.end();
    }
    if (p.startsWith('/tiles')) {
      r.writeHead(200, { ...cors, 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
      return r.end(images[p.startsWith('/tiles/backup') ? 'backup' : p.includes('@2x') ? 'sharp' : 'standard']);
    }
    let f;
    const name = p === '/' ? 'index.html' : p.slice(1);
    try {
      f = load(name);
    } catch {
      r.writeHead(404);
      return r.end();
    }
    const h = {
      'content-type': types[path.extname(name)] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=0, must-revalidate',
      etag: f.etag,
      ...(f.text ? { 'content-encoding': 'br' } : {}),
    };
    for (const [re, hs] of rules) if (re.test(p)) for (const { key, value } of hs) h[key.toLowerCase()] = value;
    state.log.push(p);
    if (q.headers['if-none-match'] === f.etag) {
      r.writeHead(304, h);
      return r.end();
    }
    r.writeHead(200, h);
    state.sent += f.body.length;
    r.end(f.body);
  });
  return new Promise((ok) =>
    srv.listen(port, '127.0.0.1', () =>
      ok({
        O,
        state,
        reload: () => files.clear(),
        close: () => {
          srv.closeAllConnections();
          srv.close();
        },
      }),
    ),
  );
}
