// Mosques, prayer times and what shows when nothing is on.
import { check, crashed, finish, id, look, mode, open, part, sleep, text } from './page.mjs';

const clock = (iso) =>
  `(()=>{const D=Date,off=new D(${JSON.stringify(iso)}).getTime()-D.now();const N=function(...a){return new.target?Reflect.construct(D,a.length?a:[D.now()+off],new.target):new D(D.now()+off).toString()};N.prototype=D.prototype;N.now=()=>D.now()+off;N.parse=D.parse;N.UTC=D.UTC;window.Date=N})();`;
const at = part === 'night' ? '2026-12-24T23:30:00Z' : '2026-12-24T12:30:00Z';
const useClock = part === 'times' || part === 'night' || part === 'quiet';
const b = await open({ ...look, location: null, before: "localStorage.setItem('has_font','1');" + (useClock ? clock(at) : '') });
const st = b.srv.state;
const base = st.rows()[0];
let rows =
  part === 'quiet' || useClock
    ? []
    : [
        {
          ...base,
          id: '00000000-0000-4000-8000-000000000001',
          location_name: 'Place 1',
          latitude: 51.5074,
          longitude: -0.1278,
          iqamah_time: new Date(Date.now() + 9e5).toISOString(),
        },
      ];
st.hook = (p) => (p.includes('/prayers') ? { body: rows } : null);
const btn = (t) =>
  `[...(document.querySelector('[data-sheet]:not([hidden])')??document).querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(t)})||b.ariaLabel===${JSON.stringify(t)})&&b.offsetParent)`;
const t = await b.tab();
const click = async (x) => {
  await t.ev(btn(x) + '.click()');
  await sleep(500);
};
const over = () => t.ev('document.documentElement.scrollWidth>innerWidth');
const dots = () => t.ev("document.querySelectorAll('.mosque-dot').length");
const listed = () => t.ev("document.querySelectorAll('[data-mosque]').length");
try {
  await t.go();
  await t.until(`${text}.includes('Closest mosques')`);
  await sleep(900);
  if (part === 'map') {
    check('mosques drawn', (await dots()) > 0, await dots());
    check(
      "jama'ah on top",
      await t.ev(
        "(()=>{const z=e=>+e.style.zIndex;const j=Math.max(...[...document.querySelectorAll('.leaflet-marker-icon.beacon-icon')].map(z));return j>Math.max(...[...document.querySelectorAll('.mosque-icon')].map(z))})()",
      ),
    );
    check(
      "list still leads with the jama'ah",
      await t.ev(
        "(()=>{const a=document.querySelector('[data-beacon]'),m=document.querySelector('[data-mosque]');return !!(a.compareDocumentPosition(m)&4)})()",
      ),
    );
    check('no next prayer card while something is on', await t.ev(`!${text}.includes('begins at')`));
    check('three to start with', (await listed()) === 3, await listed());
    await t.shot(mode + '-home.png');
    await click('Show more mosques');
    check('then ten', (await listed()) === 10, await listed());
    check('nothing spills sideways', !(await over()));
    const name = await t.ev("document.querySelector('[data-mosque] .font-semibold').textContent");
    await t.ev("document.querySelector('[data-mosque]').click()");
    await t.until("!!document.querySelector('#beacon-title')");
    await sleep(1200);
    check('opens it', await t.ev(`document.querySelector('#beacon-title').textContent.includes(${JSON.stringify(name)})`), name);
    check('marked on the map', (await t.ev("document.querySelectorAll('.mosque-dot.selected').length")) === 1);
    check('directions', await t.ev("[...document.querySelectorAll('a')].some(a=>/maps\\/dir.*destination=5/.test(a.href)&&a.offsetParent)"));
    check(
      'credits OpenStreetMap',
      await t.ev(
        "!!document.querySelector('a[href=\"https://www.openstreetmap.org/copyright\"]')&&[...document.querySelectorAll('a')].some(a=>/openstreetmap.org\\/(node|way|relation)\\/\\d+$/.test(a.href))",
      ),
    );
    await t.shot(mode + '-mosque.png');
    check('details fit', !(await over()));
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(500);
    check(
      'escape closes, back to its row',
      await t.ev("!document.querySelector('#beacon-title')&&document.activeElement.hasAttribute('data-mosque')"),
    );
    await t.ev("document.querySelector('.mosque-dot').click()");
    await sleep(900);
    check('tapping a marker opens it', await t.ev("!!document.querySelector('.mosque-dot.selected')&&!!document.querySelector('#beacon-title')"));
    await t.ev("document.querySelector('.beacon-pin').click()");
    await t.until("!!document.querySelector('.beacon-pin.selected')");
    await sleep(600);
    check(
      "a jama'ah replaces it",
      await t.ev("!document.querySelector('.mosque-dot.selected')&&document.querySelector('.home-sheet').innerText.includes('Place 1')"),
      await t.ev(
        "[document.querySelectorAll('.mosque-dot.selected').length,document.querySelector('#beacon-title')?.innerText,document.querySelector('.home-sheet').innerText.slice(0,200)]",
      ),
    );
    await t.ev(`(${btn('All jama')}??document.querySelector('[aria-label=Close]')).click()`);
    await sleep(600);
    check('and closes to the list', await t.ev("!document.querySelector('#beacon-title')"));
    await t.ev("document.querySelector('[data-mosque]').click()");
    await sleep(1200);
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await sleep(500);
    await click('Host a Jama');
    await sleep(600);
    const opened = await t.ev("(()=>{const m=document.querySelector('.mosque-dot');if(!m)return 'none';m.click();return 'tapped'})()");
    await sleep(500);
    check("hosting: a tap doesn't open a mosque", opened === 'tapped' && (await t.ev("!document.querySelector('.mosque-dot.selected')")), opened);
    await t.ev("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
  }
  if (part === 'zoom') {
    const near = await dots();
    for (let i = 0; i < 3; i++) {
      await t.ev("document.querySelector('.leaflet-control-zoom-out').click()");
      await sleep(500);
    }
    await sleep(500);
    check('hidden when zoomed out', (await dots()) === 0, [near, await dots()]);
    for (let i = 0; i < 3; i++) {
      await t.ev("document.querySelector('.leaflet-control-zoom-in').click()");
      await sleep(500);
    }
    await sleep(500);
    check('back when zoomed in', (await dots()) === near, [near, await dots()]);
  }
  if (part === 'quiet') {
    check('offers the next prayer', await t.ev(`/Asr begins at 13:39/.test(${text})`), await t.ev(text));
    check('claims no end for Dhuhr', await t.ev(`!/ends/.test(${text})`));
    check('and mosques', (await listed()) === 3);
    await t.shot(mode + '-quiet.png');
    check('fits', !(await over()));
    await t.ev(`[...document.querySelectorAll('button')].find(b=>/begins at/.test(b.textContent)).click()`);
    check('opens the times', await t.until("!!document.querySelector('#times-title')"));
  }
  if (part === 'times' || part === 'night') {
    if (mode === 'wide') await t.ev("document.querySelector('[aria-label=Menu],[aria-haspopup]').click()");
    else await t.ev("document.querySelector('[aria-label=Menu],[aria-haspopup]').click()");
    await sleep(300);
    await click('Prayer times');
    await t.until("!!document.querySelector('#times-title')");
    await sleep(500);
    const rowsT = () =>
      t.ev("[...document.querySelector('[data-sheet]:not([hidden])').querySelectorAll('li')].map(l=>l.innerText.replace(/\\s+/g,' '))");
    const r = await rowsT();
    check('six rows', r.length === 6, r);
    check('says calculated', await t.ev(`${text}.includes("aren't any mosque's jama'ah times")`));
    const cur = await t.ev("document.querySelector('[data-sheet] [aria-current=time]')?.innerText??''");
    if (part === 'night') {
      check('Isha now, Fajr next', /Isha/.test(cur) && (await t.ev(`/Fajr 0[5-7]:/.test(${text})`)), [cur, r]);
    } else {
      check('Dhuhr now, Asr next', /Dhuhr/.test(cur) && (await t.ev(`/Asr 13:39/.test(${text}.replace(/\\n/g,' '))`)), [cur, r]);
      check('counts down', await t.ev(`/\\d+:\\d\\d/.test(${text})`));
      await t.shot(mode + '-times.png');
      check('times fit', !(await over()));
      await click('Tomorrow');
      const r2 = await rowsT();
      check(
        "tomorrow has Jumu'ah on a Friday",
        r2.some((x) => /Jumu/.test(x)),
        r2,
      );
      check('nothing marked now', await t.ev("!document.querySelector('[data-sheet] [aria-current=time]')"));
      await click('Today');
      await click('Change how');
      await sleep(500);
      await t.ev(
        "(()=>{const s=document.querySelector('[data-sheet] select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'Karachi');s.dispatchEvent(new Event('change',{bubbles:true}))})()",
      );
      await sleep(300);
      const r3 = await rowsT();
      check('changing the method moves the times', r3.join() !== r.join(), r3);
      await t.shot(mode + '-settings.png');
      await click('Reset to default');
      check('and resets', (await rowsT()).join() === r.join());
    }
  }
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
