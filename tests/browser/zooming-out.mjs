// Zooming out quickly on a phone connection: the map is never blank, only blurry for a moment.
import { check, crashed, finish, look, open, part, sleep } from './page.mjs';

const saver = part === 'saver';
const b = await open({
  ...look,
  before:
    "localStorage.setItem('has_font','1');localStorage.setItem('push_nudge_dismissed','1');localStorage.setItem('install_nudge_dismissed','1');" +
    (saver ? "Object.defineProperty(navigator,'connection',{value:{saveData:true,effectiveType:'4g'}});" : ''),
});
const images = [];
b.srv.state.hook = (p) => {
  if (p.startsWith('/tiles')) images.push(p);
  return null;
};
const wider = () => images.filter((p) => p.includes('nolabels'));
const t = await b.tab();
/** Two fingers coming together: about two and a half steps out. */
const pinch = async () => {
  const at = (d) => [
    { x: 120, y: 230 - d, id: 0 },
    { x: 120, y: 230 + d, id: 1 },
  ];
  await t.c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(110) });
  for (let i = 1; i <= 18; i++) {
    await t.c('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(110 - i * 5) });
    await sleep(12);
  }
  await t.c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
/** From now on, in every frame: how much of the map has no image over it, in percent. */
const WATCH = `(()=>{const m=document.querySelector('.leaflet-container').getBoundingClientRect();window.blanks=[];const look=()=>{
  const l=[...document.querySelectorAll('.leaflet-tile-loaded')].filter(e=>e.offsetParent&&+getComputedStyle(e).opacity>.5).map(e=>e.getBoundingClientRect());let n=0;
  for(let i=0;i<10;i++)for(let j=0;j<20;j++){const x=m.left+(i+.5)*m.width/10,y=m.top+(j+.5)*m.height/20;if(!l.some(r=>x>=r.left-1&&x<=r.right+1&&y>=r.top-1&&y<=r.bottom+1))n++}
  blanks.push(n/2);requestAnimationFrame(look)};look()})()`;
try {
  await t.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await t.go();
  await t.until("document.querySelectorAll('[data-beacon]').length>0&&document.querySelectorAll('.leaflet-tile-loaded').length>8");
  await sleep(2500);
  if (saver) {
    check('nothing extra is fetched when saving data', images.length > 8 && !wider().length, wider().length);
  } else {
    const first = images.findIndex((p) => p.includes('nolabels'));
    check('the main map is asked for first', first >= 8 && images.slice(0, first).every((p) => p.includes('/voyager/')), first);
    check(
      'then a few wider ones, in standard size',
      wider().length >= 10 && wider().length <= 40 && !wider().some((p) => p.includes('@2x')),
      wider().length,
    );
    await t.c('Network.emulateNetworkConditions', { offline: false, latency: 170, downloadThroughput: 1.1e6, uploadThroughput: 1e6 });
    await t.ev(WATCH);
    const before = images.length;
    await pinch();
    await sleep(250);
    await pinch();
    await sleep(1500);
    const blanks = await t.ev('blanks');
    check(
      'it zoomed out',
      images.slice(before).some((p) => /\/voyager\/1[0-2]\//.test(p)),
      images.slice(before),
    );
    check('and was never blank', blanks.length > 60 && Math.max(...blanks) === 0, Math.max(...blanks));
    for (let i = 0; i < 6; i++) {
      await pinch();
      await sleep(350);
    }
    await sleep(1000);
    const main = images.filter((p) => p.includes('/voyager/')).map((p) => Number(p.match(/\/voyager\/(\d+)/)[1]));
    check('it stops at the whole world', Math.min(...main) === 3, [...new Set(main)]);
    await t.shot('world.png');
  }
} catch (e) {
  crashed(e);
}
await finish(b);
