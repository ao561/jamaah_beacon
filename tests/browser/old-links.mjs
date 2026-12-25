// Shared links that are opened after the jama'ah is over, and what's said about hosts.
import { AXE, check, crashed, finish, id, loadAxe, look, open, part, sleep, text } from './page.mjs';

const b = await open({
  ...look,
  location: part === 'located' ? undefined : null,
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');",
});
const st = b.srv.state;
const H = 3600e3;
const at = (hours) => new Date(Date.now() + hours * H).toISOString();
const base = st.rows()[0];
const gone = id(70);
const weekly = id(71);
const next = { ...base, id: id(72), salah_name: 'Dhuhr', location_name: 'Student centre', regular_id: weekly, repeat_days: [5], iqamah_time: at(20) };
const series = {
  id: weekly,
  salah_name: 'Dhuhr',
  location_name: 'Student centre',
  time_of_day: '13:15',
  timezone: 'Europe/London',
  days: [5],
  active: true,
  next_at: at(24 * 3),
  beacon: null,
};
const place = { salah_name: 'Dhuhr', location_name: 'Student centre', latitude: 53.8, longitude: -1.55 };
const known = {
  once: { ...place, was: at(-0.5), series: null },
  located: { ...place, was: at(-0.5), series: null },
  weekly: { ...place, was: null, series },
  axe: { ...place, was: null, series },
  posted: { ...place, was: at(-0.5), series: { ...series, next_at: next.iqamah_time, beacon: next } },
  over: { ...place, was: null, series: { ...series, active: false, next_at: null } },
};
const asked = [];
const mine = [
  { ...base, id: id(1), salah_name: 'Asr', location_name: 'Place 1', host_verified: false, host_name: null, regular_id: weekly, repeat_days: [5] },
  { ...base, id: id(2), salah_name: 'Asr', location_name: 'Place 2', host_verified: true, host_name: null, regular_id: null, repeat_days: null },
].map((r, i) => ({ ...r, latitude: 51.5074 + i * 0.002, longitude: -0.1278, iqamah_time: at(0.5) }));
st.hook = (p, u, q) => {
  if (p.endsWith('/old_link')) {
    let body = '';
    q.on('data', (d) => (body += d));
    q.on('end', () => asked.push(JSON.parse(body)));
    return { body: known[part] ?? null, delay: 100 };
  }
  if (p.includes('/prayers')) return { body: mine };
  return null;
};
const t = await b.tab();
const sheet = () => t.ev("document.querySelector('[data-sheet]:not([hidden])')?.innerText??''");
const btn = (x) => `[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(x)})&&b.offsetParent)`;
const click = async (x, ms = 900) => {
  await t.ev(btn(x) + '.click()');
  await sleep(ms);
};
try {
  if (part === 'live') {
    await t.go('/?b=' + id(1));
    await t.until("!!document.querySelector('#beacon-title')");
    await sleep(500);
    check('says when the host is not verified', await t.ev(`${text}.includes('Host not verified: posted without an account')`));
    check('the address works after that day', (await t.ev('location.search')) === `?b=${id(1)}&s=${weekly}`, await t.ev('location.search'));
    await t.shot('host.png');
    await t.ev('navigator.share=undefined;navigator.clipboard.writeText=async(x)=>{window.copied=x}');
    await t.ev("document.querySelector('[aria-label=Share]').click()");
    await sleep(300);
    check('so does the shared link', new RegExp(`\\?b=${id(1)}&s=${weekly}$`).test(await t.ev('window.copied')), await t.ev('window.copied'));
    await click('All jama');
    check('and the address is put back', (await t.ev('location.search')) === '');
    await t.go('/?b=' + id(2));
    await t.until("!!document.querySelector('#beacon-title')");
    await sleep(500);
    check('or that they are', await t.ev(`${text}.includes('Verified host')&&!${text}.includes('not verified')`));
    check('one-off links stay short', (await t.ev('location.search')) === `?b=${id(2)}`);
  } else {
    await t.go(`/?b=${gone}${part === 'once' || part === 'located' ? '' : '&s=' + weekly}`);
    check('an old link opens a page about it', await t.until("!!document.querySelector('#ended-title')"));
    await t.until(`${text}.includes('ended')`);
    await sleep(700);
    const s = await sheet();
    check('asks once, with what is in the link', asked.length === 1 && asked[0].prayer_id === gone, asked);
    check('the address is put back', (await t.ev('location.search')) === '');
    check('fits', !(await t.ev('document.documentElement.scrollWidth>innerWidth')));
    await t.shot('page.png');
    if (part === 'once') {
      check(
        'says what it was and when',
        /Dhuhr at Student centre/.test(s) && /This one has ended\. It was at \d\d:\d\d (today|yesterday)\./.test(s),
        s,
      );
      check('without a next time', !/next on/.test(s) && !/Follow/.test(s), s);
      await click("See what's on nearby", 1500);
      check('goes to the list around it', await t.ev(`!document.querySelector('#ended-title')&&${text}.includes('Student centre')`));
    }
    if (part === 'located') {
      await click("See what's on nearby", 1200);
      check(
        'or around them, if that is known',
        await t.ev(`!document.querySelector('#ended-title')&&!${text}.includes('Student centre')&&${text}.includes('Place 1')`),
      );
    }
    if (part === 'weekly') {
      check('a regular one says when it is next', /That day's jama'ah has ended or was cancelled/.test(s) && /It's next on\s+\w+ at \d\d:\d\d/.test(s), s);
      check('it is not posted yet, so there is nothing to open', !/See the next one/.test(s));
      await click('Follow');
      check('and can be followed', await t.ev(`JSON.parse(localStorage.follows).follows[0].id===${JSON.stringify(weekly)}`));
    }
    if (part === 'posted') {
      check('one that is posted can be opened', /See the next one/.test(s), s);
      await click('See the next one', 1500);
      check('and is', await t.ev("document.querySelector('#beacon-title')?.textContent.includes('Dhuhr')"));
    }
    if (part === 'over') check('says when it has stopped', /It doesn't repeat any more/.test(s) && !/next on/.test(s), s);
    if (part === 'unknown')
      check('still says something useful', /isn't on any more/.test(s) && /has ended or was cancelled/.test(s) && /nearby/.test(s), s);
    if (part === 'axe') {
      await loadAxe(t);
      const found = await t.ev(AXE);
      check('no accessibility problems', found === '[]', found);
    }
  }
} catch (e) {
  crashed(e);
}
await finish(b);
