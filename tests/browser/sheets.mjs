// Swiping sheets away, with real touch events.
import { check, crashed, finish, id, open, session, sleep, uid } from './page.mjs';

const b = await open({
  beacons: 8,
  before: `localStorage.setItem('has_font','1');localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))});`,
});
const rows = b.srv.state.rows();
b.srv.state.hook = (p) =>
  p.includes('/profiles')
    ? { body: [{ id: uid, display_name: 'Test Host', show_name: true }] }
    : p.includes('my_memberships')
      ? { body: [] }
      : p.includes('my_jamaahs')
        ? { body: { hosting: rows.slice(0, 6), regulars: [], joined: rows.slice(2, 8).map((r, i) => ({ ...r, id: 'j' + i })) } }
        : null;
const t = await b.tab();
const btn = (x) =>
  `[...document.querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(x)})||b.ariaLabel===${JSON.stringify(x)})&&b.offsetParent)`;
const S = "document.querySelector('[data-sheet]:not([hidden])')";
const isOpen = () => t.ev(`!!${S}`);
const top = () => t.ev(`Math.round(${S}.firstElementChild.getBoundingClientRect().top)`);
const title = () => t.ev(`${S}?.querySelector('h2')?.textContent`);
const swipe = async (y, dy, { x = 195, dx = 0, steps = 8, gap = 16, hold = 0 } = {}) => {
  await t.c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= steps; i++) {
    await t.c('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / steps, y: y + (dy * i) / steps }] });
    await sleep(gap);
  }
  if (hold) await sleep(hold);
  await t.c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
};
const flick = async (y, dy) => {
  await t.c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
  const sent = [];
  for (let i = 1; i <= 4; i++) {
    sent.push(t.c('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: y + (dy * i) / 4 }] }));
    await sleep(16);
  }
  sent.push(t.c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
  await Promise.all(sent);
  await sleep(500);
};
const menu = async (x) => {
  await t.ev("document.querySelector('[aria-label=Menu]').click()");
  await sleep(200);
  await t.ev(btn(x) + '.click()');
  await sleep(700);
};
const click = async (x) => {
  await t.ev(btn(x) + '.click()');
  await sleep(400);
};
const next = async () => {
  await t.ev("document.querySelector('button[form=host-form]').click()");
  await sleep(400);
};
const type = (v) =>
  t.ev(
    `(()=>{const e=document.querySelector('#location-name');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
try {
  await t.c('Emulation.setTouchEmulationEnabled', { enabled: true });
  await t.go();
  await t.until("!!document.querySelector('.beacon-count')");
  await sleep(1800);
  await menu('Your account');
  await sleep(500);
  let y = await top();
  await swipe(y + 14, 40, { hold: 150 });
  check('a small pull springs back', (await isOpen()) && (await top()) === y, await isOpen());
  await swipe(y + 14, 220, { hold: 150 });
  check('account closes by its bar', !(await isOpen()));
  check('home is back', await t.ev(`!!${btn('Host a Jama')}`));
  await menu('Your account');
  y = await top();
  check('opens again in place', y > 80 && y < 700, y);
  await flick(y + 120, 90);
  check('a flick on the content closes it', !(await isOpen()));
  await menu('How it works');
  y = await top();
  await swipe(y + 200, 220);
  check('help closes', !(await isOpen()));
  await menu('Your account');
  await click("My jama'ahs");
  await sleep(700);
  y = await top();
  await swipe(600, -300);
  const sc = () => t.ev(`Math.round([...${S}.querySelectorAll('*')].find(e=>e.scrollTop>0)?.scrollTop??0)`);
  const s1 = await sc();
  check('swiping up scrolls it', s1 > 50 && (await isOpen()), s1);
  await swipe(400, 120, { hold: 150 });
  check('swiping down scrolls back first', (await isOpen()) && (await sc()) < s1 && (await top()) === y, [await isOpen(), await sc()]);
  await swipe(y + 14, 220);
  check('the bar still closes it when scrolled', !(await isOpen()));
  await click('Host a Jama');
  await sleep(700);
  y = await top();
  await swipe(y + 150, 20, { dx: 120 });
  check('sideways does nothing', (await isOpen()) && (await top()) === y);
  await swipe(y + 14, 220);
  check('untouched hosting closes', !(await isOpen()) && (await t.ev(`!!${btn('Host a Jama')}`)));
  await click('Host a Jama');
  await sleep(500);
  await next();
  await type('Library');
  y = await top();
  await swipe(y + 60, 260);
  check('part-way hosting closes', !(await isOpen()));
  check('and says it can be carried on', await t.ev(`!!${btn('Carry on hosting')}`));
  check('no stray pin on the map', await t.ev("!document.querySelector('.draft')"));
  await t.shot('aside.png');
  await click('Carry on hosting');
  await sleep(500);
  check(
    'comes back as it was',
    (await title()) === 'Where will you be?' && (await t.ev("document.querySelector('#location-name').value")) === 'Library',
    await title(),
  );
  await next();
  check('on to the preview', (await title()) === 'Ready to share?');
  y = await top();
  await swipe(y + 300, 260);
  check('preview closes by swiping', !(await isOpen()));
  await click('Carry on hosting');
  await sleep(400);
  await click('Change when');
  await click('Back');
  check('back from a change returns to the preview', (await title()) === 'Ready to share?');
  await click('Back');
  check('back to where', (await title()) === 'Where will you be?');
  await click('Back');
  check('back to when', (await title()) === 'When are you praying?');
  await click('Cancel');
  check('cancel is reachable from the preview, and clears it', !(await isOpen()) && (await t.ev(`!!${btn('Host a Jama')}`)));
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
