// The Reports page, for whoever looks after the app, and that others don't see it.
import { AXE, check, crashed, fakePush, finish, id, loadAxe, look, open, part, session, sleep, text } from './page.mjs';

const admin = part !== 'others' && part !== 'visitor';
const stored = {
  secret: 's'.repeat(64),
  settings: { reminder: 15, changes: true, joins: true, quiet: null, hideDetails: false },
  savedAt: Date.now(),
};
const b = await open({
  ...look,
  beacons: 2,
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');" +
    (part === 'visitor' ? '' : `localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))});`) +
    (part === 'review' || part === 'axe' ? `localStorage.setItem('push',${JSON.stringify(JSON.stringify(stored))});` : '') +
    fakePush(part === 'review' || part === 'axe' ? 'granted' : 'default'),
});
const st = b.srv.state;
const now = Date.now();
const at = (minutes) => new Date(now + minutes * 6e4).toISOString();
const [one, two] = st.rows();
const says = (reason, minutes) => ({ reason, at: at(minutes) });
let list = [
  {
    ...one,
    id: id(1),
    salah_name: 'Dhuhr',
    location_name: 'The multi-faith prayer room on the second floor of the student centre',
    location_notes: 'Ring the bell',
    iqamah_time: at(40),
    hidden_at: at(-2),
    kept: false,
    photo_updated_at: at(-30),
    reports: [says('not_real', -2), says('wrong_location', -4), says('not_real', -9)],
    updates: [],
  },
  {
    ...two,
    id: id(2),
    salah_name: 'Asr',
    location_name: 'Office',
    iqamah_time: at(80),
    hidden_at: null,
    kept: false,
    reports: [says('inappropriate', -20)],
    updates: [{ id: id(60), body: 'Use the side entrance', at: at(-30), hidden: true, kept: false, count: 2 }],
  },
];
const calls = [];
let refuse = false;
const change = (found, done) => (list = list.map((x) => (x.id === found ? { ...x, ...done } : x)));
const answer = (q, act) => {
  let sentBody = '';
  q.on('data', (d) => (sentBody += d));
  q.on('end', () => act(JSON.parse(sentBody)));
  return {
    delay: 150,
    get body() {
      return list;
    },
  };
};
st.hook = (p, u, q) => {
  const fn = p.includes('/rpc/') && p.split('/').pop();
  if (!fn) return null;
  if (['is_admin', 'get_reports', 'review_report', 'review_update', 'save_push'].includes(fn)) calls.push([fn, q.headers.authorization]);
  if (fn === 'is_admin') return { body: admin };
  if (fn === 'save_push') return { body: true };
  if (/^(get_reports|review_)/.test(fn) && (!admin || refuse))
    return { status: 403, body: { code: '42501', message: "This account doesn't look after reports." } };
  if (fn === 'review_report') {
    // What was asked for arrives after this, and before the answer goes.
    return answer(q, ({ prayer_id, take_down }) => change(prayer_id, { hidden_at: take_down ? at(0) : null, kept: !take_down }));
  }
  if (fn === 'review_update') {
    return answer(q, ({ take_down }) => change(id(2), { updates: list[1].updates.map((x) => ({ ...x, hidden: take_down, kept: !take_down })) }));
  }
  if (/^(get_reports|review_)/.test(fn)) return { body: list };
  if (fn === 'get_prayer_photo') return { body: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#7a9"/></svg>')}` };
  return null;
};
const top = "(document.querySelector('[data-sheet]:not([hidden])')??document)";
const btn = (x) =>
  `[...${top}.querySelectorAll('button')].find(b=>(b.textContent.trim()===${JSON.stringify(x)}||(b.ariaLabel??'').startsWith(${JSON.stringify(x)}))&&b.offsetParent)`;
const t = await b.tab();
const click = async (x, ms = 600) => {
  await t.ev(btn(x) + '.click()');
  await sleep(ms);
};
const sheet = () => t.ev(`${top}.innerText`);
const cards = () => t.ev(`[...${top}.querySelectorAll('ul > li')].filter(l=>l.querySelector('h3')).map(l=>l.innerText)`);
const sent = (fn) => calls.filter((c) => c[0] === fn);
try {
  if (part === 'review' || part === 'axe') {
    // As from a notification.
    await t.go('/?reports');
    check('opens on the reports', await t.until(`document.querySelector('#reports-title')&&${text}.includes('Office')`));
    await sleep(700);
  }
  if (part === 'review') {
    check('the address goes back to normal', (await t.ev('location.search')) === '');
    check('asks as the signed-in account', sent('get_reports')[0][1].includes(session.access_token));
    check('and links this phone', sent('save_push').length >= 1 && /This phone is told/.test(await sheet()), calls);
    let c = await cards();
    check(
      'says why, and that it was taken down',
      /Taken down/.test(c[0]) && /2 × Not a real jama'ah\nWrong or misleading location/.test(c[0]) && /Host not verified|Hosted by|Verified host/.test(c[0]),
      c,
    );
    check('with its photo', await t.ev(`!!${top}.querySelector('li img')`));
    check('one still up can be kept or taken down', /Still up/.test(c[1]) && /Keep it up/.test(c[1]) && /Take down/.test(c[1]), c[1]);
    check('fits', !(await t.ev('document.documentElement.scrollWidth>innerWidth')));
    await t.shot('list.png');
    await click('Put back');
    c = await cards();
    check('put back', /You kept it up/.test(c[0]) && !/Put back/.test(c[0]), c[0]);
    await click('Take down Asr at Office');
    check('taking down asks twice', sent('review_report').length === 1);
    await click('Tap again to take down Asr');
    c = await cards();
    check('then does it', sent('review_report').length === 2 && /Taken down/.test(c[1].split('Update from the host')[0]), c[1]);
    check('what the host wrote is shown', /“Use the side entrance”/.test(c[1]) && /2 reports/.test(c[1]), c[1]);
    await click('Put back: the update');
    check('and can be put back by itself', sent('review_update').length === 1 && /You kept it up/.test((await cards())[1]), await cards());
    refuse = true;
    await click('Put back');
    check('says when it is refused', /doesn't look after reports/.test(await sheet()));
    refuse = false;
    list = [];
    await click('Close');
    // The way there without a notification.
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await sleep(300);
    await click('Your account', 1200);
    await click('Reports', 1000);
    check('also from the account page', /Nothing has been reported/.test(await sheet()), await sheet());
    await click('Close');
    await t.ev("navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open-reports'}}))");
    check('and from a notification while open', await t.until("!!document.querySelector('#reports-title')"));
  }
  if (part === 'off') {
    await t.go('/?reports');
    await t.until(`${text}.includes('Office')`);
    await sleep(500);
    check(
      'offers notifications when they are off',
      !!(await t.ev(`!!${btn('Turn on notifications to hear about reports')}`)) && !sent('save_push').length,
    );
    await click('Turn on notifications to hear about reports', 900);
    check('and goes there', /What we'd store/.test(await sheet()));
  }
  if (part === 'others') {
    await t.go();
    await sleep(1500);
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await sleep(300);
    await click('Your account', 1500);
    check('other accounts see no way there', sent('is_admin').length > 0 && !(await t.ev(`!!${btn('Reports')}`)), await sheet());
    await t.go('/?reports');
    check('and are turned away', await t.until(`${text}.includes("doesn't look after reports")`));
    check('with nothing to press', !(await t.ev(`!!${btn('Take down')}||!!${btn('Put back')}`)) && !(await cards()).length);
  }
  if (part === 'visitor') {
    await t.go('/?reports');
    await t.until("!!document.querySelector('#reports-title')");
    await sleep(700);
    check('visitors are asked to sign in', /Sign in with the account/.test(await sheet()) && !sent('get_reports').length, await sheet());
    await click('Sign in', 900);
    check('and can', await t.ev("!!document.querySelector('#account-title')"));
  }
  if (part === 'axe') {
    await loadAxe(t);
    const found = await t.ev(AXE);
    check('no accessibility problems', found === '[]', found);
    await t.shot('axe.png');
  }
} catch (e) {
  crashed(e);
}
await finish(b);
