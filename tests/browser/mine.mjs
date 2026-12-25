// "My jama'ahs" without an account: what this phone hosts and has joined.
import { check, crashed, finish, id, look, open, part, sleep } from './page.mjs';

const H = 3600e3;
const ago = (h) => Date.now() - h * H;
const kept = {
  [id(1)]: { role: 'attendee', token: 'a1', at: ago(1) },
  [id(2)]: { role: 'host', token: 'h2', at: ago(1) },
  ...(part === 'guest' ? {} : { [id(80)]: { role: 'attendee', token: 'a80', at: ago(3) } }),
  [id(81)]: { role: 'attendee', token: 'a81', at: ago(200) },
  [id(82)]: { role: 'attendee', token: 'a82' },
};
const b = await open({
  ...look,
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');" +
    `if(!sessionStorage.seen){sessionStorage.seen=1;localStorage.setItem('joined_prayers',${JSON.stringify(JSON.stringify(kept))});` +
    (part === 'elsewhere' ? `localStorage.setItem('regular_hosts',${JSON.stringify(JSON.stringify({ [id(50)]: 'h50' }))})` : '') +
    '}',
});
const rows = b.srv.state.rows().slice(0, 4);
const paris = { ...rows[1], id: id(80), location_name: 'Paris office', latitude: 48.8566, longitude: 2.3522 };
const lookups = [];
let active = true;
b.srv.state.hook = (p, u) => {
  if (p.includes('followed_series')) {
    const spot = { id: id(50), salah_name: 'Asr', location_name: 'Old hall', time_of_day: '15:30', timezone: 'Europe/London', days: [1, 3] };
    return { body: [{ ...spot, active, next_at: null, beacon: null }] };
  }
  if (p.includes('stop_regular')) {
    active = false;
    return { body: true };
  }
  if (p.includes('/prayers')) {
    const ids = u.searchParams.get('id');
    // The one that's open is asked for along with whatever's around the map.
    if (!ids) return { body: u.search.includes(id(80)) ? [...rows, paris] : rows };
    lookups.push(ids);
    return { body: [paris] };
  }
  return null;
};
const top = "(document.querySelector('[data-sheet]:not([hidden])')??document)";
const btn = (x) =>
  `[...${top}.querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(x)})||b.ariaLabel===${JSON.stringify(x)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x, ms = 600) => {
  await t.ev(btn(x) + '.click()');
  await sleep(ms);
};
const sheet = () => t.ev(`${top}.innerText`);
const under = (heading) =>
  t.ev(`[...${top}.querySelectorAll('section')].find(s=>s.querySelector('h3')?.textContent===${JSON.stringify(heading)})?.innerText??''`);
const mine = async () => {
  await click('Menu', 300);
  await click("My jama'ahs", 900);
};
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(1200);
  if (part === 'offline') await t.offline(true);
  await mine();
  if (part === 'guest') {
    check('hosting is listed', /Test place 2/.test(await under('Hosting')), await sheet());
    check('and joined', /Test place 1/.test(await under('Joined')), await sheet());
    check('and nothing else', !/Test place [03]/.test(await sheet()));
    check('nothing had to be asked', lookups.length === 0, lookups);
    check('fits', !(await t.ev('document.documentElement.scrollWidth>innerWidth')));
    await t.shot('guest.png');
    await click('Test place 2');
    check('opens it to manage', await t.ev(`!!${btn('Edit details')}`));
    await click('All jama');
    await t.ev("localStorage.removeItem('joined_prayers')");
    await t.go();
    await sleep(1500);
    await mine();
    check('says so when there is nothing', /Nothing on at the moment/.test(await sheet()) && !/Hosting|Joined/.test(await sheet()), await sheet());
  }
  if (part === 'elsewhere') {
    check('asks about recent ones that are far away, and no others', lookups.join() === `in.(${id(80)})`, lookups);
    check('and lists them', /Paris office/.test(await under('Joined')), await sheet());
    check('with regular ones hosted here', /Old hall/.test(await under('Regular spots')), await sheet());
    await t.shot('elsewhere.png');
    await click('Stop');
    await sleep(400);
    check('which can be stopped', !/Old hall/.test(await sheet()), await sheet());
    await click('Paris office', 1500);
    check('opens the far one', await t.ev(`!!${btn("You're counted in")}`));
  }
  if (part === 'offline') {
    check(
      'offline: still lists what is known',
      /Test place 2/.test(await under('Hosting')) && /Test place 1/.test(await under('Joined')),
      await sheet(),
    );
    check('and says it could not check', /Couldn't check for others\. You're offline/.test(await sheet()), await sheet());
    await t.shot('offline.png');
  }
} catch (e) {
  crashed(e);
}
await finish(b);
