// Saved places, and editing a regular jama'ah.
import { AXE, check, crashed, finish, id, loadAxe, look, open, part, session, sleep, uid } from './page.mjs';

const P = (i, name, x = {}) => ({ id: id(100 + i), name, notes: null, latitude: 51.52, longitude: -0.09, sisters: true, wudu: false, ...x });
const placesFor = (l, account = null) =>
  `if(!localStorage.saved_places)localStorage.setItem('saved_places',${JSON.stringify(JSON.stringify({ places: l, account, unsent: { saved: [], removed: [] } }))});`;
const start =
  {
    save: '',
    host: placesFor([P(1, 'Library, 3rd floor', { notes: 'By the lifts' }), P(2, 'Office prayer room on the second floor next to the kitchen')]),
    account: placesFor([P(1, 'Library')]) + `localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))});`,
    many: placesFor(Array.from({ length: 20 }, (_, i) => P(i, 'Place ' + i))),
    axe: placesFor([P(1, 'Library, 3rd floor', { notes: 'By the lifts' }), P(2, 'Office')]),
  }[part] ?? '';
const b = await open({
  ...look,
  before:
    `localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');if(!localStorage.joined_prayers)localStorage.setItem('joined_prayers',${JSON.stringify(JSON.stringify({ [id(1)]: { role: 'host', token: 'tok' }, [id(2)]: { role: 'host', token: 'tok2' } }))});` +
    start,
});
const st = b.srv.state;
const base = st.rows()[0];
const day = new Date().getDay();
const rows = [
  {
    ...base,
    id: id(1),
    salah_name: 'Dhuhr',
    location_name: 'Hall',
    location_notes: null,
    latitude: 51.5074,
    longitude: -0.1278,
    iqamah_time: new Date(Date.now() + 20 * 6e4).toISOString(),
    regular_id: id(50),
    repeat_days: [1, 2, 3, 4],
    photo_updated_at: null,
  },
  {
    ...base,
    id: id(2),
    location_name: 'Park',
    latitude: 51.508,
    longitude: -0.128,
    iqamah_time: new Date(Date.now() + 30 * 6e4).toISOString(),
    regular_id: null,
    repeat_days: null,
  },
];
let acct = null;
st.hook = (p, u, q, body) => {
  if (p.includes('sync_places')) return { body: acct };
  if (p.includes('keep_places')) {
    acct = [P(1, 'Library'), P(7, 'From my laptop')];
    return { body: acct };
  }
  if (p.includes('forget_places')) {
    acct = null;
    return { body: null };
  }
  if (p.includes('my_jamaahs')) return { body: { hosting: [], regulars: [], joined: [] } };
  if (p.includes('my_memberships')) return { body: [] };
  if (p.includes('/profiles')) return { body: [{ id: uid, display_name: 'Test', show_name: true }] };
  if (p.includes('create_prayer')) return { body: { prayer: { ...rows[1], id: id(3) }, host_token: 't3' } };
  if (p.includes('update_')) return { body: { ...rows[0], updated_at: new Date().toISOString() } };
  if (p.includes('set_prayer_photo')) return { body: true };
  if (p.includes('/prayers')) return { body: rows };
  return null;
};
const top = `(document.querySelector('[data-sheet]:not([hidden])')??document)`;
const btn = (t, exact) =>
  `[...${top}.querySelectorAll('button')].find(b=>(${exact ? `b.textContent.trim()===${JSON.stringify(t)}` : `b.textContent.trim().includes(${JSON.stringify(t)})`}||b.ariaLabel===${JSON.stringify(t)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x, ms = 450, e) => {
  await t.ev(btn(x, e) + '.click()');
  await sleep(ms);
};
const text = () => t.ev(`${top}.innerText`);
const title = () => t.ev("document.querySelector('#create-title')?.textContent");
const over = () =>
  t.ev(
    `document.documentElement.scrollWidth>innerWidth||[...${top}.querySelectorAll('*')].some(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX==='auto')`,
  );
const spy =
  "window.sent=[];const f=window.fetch;window.fetch=(u,o)=>{if(o?.body&&/rpc/.test(String(u)))window.sent.push([String(u).split('/').pop(),JSON.parse(o.body)]);return f(u,o)};0";
const sent = (n) => t.ev(`window.sent.filter(x=>x[0]===${JSON.stringify(n)}).at(-1)?.[1]`);
const type = (sel, v) =>
  t.ev(
    `(()=>{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
const pressed = (x) => t.ev(btn(x) + ".getAttribute('aria-pressed')");
const saved = () => t.ev("JSON.parse(localStorage.saved_places??'null')");
const openIt = async (name) => {
  await t.ev(`[...document.querySelectorAll('[data-beacon]')].find(e=>e.innerText.includes(${JSON.stringify(name)})).click()`);
  await t.until("!!document.querySelector('#beacon-title')");
  await sleep(500);
};
const hm = (d) => new Date(d).toTimeString().slice(0, 5);
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(900);
  await t.ev(spy);
  if (part === 'save') {
    await openIt('Park');
    await click('Save this place');
    check('says it is saved', /Saved\. Pick it next time/.test(await t.ev('document.body.innerText')));
    const s = await saved();
    check(
      'with its details',
      s.places.length === 1 && s.places[0].name === 'Park' && s.places[0].latitude === 51.508 && s.places[0].sisters === rows[1].sisters_friendly,
      s,
    );
    check('nothing sent to us', !(await t.ev('window.sent.some(x=>/place/.test(x[0]))')));
    await t.shot('saved.png');
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(400);
    await t.ev("localStorage.setItem('joined_prayers','{}')");
    await t.go();
    await t.until("!!document.querySelector('[data-beacon]')");
    await sleep(800);
    await openIt('Park');
  }
  if (part === 'host') {
    await click('Host a Jama', 900);
    check('offered first', /Saved places/.test(await text()) && (await pressed('Somewhere else')) === 'true');
    check('fits', !(await over()));
    await click('Library, 3rd floor');
    check('chosen', (await pressed('Library, 3rd floor')) === 'true' && (await pressed('Somewhere else')) === 'false');
    await t.shot('pick.png');
    await click('Next', 500, 1);
    check('straight to the check', (await title()) === 'Ready to share?', await title());
    const c = await text();
    check('filled in', /Library, 3rd floor/.test(c) && /By the lifts/.test(c) && /Sisters' space/.test(c), c);
    await click('Change where');
    check('can still be changed', /your saved place/.test(await text()));
    await click('Done', 400, 1);
    await click('Back', 400, 1);
    check('back goes to when', (await title()) === 'When are you praying?');
    await click('Change saved places', 900);
    check('opens the list', /Rename/.test(await text()));
    check('list fits', !(await over()));
    await t.shot('places.png');
    await click('Rename Library, 3rd floor');
    await type('[data-sheet]:not([hidden]) input', 'Quiet room');
    await click('Save', 400, 1);
    await click('Remove Office prayer room on the second floor next to the kitchen');
    check('removing asks first', (await saved()).places.length === 2);
    await t.ev(btn('Tap again to remove Office prayer room on the second floor next to the kitchen') + '.click()');
    await sleep(300);
    check('renamed and removed', (await saved()).places.map((p) => p.name).join() === 'Quiet room', await saved());
    await click('Close', 900);
    check('back to the form, as it was', (await title()) === 'When are you praying?' && (await pressed('Quiet room')) === 'true', await title());
    await click('Next', 500, 1);
    await click('Publish', 1500, 1);
    const n = await sent('create_prayer');
    check(
      'published there',
      n?.beacon.latitude === 51.52 &&
        n.beacon.longitude === -0.09 &&
        n.beacon.location_name === 'Library, 3rd floor' &&
        n.beacon.location_notes === 'By the lifts' &&
        !('everyDay' in n.beacon),
      n,
    );
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(700);
    await click('Host a Jama', 900);
    await click('Quiet room');
    await click('Somewhere else');
    await click('Next', 500, 1);
    check(
      'somewhere else starts clean',
      (await title()) === 'Where will you be?' &&
        (await t.ev("document.querySelector('#location-name').value")) === '' &&
        !/your saved place/.test(await text()),
    );
  }
  if (part === 'many') {
    await click('Host a Jama', 900);
    const n = () => t.ev(`[...${top}.querySelectorAll('button')].filter(b=>/^Place \\d+$/.test(b.textContent)).length`);
    check('newest four first', (await n()) === 4, await n());
    await click('16 more');
    check('then all', (await n()) === 20, await n());
    await click('Cancel', 600, 1);
    await openIt('Park');
    await click('Save this place');
    check('full is explained', /most there's room for/.test(await t.ev('document.body.innerText')));
  }
  if (part === 'edit') {
    await openIt('Park');
    await click('Edit details', 900);
    check('no choice for one-offs', !/What do you want to change/.test(await text()));
    await click('Cancel', 600, 1);
    await openIt('Hall');
    await click('Edit details', 900);
    check('asks which', /What do you want to change/.test(await text()) && (await pressed("Only today's")) === 'true');
    await t.shot('edit.png');
    check('fits', !(await over()));
    // One already gone today: from now on, but today's stays.
    await click('This one and every one after');
    await click('Change when');
    await click('Set a time');
    const gone = new Date(Date.now() - 60 * 6e4);
    await type('input[type=time]', hm(gone));
    await sleep(300);
    check(
      'says what happens to today',
      new RegExp(`at ${hm(gone)} from now on`).test(await text()) && /Today's stays at/.test(await text()),
      await text(),
    );
    await click('Done', 400, 1);
    check(
      'the check says so too',
      new RegExp(`Dhuhr, ${hm(rows[0].iqamah_time)} today`).test(await text()) && /from now on/.test(await text()),
      await text(),
    );
    await t.shot('every.png');
    await click('Save changes', 1200, 1);
    let u = await sent('update_regular_prayer');
    check(
      'sends only the time',
      u && Object.keys(u.changes).join() === 'iqamah_time' && hm(u.changes.iqamah_time) === hm(gone) && u.token === 'tok',
      u,
    );
    check('confirms', /every one after/.test(await t.ev('document.body.innerText')));
    await openIt('Hall').catch(() => {});
    await click('Edit details', 900);
    await click('Change where');
    await type('#location-name', 'Gym');
    await click('Done', 400, 1);
    await click('Save changes', 1200, 1);
    u = await sent('update_prayer');
    check("only today's uses the old way", u?.changes.location_name === 'Gym', u);
    await openIt('Hall').catch(() => {});
    await click('Edit details', 900);
    await click('This one and every one after');
    await click('Change where');
    await type('#location-name', 'Gym');
    await click('Done', 400, 1);
    await click('Save changes', 1200, 1);
    u = await sent('update_regular_prayer');
    check('a new name for all', Object.keys(u.changes).join() === 'location_name' && u.changes.location_name === 'Gym', u);
  }
  if (part === 'account') {
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await sleep(300);
    await click('Your account', 1200);
    await click('My jama', 1200);
    await click('Saved places', 900);
    check(
      'off until they agree',
      (await t.ev(`${top}.querySelector('[role=switch]').ariaChecked`)) === 'false' &&
        /One could be your home/.test(await text()) &&
        !(await sent('keep_places')),
      await text(),
    );
    await t.shot('account.png');
    await click('Keep these with my account', 900);
    check(
      'then kept, with ones from other phones',
      (await sent('keep_places')).saved.length === 1 && /From my laptop/.test(await text()) && (await saved()).account === uid,
      await saved(),
    );
    await click('Remove From my laptop');
    acct = [P(1, 'Library')];
    await t.ev(btn('Tap again to remove From my laptop') + '.click()');
    await sleep(900);
    check('removals are sent', (await sent('sync_places')).removed.join() === id(107), await sent('sync_places'));
    await click('Keep these with my account', 900);
    check(
      'switching off keeps the phone’s',
      !!(await sent('forget_places')) && (await saved()).account === null && (await saved()).places.length === 1,
    );
    acct = null;
    await click('Keep these with my account', 900);
    await click('Close', 900);
    check('back to my list', /My jama'ahs/.test(await text()));
    await click('Close', 700);
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await sleep(300);
    await click('Your account', 900);
    await click('Sign out', 1500);
    check('signing out clears them here', (await saved()).places.length === 0, await saved());
  }
  if (part === 'axe') {
    await loadAxe(t);
    const scan = async (n) => {
      await sleep(700);
      const r = await t.ev(AXE);
      check('accessible: ' + n, r === '[]', r);
    };
    await openIt('Hall');
    await scan('details');
    await click('Edit details', 900);
    await click('This one and every one after');
    await scan('edit');
    await click('Cancel', 600, 1);
    await click('All jama', 500).catch(() => {});
    await click('Host a Jama', 900);
    await click('Library, 3rd floor');
    await scan('form');
    await click('Change saved places', 900);
    await scan('places');
    await click('Rename Office');
    await scan('rename');
  }
  console.log(
    b.logs
      .filter((l) => !/WebSocket/.test(l))
      .slice(0, 4)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
