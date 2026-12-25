// Hosting in the right place, and inviting people straight afterwards.
import { AXE, check, crashed, fakePush, finish, id, loadAxe, look, mode, open, part, sleep, text } from './page.mjs';

const HERE = [51.5074, -0.1278, 20];
const LEEDS = [53.7974, -1.5437];
const location = { rough: [51.52, -0.1, 3000], invite: HERE }[part] ?? null;
const b = await open({
  ...look,
  location,
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('install_nudge_dismissed','1');" +
    // As if they'd chosen to look around first.
    (part === 'asked' ? "if(!sessionStorage.seen){sessionStorage.seen=1;localStorage.setItem('location_later','1')}" : '') +
    // Sharing only finishes when the page is told to.
    'navigator.share=()=>new Promise((yes,no)=>{window.shared=yes;window.dismissed=()=>no(new DOMException("","AbortError"))});navigator.canShare=()=>true;' +
    fakePush(),
});
const st = b.srv.state;
const sent = [];
const made = { ...st.rows()[1], id: id(70), location_name: 'Common room', attendee_count: 1 };
st.hook = (p, u, q) => {
  if (p.includes('create_prayer')) {
    let body = '';
    q.on('data', (d) => (body += d));
    q.on('end', () => sent.push(JSON.parse(body).beacon));
    return { delay: 200, body: { prayer: made, host_token: 'h1' } };
  }
  if (p.includes('/rest/v1/prayers')) return { body: [...st.rows(), ...(sent.length ? [made] : [])] };
  if (p.includes('/geocoding/')) {
    const leeds = {
      id: 'c',
      text: 'Leeds',
      place_name: 'Leeds, United Kingdom',
      center: [LEEDS[1], LEEDS[0]],
      place_type: ['municipality'],
      relevance: 1,
    };
    return { body: { features: [{ ...leeds, properties: { place_designation: 'city' } }] } };
  }
  return null;
};
const top = "(document.querySelector('[data-sheet]:not([hidden])')??document)";
const btn = (x) =>
  `[...${top}.querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(x)})||b.ariaLabel===${JSON.stringify(x)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x, ms = 450) => {
  await t.ev(btn(x) + '.click()');
  await sleep(ms);
};
const next = async () => {
  await t.ev("document.querySelector('button[form=host-form]').click()");
  await sleep(400);
};
const type = (sel, v) =>
  t.ev(
    `(()=>{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
const title = () => t.ev("document.querySelector('#create-title')?.textContent");
const says = (x) => t.ev(`${text}.includes(${JSON.stringify(x)})`);
const near = (beacon, [lat, lng], within) => Math.hypot(beacon?.latitude - lat, beacon?.longitude - lng) < within;
/** Whether a finger on the middle of it would land on it, with all of it on the screen. */
const inReach = (x) =>
  t.ev(
    `(()=>{const e=${btn(x)};if(!e)return false;const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&[r.top+4,(r.top+r.bottom)/2,r.bottom-4].every(y=>e.contains(document.elementFromPoint(r.x+r.width/2,y)))})()`,
  );
const toWhere = async () => {
  await click('Host a Jama', 900);
  await next();
  await type('#location-name', 'Common room');
};
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(1200);
  if (part === 'nowhere') {
    await toWhere();
    check('says it does not know where they are', await says("We don't know where you are"));
    check('no point asking again once refused', await t.ev(`!${btn('Use my location')}`));
    await next();
    check('will not go on without a real spot', (await title()) === 'Where will you be?' && (await says('so nobody goes to the wrong place')));
    check('and leads to fixing it', (await t.ev('document.activeElement.id')) === 'move-pin');
    await t.shot('blocked.png');
    await click('Move the pin', 900);
    check('offers searching when it could be far away', await says('Search for it first'));
    await t.ev(
      "(()=>{const m=document.querySelector('.leaflet-container').getBoundingClientRect(),o={bubbles:true,clientX:m.x+90,clientY:m.y+500};const e=document.elementFromPoint(o.clientX,o.clientY);for(const n of ['mousedown','mouseup','click'])e.dispatchEvent(new MouseEvent(n,o))})()",
    );
    await sleep(500);
    await click('Done', 700);
    check('then knows', (await says('The pin is where you put it')) && !(await says('so nobody goes to the wrong place')));
    check('what was typed is still there', (await t.ev("document.querySelector('#location-name').value")) === 'Common room');
    await next();
    check('and goes on', (await title()) === 'Ready to share?');
    await next();
    await sleep(600);
    check('publishes once', sent.length === 1, sent);
    // Leaving it there after a look at the map is an answer too.
    await click('All jama', 600);
    await toWhere();
    await click('Move the pin', 700);
    await click('Done', 600);
    await next();
    check('confirming the spot is enough', (await title()) === 'Ready to share?', await title());
  }
  if (part === 'rough') {
    await toWhere();
    check('a rough location is not trusted', (await says('We only know roughly where you are')) && (await says('3.0 km')));
    await next();
    check('nor published', (await title()) === 'Where will you be?' && (await says('so nobody goes to the wrong place')));
    await t.shot('rough.png');
    await t.locate(HERE);
    check('a better one moves the pin', await t.until(`${text}.includes('The pin is where you are now')`));
    check('and clears the complaint', !(await says('so nobody goes to the wrong place')));
    await next();
    await next();
    await sleep(600);
    check('publishes where they are', near(sent[0], HERE, 0.0002), sent);
    await click('All jama', 600);
    await toWhere();
    await click('Move the pin', 700);
    await click('Done', 600);
    await t.locate([51.51, -0.12, 5]);
    await sleep(900);
    check('one they have placed is left alone', await says('The pin is where you put it'));
  }
  if (part === 'asked') {
    await toWhere();
    check('offers their location first', await t.ev(`!!${btn('Use my location')}`));
    await t.locate(HERE);
    await click('Use my location');
    check('and uses it', await t.until(`${text}.includes('The pin is where you are now')`));
    await next();
    check('without moving the pin by hand', (await title()) === 'Ready to share?');
  }
  if (part === 'search') {
    await toWhere();
    await click('Move the pin', 700);
    await click('Find a place', 600);
    await type('input[type=search]', 'leeds');
    await t.until(`${text}.includes('United Kingdom')`);
    await t.ev("document.querySelector('[role=search]').requestSubmit()");
    await sleep(900);
    check('searching while hosting puts the pin there', await says('Drag the pin'));
    await click('Done', 700);
    check('and comes back to the form', (await t.ev("document.querySelector('#location-name').value")) === 'Common room');
    await next();
    await next();
    await sleep(600);
    check('publishes there', near(sent[0], LEEDS, 0.0002), sent);
    // The other way round: a form put aside, then a search from the map.
    await click('All jama', 600);
    await toWhere();
    await t.ev("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(500);
    await click('Find a place', 600);
    await t.ev(btn('Close') + '.click()');
    await sleep(500);
    check('closing the search leaves them on the map', await t.ev(`!!${btn('Host a Jama')}`));
    await click('Find a place', 600);
    await type('input[type=search]', 'leeds');
    await t.until(`${text}.includes('United Kingdom')`);
    await t.ev("document.querySelector('[role=search]').requestSubmit()");
    await sleep(900);
    await toWhere();
    check('the middle of a city is not a spot', await says('middle of the place you searched for'));
    await next();
    check('so it has to be marked', (await title()) === 'Where will you be?');
  }
  if (part === 'invite') {
    await toWhere();
    await next();
    await next();
    await t.until(`${text}.includes('is live')`);
    await sleep(900);
    check('inviting people is in reach', await inReach('Invite people'));
    check('nothing gets in the way of it', await t.ev("!document.querySelector('#push-nudge-title')"));
    await t.shot('invite.png');
    await click('Invite people');
    await t.ev('window.dismissed()');
    await sleep(400);
    check('nor when they change their mind', await t.ev("!document.querySelector('#push-nudge-title')"));
    await click('Invite people');
    await t.ev('window.shared()');
    check('notifications are offered once they have', await t.until("!!document.querySelector('#push-nudge-title')"));
    await sleep(400);
    check('still without covering it', await inReach('Invite people'));
    await t.shot('offered.png');
    await click('Not now');
    // Someone who closes it instead has moved on.
    await t.ev("localStorage.removeItem('push_nudge_dismissed')");
    await click('All jama', 600);
    await toWhere();
    await next();
    await next();
    await sleep(1500);
    check('waits again', await t.ev("!document.querySelector('#push-nudge-title')"));
    await click('All jama', 600);
    check('and is offered after closing the details', await t.ev("!!document.querySelector('#push-nudge-title')"));
    check('without covering the list button', await inReach('Host a Jama'));
  }
  if (part === 'axe') {
    await loadAxe(t);
    const scan = async (name) => {
      const found = await t.ev(AXE);
      check('no accessibility problems: ' + name, found === '[]', found);
    };
    await toWhere();
    await next();
    await scan('a pin that has to be placed');
    await click('Move the pin', 700);
    await click('Done', 600);
    await next();
    await next();
    await t.until(`${text}.includes('is live')`);
    await sleep(5000);
    await scan('details with their button');
    await click('All jama', 600);
    await scan('the notifications card');
    await click('Not now');
    await click('Menu', 300);
    await click("My jama'ahs", 900);
    await scan('my jamaahs');
    await t.shot('mine.png');
  }
  const problems = b.logs.filter((l) => !/WebSocket/.test(l));
  check('nothing went wrong on the way', problems.length === 0, problems.slice(0, 3));
} catch (e) {
  crashed(e);
}
await finish(b);
