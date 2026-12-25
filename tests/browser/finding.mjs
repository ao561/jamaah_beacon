// Finding jama'ahs: later, filters, place search, hosting ahead and shared links.
import { check, crashed, finish, id, look, mode, open, part, sleep, text } from './page.mjs';

const H = 3600e3;
const b = await open({ ...look, before: "localStorage.setItem('has_font','1');" });
const st = b.srv.state;
const seen = [];
const base = st.rows()[0];
const R = '77777777-7777-4777-8777-777777777777';
const row = (i, h, x = {}) => ({
  ...base,
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  salah_name: 'Asr',
  latitude: 51.5074 + i * 0.0009,
  longitude: -0.1278 + ((i % 3) - 1) * 0.003,
  location_name: `Place ${i}`,
  iqamah_time: new Date(Date.now() + h * H).toISOString(),
  sisters_friendly: false,
  wudu_nearby: false,
  host_verified: false,
  attendee_count: 2,
  ...x,
});
// About 6 in the morning, or as late as can be posted if it's already early morning.
const tomorrowH = Math.min(24 - new Date().getHours() + 6, 23.5);
let rows = [
  row(1, 0.2, { sisters_friendly: true }),
  row(2, 0.6, { wudu_nearby: true }),
  row(3, 1.5, { salah_name: 'Maghrib', host_verified: true }),
  row(4, 3, { salah_name: 'Isha' }),
  row(5, 4, { salah_name: 'Isha', sisters_friendly: true }),
  row(6, tomorrowH, { salah_name: 'Fajr', regular_id: R, repeat_days: [1, 2, 3, 4, 5], sisters_friendly: true }),
];
const f = (id, text, rest, c, type, p) => ({ id, text, place_name: text + ', ' + rest, center: c, place_type: [type], relevance: 1, properties: p });
let geoMode = 'ok';
let mine = null;
let stopped = false;
st.hook = (p, u, q) => {
  if (p.includes('/geocoding/')) {
    seen.push(decodeURIComponent(p.split('/geocoding/')[1]) + '?' + u.searchParams);
    if (geoMode === 'fail') return { status: 403, body: {} };
    if (geoMode === 'none') return { body: { features: [] } };
    return {
      delay: 100,
      body: {
        features: u.searchParams.has('proximity')
          ? [f('a', 'Leeds Street', 'Greater London N18, United Kingdom', [-0.06, 51.61], 'address')]
          : [f('c', 'Leeds', 'United Kingdom', [-1.5437, 53.7974], 'joint_submunicipality', { place_designation: 'city' })],
      },
    };
  }
  if (/create_(regular_)?prayer/.test(p)) return { body: { prayer: mine, host_token: 'h1', regular_id: R } };
  if (/stop_regular/.test(p)) {
    rows = rows.filter((r) => r.regular_id !== R || new Date(r.iqamah_time).getDate() === new Date().getDate());
    return { body: true };
  }
  if (p.includes('/prayers')) {
    seen.push('P' + u.searchParams.getAll('iqamah_time').join());
    return { body: rows };
  }
  return null;
};
const btn = (t) =>
  `[...(document.querySelector('[data-sheet]:not([hidden])')??document).querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(t)})||b.ariaLabel===${JSON.stringify(t)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x) => {
  await t.ev(btn(x) + '.click()');
  await sleep(450);
};
const names = () => t.ev("[...document.querySelectorAll('[data-beacon]')].map(e=>e.textContent.match(/Place (\\d)/)?.[1]).join()");
const title = () => t.ev("document.querySelector('.home-sheet h2, h2[aria-live]').textContent");
const pins = () =>
  t.ev(
    "[...document.querySelectorAll('.leaflet-marker-icon')].reduce((n,e)=>n+(/jama/.test(e.textContent)?parseInt(e.textContent):/\\d|now/.test(e.textContent)?1:0),0)",
  );
const setv = (sel, v) =>
  t.ev(
    `(()=>{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
const shut = () => t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))").then(() => sleep(400));
const over = () => t.ev('document.documentElement.scrollWidth>innerWidth');
const next = async () => {
  await t.ev("document.querySelector('button[form=host-form]').click()");
  await sleep(400);
};
try {
  await t.go(part === 'link' ? '/?b=' + rows[5].id : '/');
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(1300);
  if (part === 'list') {
    const win = seen.find((s) => s[0] === 'P').match(/lte\.([^,]+)/)[1];
    check('asks for 24 hours', Math.abs(new Date(win) - Date.now() - 24 * H) < 60000, win);
    check('opens on the next 2 hours', (await names()) === '1,2,3', await names());
    check('says how many are later', await t.ev(`!!${btn('Later (3)')}`));
    check('map matches the list', (await pins()) === 3, await pins());
    await t.shot(mode + '-soon.png');
    await click('Later');
    check('later list', (await names()) === '4,5,6', await names());
    const headings = await t.ev("[...document.querySelectorAll('section h3:not(#mosques-title)')].map(e=>e.textContent).join()");
    // Late in the evening, none of them are today.
    const today = new Date().getDate();
    const days = new Set(rows.slice(3).map((r) => (new Date(r.iqamah_time).getDate() === today ? 'today' : 'tomorrow')));
    check('grouped by day', headings === [...days].join(), headings);
    check('later pins', (await pins()) === 3, await pins());
    await t.shot(mode + '-later.png');
    check('nothing spills sideways', !(await over()));
    await click('Filters');
    await t.until("!!document.querySelector('#filters-title')");
    await sleep(400);
    await click("Sisters' space");
    check('counts as you go', await t.ev(`!!${btn("Show 2 jama'ahs")}`));
    await t.shot(mode + '-filters.png');
    await click('Isha');
    check('one left', await t.ev(`!!${btn("Show 1 jama'ah")}`));
    await click('Show 1');
    check('filtered list', (await names()) === '5', await names());
    check('button says 2', await t.ev(`!!${btn('Filters (2)')}`));
    await click('Next 2 hours');
    check('empty offers later', await t.ev(`!!${btn('See 1 later')}&&!!${btn('Clear filters')}`));
    await t.shot(mode + '-empty.png');
    await click('Clear filters');
    check('cleared', (await names()) === '1,2,3', await names());
    await click('Filters');
    await sleep(300);
    await click('Verified hosts');
    await click('Show 1');
    check('verified only', (await names()) === '3', await names());
    await click('Filters');
    await sleep(300);
    await click('Clear all');
    await click('1 km');
    await click('Show');
    check('distance', await t.ev(`${text}.includes('within 1 km')`));
  }
  if (part === 'search') {
    await click('Find a place');
    await t.until("!!document.querySelector('#search-title')");
    await sleep(600);
    check('box is ready to type in', await t.ev("document.activeElement.type==='search'"));
    const n = () => seen.filter((s) => s[0] !== 'P').length;
    await setv('input[type=search]', 'le');
    await sleep(600);
    check('waits for 3 letters', n() === 0);
    await setv('input[type=search]', 'lee');
    await sleep(100);
    await setv('input[type=search]', 'leeds');
    check('finds it', await t.until(`${text}.includes('Leeds Street')`));
    check('one search per pause', n() === 2, seen);
    check(
      'only roughly where',
      seen.some((s) => /proximity=-0\.1%2C51\.5(&|$)/.test(s)),
      seen,
    );
    await sleep(300);
    await t.shot(mode + '-search.png');
    check('search fits', !(await over()));
    rows = [row(1, 0.3, { latitude: 53.7985, longitude: -1.545 }), row(2, 5, { latitude: 53.7955, longitude: -1.541 })];
    await t.ev("document.querySelector('[role=search]').requestSubmit()");
    await sleep(1500);
    check('goes to the first', /near Leeds$/.test(await title()), await title());
    check('and lists what is there', (await names()) === '1', await names());
    check('asked for that area', seen.filter((s) => s[0] === 'P').length > 1);
    await t.shot(mode + '-place.png');
    await click('Host a Jama');
    await sleep(700);
    await next();
    check('hosts at that place', await t.ev(`${text}.includes('place you searched for')`));
    await shut();
    await click('Clear place');
    check('clears', !/Leeds/.test(await title()), await title());
    await click('Find a place');
    await sleep(500);
    geoMode = 'none';
    await setv('input[type=search]', 'zzzz');
    check('says when nothing is found', await t.until(`${text}.includes('Nothing found for')`));
    geoMode = 'fail';
    await setv('input[type=search]', 'abcd');
    check('says when it fails', await t.until(`${text}.includes("isn't working right now")`));
    await t.offline(true);
    await sleep(300);
    check('says when offline', await t.until(`${text}.includes('search once')`));
  }
  if (part === 'host') {
    // The next time a clock says this can be later today, in the small hours.
    const dayOf = (clock) => (clock > new Date().toTimeString().slice(0, 5) ? 'today' : 'tomorrow');
    await t.ev(
      "window.sent=[];const f=window.fetch;window.fetch=(u,o)=>{if(/rpc\\/create/.test(String(u)))window.sent.push([String(u).split('/').pop(),JSON.parse(o.body)]);return f(u,o)};0",
    );
    await click('Host a Jama');
    await t.until("!!document.querySelector('#create-title')");
    await sleep(500);
    await click('Fajr');
    const v = () => t.ev("document.querySelector('input[type=time]')?.value");
    const fajr = await v();
    if (fajr) {
      check('Fajr suggests a morning time', /^0[4-8]:/.test(fajr), fajr);
      check(
        'and says which day',
        await t.ev(`/${dayOf(fajr)}, in \\d+/i.test(document.querySelector('#time-day').textContent)`),
        await t.ev("document.querySelector('#time-day')?.textContent"),
      );
    } else {
      // While it's Fajr there's no need to suggest a time, so it stays at "in 10 min".
      const [, from, to] = (await t.ev(text)).match(/Fajr today: (\d\d:\d\d) – (\d\d:\d\d)/) ?? [];
      const soon = new Date(Date.now() + 10 * 6e4).toTimeString().slice(0, 5);
      check("no time is suggested for Fajr only while it's in", from <= soon && soon < to, [from, soon, to]);
    }
    check('no warning', await t.ev(`!${text}.includes('Check your local')`));
    await t.shot(mode + '-host.png');
    await click('Isha');
    check('another prayer moves the time', (await v()) !== fajr, await v());
    // Whichever of the two isn't in yet has a time to change.
    await click(fajr ? 'Fajr' : 'Isha');
    await setv('input[type=time]', '06:45');
    await click('Isha');
    check('a time they set is kept', (await v()) === '06:45', await v());
    await click('Fajr');
    await next();
    await setv('#location-name', 'Halls');
    await next();
    const day = dayOf('06:45');
    check('preview says which day', await t.ev(`${text}.includes('06:45 ${day}')`));
    await click('Repeat every week');
    const dn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
      new Date(Date.now() + (day === 'today' ? 0 : 24) * H).getDay()
    ];
    check('repeats on that day', await t.ev(`${text}.includes('${dn}s at 06:45')`));
    await t.shot(mode + '-check.png');
    const at = new Date();
    at.setDate(at.getDate() + (day === 'today' ? 0 : 1));
    at.setHours(6, 45, 0, 0);
    mine = row(9, 1, { salah_name: 'Fajr', iqamah_time: at.toISOString(), location_name: 'Place 9', regular_id: R, repeat_days: [at.getDay()] });
    rows = [...rows.slice(0, 5), mine];
    await next();
    check('published', await t.until(`${text}.includes("jama'ah is live")&&!!document.querySelector('#beacon-title')`));
    const c = (await t.ev('window.sent'))[0];
    check(
      'sent for that day',
      c?.[0] === 'create_regular_prayer' && c[1].beacon.iqamah_time === at.toISOString() && c[1].days.join() === String(at.getDay()),
      c,
    );
    check(
      'details say if it is tomorrow',
      (await t.ev("document.querySelector('#beacon-title').textContent.includes('tomorrow')")) === (day === 'tomorrow'),
    );
    check('next days shown', await t.ev(`/Next after this:.*\\w{3} \\d+ \\w{3}, /.test(${text}.replace(/\\n/g,' '))`));
    check('cancel names the day', await t.ev(`!!${btn('Cancel ' + day + ' only')}`));
    await sleep(700);
    await t.shot(mode + '-details.png');
    await click('Stop repeating');
    await click('Tap again to stop');
    check(
      "stopping takes it away, unless it's today",
      await t.until(
        day === 'today'
          ? `${text}.includes("Today's jama'ah is still on")&&!!document.querySelector('#beacon-title')`
          : `${text}.includes("It won't come up again")&&!document.querySelector('#beacon-title')`,
      ),
    );
  }
  if (part === 'link') {
    check('a shared link for tomorrow opens', await t.until("document.querySelector('#beacon-title')?.textContent.includes('tomorrow')"));
    check('its pin is there', await t.ev("!!document.querySelector('.beacon-pin.selected')"));
    await click('All jama');
    await sleep(300);
    check('and the list is on later', (await names()) === '4,5,6', await names());
    rows = [];
  }
  console.log(
    b.logs
      .filter((l) => !/WebSocket|Place search failed/.test(l))
      .slice(0, 5)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
