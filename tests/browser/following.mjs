// Following a regular jama'ah.
import { AXE, check, crashed, fakePush, finish, id, loadAxe, look, open, part, session, sleep, uid } from './page.mjs';

const F = (i, x = {}) => ({ id: id(i), salah_name: 'Dhuhr', location_name: 'Library', time_of_day: '13:15', days: [1, 2, 3, 4, 5], ...x });
const kept = (l, account = null) =>
  `if(!localStorage.follows)localStorage.setItem('follows',${JSON.stringify(JSON.stringify({ follows: l, account, unsent: { saved: [], removed: [] } }))});`;
const push = (x) =>
  `if(!localStorage.push){localStorage.setItem('perm','granted');localStorage.setItem('push',${JSON.stringify(JSON.stringify({ secret: 's'.repeat(64), settings: { reminder: 15, changes: true, joins: true, quiet: null, hideDetails: false }, savedAt: Date.now() }))});}`;
const three = [F(50), F(51, { location_name: 'Office' }), F(52, { location_name: 'Hall with quite a long name on the second floor' })];
const auth = `localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))});`;
const start = { mine: kept(three), pushon: push(), account: kept([F(50)]) + auth, axe: kept(three) + push() }[part] ?? '';
const b = await open({
  ...look,
  before:
    `localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');` +
    fakePush() +
    start,
});
const st = b.srv.state;
const base = st.rows()[0];
const hm = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
const rows = [
  {
    ...base,
    id: id(1),
    salah_name: 'Dhuhr',
    location_name: 'Library',
    latitude: 51.5074,
    longitude: -0.1278,
    iqamah_time: new Date(Date.now() + 20 * 6e4).toISOString(),
    regular_id: id(50),
    repeat_days: [1, 2, 3, 4, 5],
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
const live = [
  {
    id: id(50),
    salah_name: 'Dhuhr',
    location_name: 'Library',
    time_of_day: hm(rows[0].iqamah_time),
    timezone: 'Europe/London',
    days: [1, 2, 3, 4, 5],
    active: true,
    next_at: rows[0].iqamah_time,
    beacon: rows[0],
  },
  {
    id: id(51),
    salah_name: 'Dhuhr',
    location_name: 'Office',
    time_of_day: '13:15',
    timezone: 'Europe/London',
    days: [5],
    active: true,
    next_at: new Date(Date.now() + 9 * 864e5).toISOString(),
    beacon: null,
  },
];
let acct = null;
const asked = [];
st.hook = (p) => {
  if (p.startsWith('/sb/rest/v1/rpc/') || p.includes('/rpc/')) asked.push(p.split('/').pop());
  if (p.includes('followed_series')) return { body: live };
  if (p.includes('sync_follows')) return { body: acct };
  if (p.includes('keep_follows')) {
    acct = [{ id: id(51) }, { id: id(50) }];
    return { body: acct };
  }
  if (p.includes('forget_follows')) {
    acct = null;
    return { body: null };
  }
  if (p.includes('save_push')) return { body: true };
  if (p.includes('my_jamaahs')) return { body: { hosting: [], regulars: [], joined: [] } };
  if (p.includes('my_memberships')) return { body: [] };
  if (p.includes('/profiles')) return { body: [{ id: uid, display_name: 'Test', show_name: true }] };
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
const menu = async (x) => {
  await t.ev("document.querySelector('header [aria-label=Menu]').click()");
  await sleep(300);
  await click(x, 1100);
};
const all = () => t.ev('document.body.innerText');
const f = () => t.ev("JSON.parse(localStorage.follows??'null')");
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(900);
  await t.ev(spy);
  if (part === 'follow') {
    await openIt('Park');
    check('not offered on one-offs', !/Come here often/.test(await all()));
    await click('All jama', 600);
    await openIt('Library');
    check('offered on regular ones', /Come here often/.test(await all()));
    await t.ev(btn('Follow', 1) + ".scrollIntoView({block:'center'})");
    await t.shot('follow.png');
    await click('Follow', 500, 1);
    check(
      'followed on the phone only',
      (await f()).follows.map((x) => x.id).join() === id(50) && !(await t.ev("window.sent.some(x=>x[0]!=='track_event')")),
      await t.ev('window.sent'),
    );
    check('says where', /It's in My jama'ahs/.test(await all()) && /Get notified about it/.test(await all()));
    await t.shot('following.png');
    check('not counted', !/counted in/.test(await all()));
    await click('Get notified about it', 900);
    let x = await text();
    check('consent covers following', /What we'd store/.test(x) && /which regular ones it follows/.test(x) && /shows a habit/.test(x), x);
    await t.shot('consent.png');
    await click('Agree and turn on', 900);
    let a = await sent('save_push');
    check('sent once agreed', a?.settings.follows?.minutes === 60 && a.settings.follows.series.join() === id(50), a);
    await click('Close', 700);
    await openIt('Library');
    check('says so', /We'll tell you if it changes/.test(await all()));
    await click('Following', 900, 1);
    a = await sent('save_push');
    check('unfollowing is sent', a.settings.follows.series.length === 0 && (await f()).follows.length === 0, a.settings);
  }
  if (part === 'pushon') {
    await menu('Notifications');
    check('nothing about following yet', !/follow/.test(await text()));
    await click('Close', 700);
    await openIt('Library');
    await click('Follow', 600, 1);
    check('not sent without agreeing', !(await t.ev("window.sent.some(x=>x[0]==='save_push')")));
    await click('Get notified about it', 900);
    let x = await text();
    check('asked separately', /Hear about jama'ahs you follow/.test(x) && /People joining yours/.test(x), x);
    await t.shot('ask.png');
    await click('Agree and turn on', 900);
    let a = await sent('save_push');
    check('then sent', a.settings.follows.series.join() === id(50));
    check('choices appear', /Say it's on/.test(await text()));
    await t.ev(
      "(()=>{const e=[...document.querySelectorAll('select')].find(s=>s.ariaLabel===\"Say it's on\");e.value='180';e.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await sleep(600);
    a = await sent('save_push');
    check('three hours', a.settings.follows.minutes === 180);
    await t.shot('choices.png');
    check('fits', !(await over()));
    await click('Regular ones you follow', 700);
    a = await sent('save_push');
    check('withdrawing deletes it there', a.settings.follows === null && (await f()).follows.length === 1, a.settings);
  }
  if (part === 'mine') {
    await menu("My jama'ahs");
    let x = await text();
    check('listed without an account', /Following/.test(x) && /Office/.test(x) && /Library/.test(x), x);
    check('says what changed', new RegExp('New time. It was 13:15').test(x), x);
    check('says when next', /Next: today at/.test(x) && /Next: \w{3} \d+ \w{3} at/.test(x), x);
    check('says what is over', /Ended/.test(x));
    check('fits', !(await over()));
    await t.shot('mine.png');
    check('offers signing in', /on your other devices too/.test(x));
    await click('Close', 700);
    await menu("My jama'ahs");
    check('a change is shown once', !/New time/.test(await text()));
    await click('Remove Hall with quite a long name on the second floor');
    check('removing asks first', (await f()).follows.length === 3);
    await t.ev(btn('Tap again to remove Hall with quite a long name on the second floor') + '.click()');
    await sleep(300);
    check('removed', (await f()).follows.length === 2);
    await t.ev(`[...${top}.querySelectorAll('li button')].find(b=>/Library/.test(b.innerText)&&/Next/.test(b.innerText)).click()`);
    check('opens the next one', await t.until("!!document.querySelector('#beacon-title')"));
    await t.offline(true);
    await sleep(500);
    await click('All jama', 600).catch(() => {});
    await menu("My jama'ahs");
    check('offline: as last seen', /Couldn't check for changes/.test(await text()) && /Office/.test(await text()), await text());
  }
  if (part === 'account') {
    await menu("My jama'ahs");
    check(
      'off until they agree',
      (await t.ev(`${top}.querySelector('[role=switch]').ariaChecked`)) === 'false' &&
        /shows a habit/.test(await text()) &&
        !(await sent('keep_follows')),
    );
    await t.shot('account.png');
    await click('Keep these with my account', 900);
    check(
      'kept, with ones from other phones',
      (await f()).account === uid && (await f()).follows.map((x) => x.id).join() === [id(51), id(50)].join(),
      await f(),
    );
    await click('Close', 700);
    await menu('Your account');
    await click('Sign out', 1800);
    check('signing out clears them here', (await f()).follows.length === 0, await f());
  }
  if (part === 'axe') {
    await loadAxe(t);
    const scan = async (n) => {
      await sleep(700);
      const r = await t.ev(AXE);
      check('accessible: ' + n, r === '[]', r);
    };
    await openIt('Library');
    await scan('following');
    await click('Following', 500, 1);
    await scan('follow');
    await click('Follow', 500, 1);
    await click('Get notified about it', 900);
    await scan('ask');
    await click('Agree and turn on', 900);
    await scan('choices');
    await click('Close', 700);
    await menu("My jama'ahs");
    await scan('mine');
    await click('Close', 600);
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await scan('menu');
  }
  console.log(
    b.logs
      .filter((l) => !/WebSocket|ERR_INTERNET|Failed to fetch|Couldn't reach/.test(l))
      .slice(0, 4)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
