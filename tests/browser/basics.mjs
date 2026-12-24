// The first screens: the map, the welcome, signing in, crashes and new versions.
import fs from 'node:fs';
import { check, crashed, DIST, finish, id, open, part, session, sleep, text, uid } from './page.mjs';

// Some of these change the build, so each works on a copy.
const dist = `${DIST}-${part}`;
fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(DIST, dist, { recursive: true });
const btn = (t) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(t)})&&b.offsetParent)`;
try {
  if (part === 'map') {
    const b = await open({ dist, beacons: 300, dark: true });
    const t = await b.tab();
    await t.go();
    await t.until("!!document.querySelector('.beacon-count')");
    await sleep(500);
    for (let i = 0; i < 2; i++) {
      await t.ev("document.querySelector('.leaflet-control-zoom-out').click()");
      await sleep(500);
    }
    await t.shot('groups-dark.png');
    const n = () => t.ev("[document.querySelectorAll('.beacon-pin.group').length,document.querySelectorAll('.beacon-pin:not(.group)').length]");
    const z0 = await n();
    check('groups when zoomed out', z0[0] > 0, z0);
    const total = await t.ev(
      "[...document.querySelectorAll('.beacon-pin.group')].reduce((n,e)=>n+parseInt(e.textContent),0)+document.querySelectorAll('.beacon-pin:not(.group)').length",
    );
    check('every beacon is counted', total === 300, total);
    await t.tap(
      "[...document.querySelectorAll('.beacon-pin.group')].find(e=>{const r=e.getBoundingClientRect();return r.x>20&&r.x<250&&r.y>90&&r.y<340&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+15))})",
    );
    await sleep(1500);
    const z1 = await n();
    check('tapping a group zooms in', z1[1] > z0[1], z1);
    await t.shot('groups-in.png');
    await t.ev("document.querySelector('.home-sheet > button').click()");
    check(
      'list keeps filling as it scrolls',
      await t.until(
        "(()=>{const s=document.querySelector('.sheet-scroll');s.scrollTop=1e6;return document.querySelectorAll('.home-sheet li').length>200})()",
        15000,
      ),
    );
    await sleep(300);
    await t.shot('list-dark.png');
    await b.close();
  }
  if (part === 'closest-zoom') {
    const b = await open({ dist, beacons: 3 });
    const t = await b.tab();
    await t.go();
    await t.until("!!document.querySelector('.beacon-count')");
    const zoomIn = "document.querySelector('.leaflet-control-zoom-in')";
    for (let i = 0; i < 8 && !(await t.ev(`${zoomIn}.classList.contains('leaflet-disabled')`)); i++) {
      await t.ev(`${zoomIn}.click()`);
      await sleep(700);
    }
    check('zoomed all the way in', await t.ev(`${zoomIn}.classList.contains('leaflet-disabled')`));
    const asked = await t.ev("performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.includes('/tiles/'))");
    check(
      'never asks CARTO for closer images than it has',
      asked.length > 0 && !asked.some((u) => /\/main\/.*\/19\/\d+\/\d+/.test(u)),
      asked.slice(-2),
    );
    check("doesn't switch to the backup map", !asked.some((u) => u.includes('/tiles/backup')));
    check('the map is still drawn', await t.ev("[...document.querySelectorAll('.leaflet-tile-loaded')].some((i) => i.naturalWidth > 0)"));
    await b.close();
  }
  if (part === 'welcome') {
    const b = await open({ dist, beacons: 3, welcomed: false });
    const t = await b.tab();
    await t.c('Emulation.setCPUThrottlingRate', { rate: 6 });
    await t.c('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 60000, uploadThroughput: 60000 });
    await t.go();
    await t.until("!!document.getElementById('shell')");
    await sleep(400);
    await t.shot('shell.png');
    await t.c('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    check('welcome shows on a first visit', await t.until(`${text}.includes("Pray in jama'ah")`, 15000));
    await sleep(500);
    await t.shot('welcome.png');
    console.log(b.logs.filter((l) => /EXC/.test(l)).join('\n'));
    await b.close();
  }
  if (part === 'account') {
    const uid = '33333333-3333-4333-8333-333333333333';
    const jwt =
      [
        { alg: 'HS256', typ: 'JWT' },
        { sub: uid, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' },
      ]
        .map((o) => Buffer.from(JSON.stringify(o)).toString('base64url'))
        .join('.') + '.c2ln';
    const session = {
      access_token: jwt,
      refresh_token: 'r',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uid, email: 'test@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' },
    };
    const b = await open({ dist, beacons: 5, before: `localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))});` });
    const seen = [];
    b.srv.state.hook = (p, u, q) => {
      if (p.startsWith('/sb/')) seen.push([p.replace('/sb/', ''), (q.headers.authorization ?? '').includes(jwt)]);
      if (p.includes('/profiles')) return { body: [{ id: uid, display_name: 'Test Host', show_name: true }] };
      if (p.includes('my_memberships')) return { body: [{ prayer_id: b.srv.state.rows()[2].id, role: 'attendee' }] };
      return null;
    };
    const t = await b.tab();
    await t.go();
    check(
      'an existing sign-in still works',
      (await t.until("!!document.querySelector('[aria-label=Menu]')"),
      await sleep(800),
      await t.ev("document.querySelector('[aria-label=Menu]').click()"),
      await t.until(`${text}.includes('Your account')`)),
    );
    await sleep(1500);
    check(
      'account calls carry the session; public reads do not',
      seen.filter(([p]) => /profiles|my_memb/.test(p)).every((x) => x[1]) && !seen.find(([p]) => p.includes('/prayers'))[1],
      JSON.stringify([...new Set(seen.map(String))]),
    );
    check('account memberships show', await t.until(`${text}.includes("You're going")`));
    await t.ev(btn('Your account') + '.click()');
    check('account sheet opens', await t.until(`${text}.includes('test@example.com')`));
    console.log(
      b.logs
        .filter((l) => !/WebSocket/.test(l))
        .slice(0, 4)
        .join('\n'),
    );
    await b.close();
  }
  if (part === 'new-version') {
    const b = await open({ dist, beacons: 5 });
    const seen = [];
    b.srv.state.hook = (p, u, q) => {
      seen.push(p + u.search.slice(0, 0));
      return null;
    };
    const t = await b.tab();
    await t.go();
    await t.until("navigator.serviceWorker.controller&&!!document.querySelector('.beacon-count')");
    await t.until('caches.keys().then(k=>k.length>0)');
    check('no crash reporter without a crash', !seen.some((p) => /sentry|auth-/.test(p)));
    await t.ev("setTimeout(()=>{throw new Error('boom')},0)");
    await sleep(1500);
    check(
      'crash fetches the reporter and sends one report',
      seen.some((p) => /sentry-/.test(p)) && seen.filter((p) => /envelope/.test(p)).length === 1,
      seen.filter((p) => /sentry|envelope/.test(p)).join(' '),
    );
    await t.ev("setTimeout(()=>{throw new Error('boom 2')},0)");
    await sleep(1200);
    check('later crashes are reported once each', seen.filter((p) => /envelope/.test(p)).length === 2);
    // Gone while away
    b.srv.state.beacons = 5;
    const first = b.srv.state.rows()[1];
    await t.ev(`localStorage.joined_prayers=JSON.stringify({'${first.id}':{role:'attendee',token:'x'}})`);
    b.srv.state.hook = (p, u) => (p.includes('/prayers') ? { body: b.srv.state.rows().filter((r) => r.id !== first.id) } : null);
    await t.go();
    check('says when a joined beacon has gone meanwhile', await t.until(`${text}.includes('is no longer on')`));
    // A new deploy: a different page and version, with an old file removed from the server
    b.srv.state.hook = null;
    const html = fs.readFileSync(dist + '/index.html', 'utf8').replace('<title>', '<title>NEW ');
    fs.writeFileSync(dist + '/index.html', html);
    fs.writeFileSync(dist + '/sw.js', fs.readFileSync(dist + '/sw.js', 'utf8').replace(/VERSION = "\w+"/, 'VERSION = "new"'));
    b.srv.reload?.();
    await t.go();
    await sleep(2500);
    await t.go();
    await sleep(500);
    check(
      'a deploy is picked up on the next visit',
      (await t.ev('document.title')).startsWith('NEW') || (await t.ev("caches.keys().then(k=>k.includes('app-new'))")),
      JSON.stringify(await t.ev('caches.keys()')) + ' ' + (await t.ev('document.title')),
    );
    await b.close();
  }
} catch (e) {
  crashed(e);
}
await finish();
