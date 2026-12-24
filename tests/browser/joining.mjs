// Joining and leaving, going offline, live changes and shared links.
import { check, crashed, finish, id, open, sleep, text } from './page.mjs';

const b = await open({ beacons: 20 });
const st = b.srv.state;
const btn = (t) => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(t)})&&b.offsetParent)`;
const pin =
  "[...document.querySelectorAll('.beacon-pin')].find(e=>{const r=e.getBoundingClientRect();return !e.matches('.group')&&r.x>10&&r.y>90&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})";
const urls = [];
let join = 'ok';
st.hook = (p, u, q) => {
  if (p.includes('/prayers')) urls.push(decodeURIComponent(u.search));
  if (p.includes('join_prayer'))
    return join === 'ok' ? { delay: 600, body: { attendee_count: 9, token: 't1' } } : join === 'late' ? { delay: 300, body: null } : 'drop';
  if (p.includes('leave_prayer')) return { delay: 400, body: 8 };
  return null;
};
try {
  const t = await b.tab();
  await t.go();
  await t.until("!!document.querySelector('.beacon-count')");
  await sleep(2500);
  check('shell removed', await t.ev("!document.getElementById('shell')"));
  check('query is a coarse area', /or=\(and\(latitude\.gte\.51,latitude\.lte\.52,longitude\.gte\.-1,longitude\.lte\.1\)\)/.test(urls[0]), urls[0]);
  console.log('headline:', await t.ev("document.querySelector('.home-sheet h2').textContent"));
  await t.shot('home.png');
  // join: pending, then confirmed
  await t.tap(pin);
  await t.until("!!document.querySelector('#beacon-title')");
  await sleep(700);
  await t.shot('drawer.png');
  const count0 = await t.ev(`${text}.match(/(\\d+) (person|people) attending/)[1]`);
  await t.ev(btn('Count me in') + '.click()');
  await sleep(150);
  check('join shows pending, not confirmed', await t.ev(`${text}.includes('Adding you')&&!${text}.includes('counted in')`));
  check(
    'count and storage untouched while pending',
    await t.ev(`${text}.includes('${count0} ')&&!(localStorage.joined_prayers??'').includes('attendee')`),
  );
  check('join confirmed after answer', await t.until(`${text}.includes('counted in')`));
  check('token stored', await t.ev("localStorage.joined_prayers.includes('t1')"));
  await t.ev(btn("Can't make it") + '.click()');
  await sleep(100);
  await t.ev(btn('Tap again') + '.click()');
  check('leave confirmed', await t.until(`${text}.includes('Count me in')`));
  await sleep(100);
  join = 'drop';
  await t.ev(btn('Count me in') + '.click()');
  check('lost join is not confirmed', (await t.until(`${text}.includes('nothing is confirmed')`)) && (await t.ev(`!${text}.includes('counted in')`)));
  // offline
  await t.offline(true);
  check('offline note in details', await t.until(`${text}.includes('You can join once')`));
  check('join disabled offline', await t.ev(btn('Count me in') + '.disabled'));
  await t.shot('drawer-offline.png');
  await t.ev("[...document.querySelectorAll('button')].find(b=>/All jama/.test(b.textContent)).click()");
  check('offline pill', await t.until(`${text}.includes("You're offline")`));
  await sleep(300);
  await t.close();
  const o = await b.tab();
  await o.offline(true);
  await o.go();
  check('opens offline with pins', await o.until("!!document.querySelector('.beacon-count')"));
  await sleep(500);
  console.log('offline pill:', await o.ev("[...document.querySelectorAll('[role=status]')].map(e=>e.innerText).join('|')"));
  await o.shot('offline.png');
  await o.ev(btn('Host a Jama') + '.click()');
  check('host form opens offline', await o.until("!!document.querySelector('#create-title')"));
  const next = async () => {
    await o.ev("document.querySelector('button[form=host-form]').click()");
    await sleep(250);
  };
  await next();
  await o.ev(
    "(()=>{const e=document.querySelector('#location-name');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Library');e.dispatchEvent(new Event('input',{bubbles:true}))})()",
  );
  await next();
  check('publish disabled offline', await o.ev(btn('Publish') + '.disabled'));
  await sleep(300);
  await o.shot('host-offline.png');
  await o.offline(false);
  check('publish enabled when back', await o.until('!' + btn('Publish') + '.disabled'));
  await o.close();
  // shared link far away, not in the area
  const far = { ...st.rows()[1], id: '11111111-1111-4111-8111-111111111111', latitude: 48.8566, longitude: 2.3522, location_name: 'Paris spot' };
  const base = st.hook;
  st.hook = (p, u, q) =>
    p.includes('/prayers') && q.method === 'GET'
      ? (urls.push(decodeURIComponent(u.search)), { body: [...st.rows(), ...(u.search.includes(far.id) ? [far] : [])] })
      : base(p, u, q);
  const d = await b.tab();
  await d.go('/?b=' + far.id);
  check('shared link opens a far-away beacon', await d.until(`${text}.includes('Paris spot')`));
  await sleep(1500);
  check(
    'area moved to Paris and kept it',
    urls.at(-1).includes('latitude.gte.48') && urls.at(-1).includes(far.id) && (await d.ev(`${text}.includes('Paris spot')`)),
    urls.at(-1).slice(0, 260),
  );
  await d.shot('deeplink.png');
  await d.close();
  const e = await b.tab();
  await e.go('/?b=22222222-2222-4222-8222-222222222222');
  check('ended link says so', await e.until(`${text}.includes('has ended or was cancelled')`));
  await e.close();
  console.log(
    b.logs
      .filter((l) => !/WebSocket|favicon/.test(l))
      .slice(0, 8)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
