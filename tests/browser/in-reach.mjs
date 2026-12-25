// The main button of a jama'ah's details is in view however small the screen.
import { check, crashed, finish, id, open, sleep, text } from './page.mjs';

/** Roughly what's left between Safari's bars on iPhones, then sideways, a tablet, a small laptop and a big screen. */
const SCREENS = [
  [390, 664],
  [375, 553],
  [320, 454],
  [430, 932],
  [664, 390],
  [820, 1100],
  [1280, 600],
  [1440, 900],
];
const b = await open({
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');",
});
const rows = b.srv.state.rows().slice(0, 3);
rows[1] = {
  ...rows[1],
  location_name: 'The multi-faith prayer room on the second floor of the student centre',
  location_notes: 'Go in by the side entrance on the left, up two floors, then follow the signs. Ask at reception if the door is locked.',
  sisters_friendly: false,
  wudu_nearby: false,
};
b.srv.state.hook = (p) => (p.includes('join_prayer') ? { body: { attendee_count: 9, token: 't1' } } : p.includes('/prayers') ? { body: rows } : null);
const btn = (x) =>
  `[...document.querySelectorAll('button')].find(b=>(b.textContent.trim().includes(${JSON.stringify(x)})||b.ariaLabel===${JSON.stringify(x)})&&b.offsetParent)`;
const inReach = (t, x) =>
  t.ev(
    `(()=>{const e=${btn(x)};if(!e)return 'missing';const r=e.getBoundingClientRect();const ok=r.top>=0&&r.bottom<=innerHeight&&[r.top+4,(r.top+r.bottom)/2,r.bottom-4].every(y=>e.contains(document.elementFromPoint(r.x+r.width/2,y)));return ok||[r.top,r.bottom,innerHeight].map(Math.round).join()})()`,
  );
try {
  const t = await b.tab();
  for (const [width, height] of SCREENS) {
    const at = `${width}×${height}`;
    await t.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
    await t.ev('localStorage.removeItem("joined_prayers")').catch(() => {});
    await t.go('/?b=' + id(1));
    await t.until(`!!${btn('Count me in')}`);
    await sleep(700);
    const join = await inReach(t, 'Count me in');
    check(`joining is in reach at ${at}`, join === true, join);
    const time = await t.ev(
      "(()=>{const r=document.querySelector('#beacon-title').getBoundingClientRect();return document.querySelector('#beacon-title').contains(document.elementFromPoint(r.x+20,r.bottom-12))})()",
    );
    check(`and the time still shows at ${at}`, time);
    const credit = await t.ev(
      "(()=>{const r=document.querySelector('.leaflet-control-attribution').getBoundingClientRect();return r.bottom>0&&!!document.elementFromPoint(r.x+r.width-12,r.bottom-8)?.closest('.leaflet-control-attribution')})()",
    );
    check(`and the map credit at ${at}`, credit);
    await t.shot(`${width}.png`);
    if (width === 375) {
      await t.ev(btn('Count me in') + '.click()');
      await t.until(`${text}.includes('counted in')`);
      check('so is the answer', (await inReach(t, "You're counted in")) === true);
      check('and sharing', (await inReach(t, 'Share')) === true);
      check(
        "what the host didn't tick isn't put as a no",
        await t.ev(`/hasn't mentioned a sisters' space or wudu nearby/.test(${text})&&!/No wudu|No sisters/.test(${text})`),
      );
      await t.ev(btn('Show more of the list') + '.click()');
      await sleep(500);
      check('fully open too', (await inReach(t, 'Share')) === true);
      await t.ev("document.querySelector('.sheet-scroll:has(#beacon-title)').scrollTo(0,99999)");
      await sleep(300);
      check('and the end of the details clears it', (await inReach(t, "Report this jama'ah")) === true, await inReach(t, "Report this jama'ah"));
      await t.shot('end.png');
      await t.ev(btn('All jama') + '.click()');
      await sleep(500);
      check('the list has its own button back', (await inReach(t, 'Host a Jama')) === true && (await t.ev(`!${btn('Share')}`)));
    }
  }
} catch (e) {
  crashed(e);
}
await finish(b);
