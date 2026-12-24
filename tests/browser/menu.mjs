// Welcome, help, account and "my jama'ahs", in each theme and size.
import { check, crashed, finish, id, look, open, session, sleep, text, uid } from './page.mjs';

const btn = (t) =>
  `[...document.querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(t)})||b.ariaLabel===${JSON.stringify(t)})&&b.offsetParent)`;
const geo =
  "window.asked=0;Object.defineProperty(navigator,'geolocation',{value:{watchPosition:(s)=>{window.asked++;setTimeout(()=>s({coords:{latitude:51.5246,longitude:-0.134,accuracy:12}}),200);return 1},clearWatch(){}}});";
const b = await open({ beacons: 8, welcomed: false, ...look, before: "localStorage.setItem('has_font','1');" + geo });
const s = (t, n) => t.shot(`${n}.png`);
const rows = b.srv.state.rows();
b.srv.state.hook = (p) => {
  if (p.includes('/profiles')) return { body: [{ id: uid, display_name: 'Test Host', show_name: true }] };
  if (p.includes('my_memberships')) return { body: [] };
  if (p.includes('my_jamaahs'))
    return {
      delay: 200,
      body: {
        hosting: [rows[1]],
        regulars: [
          {
            id: 'r1',
            salah_name: 'Dhuhr',
            location_name: 'Library, 2nd floor',
            time_of_day: '13:15',
            timezone: 'Europe/London',
            days: [1, 2, 3, 4, 5],
            active: true,
            expires_at: '2027-01-30',
          },
          {
            id: 'r2',
            salah_name: 'Isha',
            location_name: 'Halls common room',
            time_of_day: '19:45',
            timezone: 'Europe/London',
            days: [0, 6],
            active: false,
            expires_at: '2027-01-30',
          },
        ],
        joined: [rows[3], { ...rows[4], id: 'x', iqamah_time: new Date(Date.now() - 3 * 3600e3).toISOString() }],
      },
    };
  return null;
};
try {
  const t = await b.tab();
  const over = () => t.ev('document.documentElement.scrollWidth>innerWidth');
  await t.go();
  check('welcome shows', await t.until("!!document.querySelector('#welcome-title')"));
  await sleep(500);
  await s(t, 'welcome');
  check('no location request before the choice', (await t.ev('window.asked')) === 0);
  check(
    'buttons reachable',
    await t.ev(
      `(()=>{const r=${btn('Look around first')}.getBoundingClientRect();return r.bottom<=innerHeight||document.querySelector('[role=dialog]').scrollHeight>innerHeight-1})()`,
    ),
  );
  await t.ev(btn('Look around first') + '.click()');
  await sleep(900);
  check('looking around asks for nothing', (await t.ev('window.asked')) === 0 && (await t.ev(`${text}.includes('Use my location')`)));
  await s(t, 'around');
  await t.go();
  await sleep(1500);
  check('still not asked next visit', (await t.ev('window.asked')) === 0 && (await t.ev("!document.querySelector('#welcome-title')")));
  await t.ev(btn('Use my location') + '.click()');
  await sleep(1200);
  check('banner asks for it', (await t.ev('window.asked')) === 1 && (await t.ev(`!${text}.includes('central London')`)));
  await s(t, 'located');
  await t.go();
  await sleep(1200);
  check('remembered afterwards', (await t.ev('window.asked')) === 1);
  const menu = async (x) => {
    await t.ev("document.querySelector('[aria-label=Menu]').click()");
    await sleep(200);
    await t.ev(btn(x) + '.click()');
    await sleep(700);
  };
  await menu('How it works');
  await s(t, 'help');
  check('help fits', !(await over()));
  await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  await sleep(300);
  check('help closes', await t.ev("!document.querySelector('#help-title')"));
  await menu('Sign in');
  await sleep(300);
  await s(t, 'signin');
  check('sign-in fits', !(await over()));
  await t.ev(`localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))})`);
  await t.go();
  await sleep(2000);
  await menu('Your account');
  await t.until(`${text}.includes('test@example.com')`);
  await sleep(600);
  await s(t, 'account');
  await t.ev(btn("My jama'ahs") + '.click()');
  check('mine loads', await t.until(`${text}.includes('Halls common room')`));
  await sleep(400);
  await s(t, 'mine');
  check('mine fits', !(await over()));
  console.log(
    b.logs
      .filter((l) => !/WebSocket/.test(l))
      .slice(0, 5)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
