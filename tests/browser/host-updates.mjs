// Short updates from hosts.
import { AXE, check, crashed, fakePush, finish, id, loadAxe, look, open, part, sleep } from './page.mjs';

const b = await open({
  ...look,
  before:
    `localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');if(!localStorage.joined_prayers)localStorage.setItem('joined_prayers',${JSON.stringify(JSON.stringify({ [id(1)]: { role: 'host', token: 'tok' } }))});` +
    fakePush() +
    (part === 'settings'
      ? `if(!localStorage.push){localStorage.setItem('perm','granted');localStorage.setItem('push',${JSON.stringify(JSON.stringify({ secret: 's'.repeat(64), settings: { reminder: 15, changes: true, joins: true, quiet: null, hideDetails: false }, savedAt: Date.now() }))});}`
      : ''),
});
const st = b.srv.state;
const base = st.rows()[0];
const T = new Date(Date.now() - 12 * 6e4).toISOString();
const row = (i, name, x) => ({
  ...base,
  id: id(i),
  location_name: name,
  latitude: 51.5074 + i * 0.0006,
  longitude: -0.1278,
  iqamah_time: new Date(Date.now() + (20 + i * 10) * 6e4).toISOString(),
  regular_id: null,
  repeat_days: null,
  photo_updated_at: null,
  updates_changed_at: null,
  ...x,
});
const rows = [row(1, 'Hall', {}), row(2, 'Park', { updates_changed_at: T })];
const U = (i, body) => ({ id: id(200 + i), body, created_at: T });
let mine = [],
  theirs = [U(2, "It's busy, please come early"), U(1, 'مرحبا، استخدموا الباب الجانبي')],
  refuse = null,
  down = false;
st.hook = (p) => {
  if (p.includes('get_updates')) return down ? { status: 500, body: { message: 'x' } } : { body: theirs };
  if (p.includes('send_update')) {
    if (refuse) return { status: 400, body: { message: refuse } };
    mine = [U(9, 'Use the side entrance'), ...mine];
    return { body: mine };
  }
  if (p.includes('delete_update')) {
    mine = [];
    return { body: mine };
  }
  if (p.includes('report_update')) return { body: false };
  if (p.includes('save_push')) return { body: true };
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
const all = () => t.ev('document.body.innerText');
const put = (v) =>
  t.ev(
    `(()=>{const e=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
  );
const mid = (x) => t.ev(btn(x) + ".scrollIntoView({block:'center'})");
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(900);
  await t.ev(spy);
  if (part === 'host') {
    await openIt('Hall');
    check('nothing shown to begin with', !/What you've sent/.test(await all()) && !(await sent('get_updates')));
    await click('Send an update');
    let x = await all();
    check('explains who sees it', /anyone who opens this jama'ah can read it/.test(x) && /Nobody can reply/.test(x));
    check('cannot send nothing', await t.ev(btn('Send', 1) + '.disabled'));
    await click('Use the side entrance');
    check('counts down', /119 characters left/.test(await all()), (await all()).match(/\d+ characters left/));
    await mid('Use the side entrance');
    await sleep(300);
    await t.shot('compose.png');
    check('fits', !(await over()));
    refuse = "Updates can't include links, email addresses or phone numbers.";
    await put('Text 07700 900123');
    await click('Send', 900, 1);
    check(
      'refusals are explained, words kept',
      /can't include links/.test(await all()) && (await t.ev("document.querySelector('textarea').value")) === 'Text 07700 900123',
    );
    await mid('Send');
    await t.shot('refused.png');
    refuse = null;
    await click('Use the side entrance');
    await click('Send', 900, 1);
    const a = await sent('send_update');
    check('sent', a.body === 'Use the side entrance' && a.token === 'tok' && a.prayer_id === id(1), a);
    x = await all();
    check('shown, and says so', /What you've sent/.test(x) && /Sent\. It's shown/.test(x));
    await t.ev("document.querySelector('#updates-title').scrollIntoView({block:'center'})");
    await t.shot('sent.png');
    await click('Delete "Use the side entrance"');
    check('deleting asks first', mine.length === 1);
    await click('Tap again to delete "Use the side entrance"', 800);
    check('deleted', !/What you've sent/.test(await all()) && (await sent('delete_update')).token === 'tok');
  }
  if (part === 'guest') {
    await openIt('Park');
    let x = await all();
    check(
      'shown with times',
      /From the host/.test(x) &&
        /please come early/.test(x) &&
        new RegExp(new Date(T).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })).test(x),
      x,
    );
    check('no way to send one', !/Send an update/.test(x));
    await t.shot('guest.png');
    check('fits', !(await over()));
    await click('All jama', 600).catch(() => {});
    theirs = [...theirs, U(3, 'Third'), U(4, 'Fourth')];
    await openIt('Park');
    check('newest two first', !/Third/.test(await all()));
    await click('Show 2 earlier');
    check('then the rest', /Third/.test(await all()) && /Fourth/.test(await all()));
    check('right to left', (await t.ev("getComputedStyle([...document.querySelectorAll('[dir=auto]')][1]).direction")) === 'rtl');
    await click(`Report "It's busy, please come early"`);
    await click(`Tap again to report "It's busy, please come early"`, 700);
    check(
      'gone here at once, and reported',
      !/please come early/.test(await all()) &&
        (await sent('report_update')).update_id === id(202) &&
        (await sent('report_update')).device_id.length >= 8,
    );
    await t.go();
    await t.until("!!document.querySelector('[data-beacon]')");
    await sleep(900);
    await openIt('Park');
    check('and stays gone', !/please come early/.test(await all()) && /From the host/.test(await all()));
    await click('All jama', 600).catch(() => {});
    down = true;
    await openIt('Park');
    check('says if it could not load', /couldn't be loaded/.test(await all()));
    down = false;
    await click('Try again', 700);
    check('retry works', !/couldn't be loaded/.test(await all()) && /From the host/.test(await all()));
  }
  if (part === 'settings') {
    await t.ev("document.querySelector('header [aria-label=Menu]').click()");
    await sleep(300);
    await click('Notifications', 1000);
    check('on for people from before', (await t.ev(btn('Updates from hosts') + '.ariaChecked')) === 'true');
    await t.shot('settings.png');
    await click('Updates from hosts', 700);
    check(
      'can be switched off',
      (await sent('save_push')).settings.updates === false && (await t.ev(btn('Updates from hosts') + '.ariaChecked')) === 'false',
    );
  }
  if (part === 'axe') {
    await loadAxe(t);
    const scan = async (n) => {
      await sleep(600);
      const r = await t.ev(AXE);
      check('accessible: ' + n, r === '[]', r);
    };
    await openIt('Park');
    await scan('guest');
    await click('All jama', 600).catch(() => {});
    await openIt('Hall');
    await click('Send an update');
    await scan('compose');
    await click('Use the side entrance');
    await scan('chosen');
    refuse = 'No.';
    await click('Send', 700, 1);
    await scan('refused');
    refuse = null;
    await click('Send', 700, 1);
    await scan('sent');
  }
  console.log(
    b.logs
      .filter((l) => !/WebSocket|status of (4|5)00/.test(l))
      .slice(0, 4)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
