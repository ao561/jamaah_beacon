// Measures a build in headless Chrome, as a mid-range phone on a slow mobile connection. See README.md.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from './server.mjs';
const [what, dist = 'dist', out = `bench/out/${what}.json`] = process.argv.slice(2);
if (!['load', 'smooth'].includes(what))
  throw new Error('Usage: node bench/measure.mjs load|smooth [build folder] [results file]');
fs.mkdirSync(path.dirname(out), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const srv = await start(dist, 4870 + (process.pid % 100));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'));
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${prof}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const bail = setTimeout(() => {
  console.error('TIMEOUT');
  chrome.kill();
  process.exit(1);
}, 110000);
let port;
for (let i = 0; i < 150 && !port; i++) {
  try {
    port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  } catch {
    await sleep(100);
  }
}
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const wait = new Map();
const subs = new Set();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const w = wait.get(m.id);
    wait.delete(m.id);
    m.error ? w[1](new Error(m.error.message)) : w[0](m.result);
  } else subs.forEach((f) => f(m));
};
const send = (method, params = {}, sessionId) =>
  new Promise((a, b) => {
    const id = ++n;
    wait.set(id, [a, b]);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
const PROBE = `(()=>{const m=window.__m={long:0,longest:0};new PerformanceObserver(l=>{for(const e of l.getEntries()){m.long+=Math.max(0,e.duration-50);m.longest=Math.max(m.longest,e.duration)}}).observe({type:'longtask',buffered:true});
new PerformanceObserver(l=>{for(const e of l.getEntries())m.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});
const t=()=>{if(!m.header&&document.querySelector('header'))m.header=performance.now();if(!m.pins&&document.querySelector('.beacon-count'))m.pins=performance.now();if(!m.tile&&document.querySelector('.leaflet-tile-loaded'))m.tile=performance.now();if(!(m.header&&m.pins&&m.tile))requestAnimationFrame(t)};t()})()`;
async function page(ctx, { welcomed }) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId: ctx });
  const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  const c = (m, p) => send(m, p, s);
  await Promise.all([c('Page.enable'), c('Network.enable'), c('Runtime.enable')]);
  await c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await c('Emulation.setCPUThrottlingRate', { rate: 4 });
  await c('Page.addScriptToEvaluateOnNewDocument', {
    source:
      (welcomed ? "localStorage.setItem('welcomed','1');" : '') +
      (process.env.DARK ? "localStorage.setItem('theme','dark');" : '') +
      PROBE,
  });
  return {
    c,
    s,
    ev: async (x) => {
      const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    close: () => send('Target.closeTarget', { targetId }),
  };
}
const slow = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 };
async function visit(ctx, settle = 0) {
  const p = await page(ctx, { welcomed: true });
  await p.c('Network.emulateNetworkConditions', slow);
  let bytes = 0,
    reqs = 0,
    mapImages = 0,
    errors = [];
  const kind = {};
  const sub = (m) => {
    if (m.sessionId !== p.s) return;
    if (m.method === 'Network.responseReceived')
      kind[m.params.requestId] = /\/tiles/.test(m.params.response.url) ? 'tile' : 'app';
    if (m.method === 'Network.loadingFinished') {
      reqs++;
      if (kind[m.params.requestId] === 'tile') mapImages++;
      else bytes += m.params.encodedDataLength;
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 200));
  };
  subs.add(sub);
  await p.c('Page.navigate', { url: srv.O + '/' });
  for (let i = 0; i < 80; i++) {
    await sleep(100);
    if (await p.ev('!!(window.__m&&__m.header&&__m.pins&&__m.tile)').catch(() => false)) break;
  }
  await sleep(700);
  const r = await p.ev(
    `(()=>{const f=performance.getEntriesByName('first-contentful-paint')[0]?.startTime;return {fcp:f,...__m}})()`,
  );
  subs.delete(sub);
  const keep = { bytes, reqs, mapImages };
  await sleep(settle);
  await p.close();
  bytes = keep.bytes;
  reqs = keep.reqs;
  return { ...r, appKB: bytes / 1024, reqs, mapImages: keep.mapImages, errors };
}
const result = {};
try {
  if (what === 'load') {
    srv.state.beacons = 20;
    const cold = [],
      warm = [];
    for (let i = 0; i < 5; i++) {
      const { browserContextId: ctx } = await send('Target.createBrowserContext');
      srv.state.sent = 0;
      const c1 = await visit(ctx, 5000);
      c1.totalKB = srv.state.sent / 1024;
      cold.push(c1);
      srv.state.sent = 0;
      srv.state.log = [];
      const w1 = await visit(ctx, 1000);
      w1.totalKB = srv.state.sent / 1024;
      warm.push(w1);
      result.warmRequests = srv.state.log.slice();
      if (i === 4) {
        const p = await page(ctx, { welcomed: true });
        await p.c('Network.emulateNetworkConditions', { ...slow, offline: true });
        const nav = await p.c('Page.navigate', { url: srv.O + '/' });
        await sleep(800);
        result.offlineRepeatVisit = nav.errorText
          ? 'does not open: ' + nav.errorText
          : await p.ev("!!document.querySelector('header')");
        await p.close();
      }
      await send('Target.disposeBrowserContext', { browserContextId: ctx });
    }
    for (const [k, a] of [
      ['cold', cold],
      ['warm', warm],
    ]) {
      result[k] = {};
      for (const m of ['fcp', 'lcp', 'header', 'tile', 'pins', 'long', 'longest', 'appKB', 'reqs', 'mapImages', 'totalKB'])
        result[k][m] = {
          median: Math.round(med(a.map((x) => x[m] ?? NaN))),
          min: Math.round(Math.min(...a.map((x) => x[m] ?? NaN))),
          max: Math.round(Math.max(...a.map((x) => x[m] ?? NaN))),
        };
      result[k].errors = [...new Set(a.flatMap((x) => x.errors))];
    }
  } else {
    const { browserContextId: ctx } = await send('Target.createBrowserContext');
    for (const count of [5, 100, 300]) {
      srv.state.beacons = count;
      const p = await page(ctx, { welcomed: true });
      await p.c('Page.bringToFront');
      await p.c('Page.navigate', { url: srv.O + '/' });
      for (let i = 0; i < 100; i++) {
        await sleep(100);
        if (await p.ev('!!(window.__m&&__m.pins&&__m.tile)').catch(() => false)) break;
      }
      await sleep(1200);
      const rec = async (act) => {
        await p.ev(
          `window.__f=[];window.__on=true;__m.long=0;__m.longest=0;(()=>{let l=performance.now();const s=(t)=>{__f.push(t-l);l=t;if(__on)requestAnimationFrame(s)};requestAnimationFrame(s)})()`,
        );
        await act();
        const f = await p.ev('__on=false;({f:__f.slice(2),longest:__m.longest})');
        const a = f.f.sort((x, y) => x - y);
        const tot = a.reduce((x, y) => x + y, 0);
        return {
          fps: Math.round((1000 * a.length) / tot),
          p95ms: Math.round(a[Math.floor(a.length * 0.95)]),
          worstMs: Math.round(a.at(-1)),
          slowFramePct: Math.round((100 * a.filter((x) => x > 33.4).length) / a.length),
          longestTask: Math.round(f.longest),
        };
      };
      const mouse = (type, x, y, b) =>
        p.c('Input.dispatchMouseEvent', { type, x, y, button: b ? 'left' : 'none', buttons: b ? 1 : 0, clickCount: 1 });
      const r = (result[count + ' beacons'] = { pinsOnMap: await p.ev("document.querySelectorAll('.beacon-count').length") });
      r.idle = await rec(() => sleep(5500));
      const POS = "document.querySelector('.leaflet-map-pane').style.transform";
      const posBefore = await p.ev(POS);
      r.pan = await rec(async () => {
        for (let k = 0; k < 5; k++) {
          const d = k % 2 ? -1 : 1;
          await mouse('mousePressed', 195 - 90 * d, 330, true);
          for (let i = 0; i <= 24; i++) {
            await mouse('mouseMoved', 195 - 90 * d + i * 7.5 * d, 330 - i * 2 * d, true);
            await sleep(8);
          }
          await mouse('mouseReleased', 195 + 90 * d, 282, true);
          await sleep(120);
        }
      });
      r.panMovedPx = [posBefore, await p.ev(POS)];
      await sleep(600);
      // A pin that isn't behind anything, or else the first row of the list.
      const pt = await p.ev(
        "(()=>{for(const e of document.querySelectorAll('.beacon-pin')){const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;if(x>20&&x<370&&y>90&&y<640&&!e.matches('.group')&&e.contains(document.elementFromPoint(x,y)))return [x,y]}const r=document.querySelector('.home-sheet li button').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()",
      );
      r.openDetails = await rec(async () => {
        await mouse('mousePressed', pt[0], pt[1], true);
        await mouse('mouseReleased', pt[0], pt[1], true);
        await sleep(1100);
      });
      r.detailsOpened = await p.ev("!!document.querySelector('#beacon-title')");
      {
        const { data } = await p.c('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(out.replace('.json', '-' + count + '.png'), Buffer.from(data, 'base64'));
      }
      await p.ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===\"All jama'ahs\").click()");
      await sleep(600);
      r.openList = await rec(async () => {
        await p.ev("document.querySelector('.home-sheet > button').click()");
        await sleep(500);
      });
      r.scrollList =
        count > 5
          ? await rec(() =>
              p.c('Input.synthesizeScrollGesture', { x: 195, y: 600, yDistance: -2500, speed: 2500, gestureSourceType: 'touch' }),
            )
          : null;
      r.listRows = await p.ev("document.querySelectorAll('.home-sheet li').length");
      await p.close();
    }
  }
} catch (e) {
  result.failed = String(e.stack ?? e);
}
clearTimeout(bail);
fs.writeFileSync(out, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1).replace(/\n\s{3,}/g, ' '));
ws.close();
chrome.kill();
srv.close();
await sleep(500);
fs.rmSync(prof, { recursive: true, force: true });
process.exit(0);
