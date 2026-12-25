// Notifications: the card, consent, settings, turning off, opening from one, iPhones and when blocked.
import { check, crashed, fakePush, finish, id, look, mode, open, part, sleep, text } from './page.mjs';

// Chrome without a screen has no push service, so the browser's side is stood in for.
const iphone = `Object.defineProperty(navigator,'userAgent',{get:()=>'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1'});delete window.PushManager;addEventListener('beforeinstallprompt',e=>e.stopImmediatePropagation(),true);`;
const b = await open({
  ...look,
  before:
    "localStorage.setItem('has_font','1');" +
    (part === 'iphone' || part === 'iphonejoin'
      ? iphone
      : part === 'nojoin'
        ? 'delete window.PushManager;'
        : part === 'worker' || part === 'push'
          ? ''
          : fakePush(part === 'blocked' || part === 'blockedjoin' ? 'denied' : 'default')),
});
const st = b.srv.state;
const base = st.rows()[0];
const rows = [1, 2].map((i) => ({
  ...base,
  id: id(i),
  location_name: `Place ${i}`,
  latitude: 51.5074 + i * 0.001,
  longitude: -0.1278,
  iqamah_time: new Date(Date.now() + (20 + i) * 6e4).toISOString(),
}));
const far = { ...rows[0], id: id(9), location_name: 'Place 9' };
const saves = [];
let fail = false,
  removed = 0;
st.hook = (p, u, q, body) => {
  if (p.includes('save_push')) return fail ? { status: 400, body: { message: 'No luck.' } } : { body: true };
  if (p.includes('remove_push')) {
    removed++;
    return { body: true };
  }
  if (p.includes('join_prayer')) return { body: { attendee_count: 3, token: 'tok-1' } };
  if (p.includes('leave_prayer')) return { body: 2 };
  if (p.includes('/prayers')) return { body: /id\.eq\.[^,)]*9[,)]/.test(decodeURIComponent(u.search)) ? [...rows, far] : rows };
  return null;
};
const btn = (t) =>
  `[...(document.querySelector('[data-sheet]:not([hidden])')??document).querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(t)})||b.ariaLabel===${JSON.stringify(t)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x, ms = 500) => {
  await t.ev(btn(x) + '.click()');
  await sleep(ms);
};
const over = () => t.ev('document.documentElement.scrollWidth>innerWidth');
const spy =
  "window.sent=[];const f=window.fetch;window.fetch=(u,o)=>{if(/_push/.test(String(u)))window.sent.push([String(u).split('/').pop(),JSON.parse(o.body)]);return f(u,o)};0";
const last = () => t.ev('window.sent.at(-1)');
const sheet = () => t.ev("document.querySelector('[data-sheet]:not([hidden])')?.innerText??''");
const sw = (l, on) =>
  t.ev(`[...document.querySelectorAll('[role=switch]')].find(b=>b.textContent.includes(${JSON.stringify(l)}))${on ? '.click()' : '.ariaChecked'}`);
const menu = async () => {
  await t.ev("document.querySelector('header [aria-label=Menu]').click()");
  await sleep(300);
};
try {
  await t.go();
  await t.until("!!document.querySelector('[data-beacon]')");
  await sleep(900);
  await t.ev(spy);
  if (part === 'join') {
    await t.ev("document.querySelector('[data-beacon]').click()");
    await t.until("!!document.querySelector('#beacon-title')");
    await sleep(600);
    await click('Count me in', 900);
    check('offered after joining', await t.ev("!!document.querySelector('#push-nudge-title')"));
    check('without asking yet', (await t.ev('window.asked')) === 0);
    await t.shot(mode + '-card.png');
    await click('Set up notifications', 900);
    check('explains first', /What we'd store/.test(await sheet()) && (await t.ev('window.asked')) === 0);
    await t.shot(mode + '-consent.png');
    check('consent fits', !(await over()));
    check('nothing sent before agreeing', (await t.ev('window.sent.length')) === 0);
    await click('Agree and turn on', 900);
    const [fn, a] = (await last()) ?? [];
    check('then asks and saves', (await t.ev('window.asked')) === 1 && fn === 'save_push', [fn]);
    check('always visible messages, right key', (await t.ev('window.subbed')) === 65);
    check('proves what was joined', JSON.stringify(a?.beacons) === JSON.stringify([{ id: id(1), token: 'tok-1' }]), a);
    check(
      'sensible choices',
      a?.settings.reminder_minutes === 15 &&
        a.settings.quiet_from === '22:00' &&
        a.settings.timezone === 'Europe/London' &&
        a.device_secret.length === 64,
      a?.settings,
    );
    check('settings show', /Remind me/.test(await sheet()));
    await sleep(300);
    await t.shot(mode + '-settings.png');
    check('settings fit', !(await over()));
    await sw('People joining', 1);
    await sleep(500);
    check('a switch saves', (await last())[1].settings.joins === false);
    await t.ev(
      "(()=>{const s=document.querySelector('[data-sheet] select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'');s.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await sleep(500);
    check('no reminders', (await last())[1].settings.reminder_minutes === null);
    fail = true;
    await sw('Hide details', 1);
    await sleep(600);
    check(
      'a failed change is undone and explained',
      (await sw('Hide details')) === 'false' && /No luck/.test(await sheet()),
      await sw('Hide details'),
    );
    fail = false;
    await sw('Hide details', 1);
    await sleep(500);
    check('and can be retried', (await sw('Hide details')) === 'true' && !/No luck/.test(await sheet()));
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(400);
    await t.ev("document.querySelectorAll('[data-beacon]')[1]?.click()");
    await sleep(900);
    const n = await t.ev('window.sent.length');
    await click('Count me in', 1000);
    const c = await last();
    check('joining another tells the server', (await t.ev('window.sent.length')) === n + 1 && c[1].beacons.length === 2, c?.[1].beacons);
    check('without another card', await t.ev("!document.querySelector('#push-nudge-title')"));
    await menu();
    await click('Notifications', 900);
    await click('Turn everything off', 900);
    check('off removes it', removed === 1 && (await last())[0] === 'remove_push' && /What we'd store/.test(await sheet()));
    check('and is forgotten here', await t.ev("localStorage.getItem('push')===null"));
  }
  if (part === 'nojoin' || part === 'iphonejoin' || part === 'blockedjoin') {
    await t.ev("document.querySelector('[data-beacon]').click()");
    await t.until("!!document.querySelector('#beacon-title')");
    await sleep(600);
    await click('Count me in', 1200);
    const c = await t.ev("!!document.querySelector('#push-nudge-title')");
    check(part === 'iphonejoin' ? 'card on an iPhone in Safari' : 'no card where they cannot work', c === (part === 'iphonejoin'));
    if (part === 'iphonejoin') {
      await click('Set up notifications', 900);
      check('leads to the home screen steps', /Share button/.test(await sheet()));
    }
  }
  if (part === 'open') {
    await menu();
    check('in the menu for everyone', await t.ev(`!!${btn('Notifications')}`));
    await click('How it works', 900);
    check('and in the help', /Notifications/.test(await sheet()));
    await t.ev("(()=>{const n=document.querySelector('[data-sheet]:not([hidden]) ol span');for(let i=0;i<5;i++)n.click()})()");
    await sleep(400);
    check('the trial taps do nothing now', await t.ev(`!${text}.includes('You can now try')`));
  }
  if (part === 'refuse') {
    await menu();
    await click('Notifications', 900);
    await t.ev("window.answer='denied'");
    await click('Agree and turn on', 800);
    check('says it is blocked', /blocked for this app/.test(await sheet()));
    check('nothing was sent', (await t.ev('window.sent.length')) === 0);
  }
  if (part === 'blocked') {
    await menu();
    await click('Notifications', 900);
    check('explains', /blocked for this app/.test(await sheet()) && !/Agree/.test(await sheet()));
    await t.shot(mode + '-blocked.png');
  }
  if (part === 'iphone') {
    await menu();
    await click('Notifications', 900);
    check(
      'says to add the app',
      /home screen/.test(await sheet()) && /Share button/.test(await sheet()) && !/Agree/.test(await sheet()),
      await sheet(),
    );
    await t.shot(mode + '-iphone.png');
    check('fits', !(await over()));
  }
  if (part === 'offline') {
    await menu();
    await click('Notifications', 900);
    await click('Agree and turn on', 900);
    await t.offline(true);
    await sleep(400);
    check('says offline', /You're offline/.test(await sheet()));
    await click('Turn everything off', 900);
    check('off straight away', /What we'd store/.test(await sheet()));
    check('remembers to tell the server', await t.ev("JSON.parse(localStorage.getItem('push')).settings===null"));
    await t.offline(false);
    await t.go();
    await t.until("!!document.querySelector('[data-beacon]')");
    check('and does next time', (await t.until("localStorage.getItem('push')===null", 9000)) && removed === 1, removed);
  }
  if (part === 'worker') {
    // the real service worker, given a real push by Chrome's own tools
    await t.until('navigator.serviceWorker.ready.then(()=>true)');
    await t.c('Browser.grantPermissions', { permissions: ['notifications'] }).catch(() => {});
    await t.ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open-beacon',id:${JSON.stringify(id(2))}}}))`);
    await sleep(1200);
    check(
      'opens the one it is about',
      await t.ev("document.querySelector('.home-sheet').innerText.includes('Place 2')&&!!document.querySelector('#beacon-title')"),
    );
    await t.ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open-beacon',id:${JSON.stringify(id(9))}}}))`);
    check('even one that was not loaded', await t.until("document.querySelector('.home-sheet').innerText.includes('Place 9')"));
    await t.ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open-beacon',id:${JSON.stringify(id(7))}}}))`);
    check('or says it has gone', await t.until(`${text}.includes('has ended or was cancelled')`));
    await t.ev("document.querySelector('[data-sheet]:not([hidden]) [aria-label=Close]').click()");
    await sleep(500);
    await click('All jama', 500).catch(() => {});
    await click('Host a Jama', 900);
    await t.ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'open-beacon',id:${JSON.stringify(id(1))}}}))`);
    await sleep(1200);
    check('from the middle of hosting', await t.ev("document.querySelector('.home-sheet').innerText.includes('Place 1')"));
  }
  if (part === 'push') {
    await t.until('navigator.serviceWorker.ready.then(r=>!!r.active)');
    await b.send('Browser.grantPermissions', { origin: b.srv.O, permissions: ['notifications'] }).catch((e) => console.log('grant', e.message));
    await t.c('ServiceWorker.enable');
    await sleep(500);
    console.log('registrations', [...b.regs].join(), await t.ev('Notification.permission'));
    const show = async (data) => {
      for (const r of b.regs)
        await t.c('ServiceWorker.deliverPushMessage', { origin: b.srv.O, registrationId: r, data }).catch((e) => console.log('deliver', e.message));
      await sleep(700);
      return t.ev('navigator.serviceWorker.ready.then(r=>r.getNotifications()).then(l=>l.map(n=>[n.title,n.body,n.tag,n.data.url]))');
    };
    const l = await show(
      JSON.stringify({
        web_push: 8030,
        notification: { title: 'Asr in 15 min', body: '16:15 at Library', tag: id(1), navigate: 'https://jamaah-beacon.vercel.app/?b=' + id(1) },
      }),
    );
    check('the real worker shows it', l.length === 1 && l[0][0] === 'Asr in 15 min' && l[0][3].endsWith(id(1)), l);
    const l2 = await show(JSON.stringify({ web_push: 8030, notification: { title: 'Asr is now at 16:25', body: 'x', tag: id(1), navigate: '/' } }));
    check('a newer one takes its place', l2.length === 1 && /16:25/.test(l2[0][0]), l2);
    const l3 = await show('garbage');
    check(
      'unreadable ones still show',
      l3.some((n) => n[0] === "Jama'ah Beacon"),
      l3,
    );
  }
  console.log(
    b.logs
      .filter((l) => !/WebSocket|Notifications not saved|removed from the server later/.test(l))
      .slice(0, 4)
      .join('\n'),
  );
} catch (e) {
  crashed(e);
}
await finish(b);
