// What every browser check shares: a small driver for headless Chrome, and stand-ins for people and phones.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { start } from '../../bench/server.mjs';

const OUT = path.join(import.meta.dirname, '../out');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
/** The build to test. tests/run.mjs makes it. */
export const DIST = process.env.DIST ?? path.join(OUT, 'site');

const SIZES = { wide: { width: 1280, height: 800 }, small: { width: 320, height: 568 } };
const args = process.argv.slice(2);
const isLook = (word) => word in SIZES || word === 'light' || word === 'dark';
/** Which part of the file to run, and how the app is shown: light, dark, wide or small. */
export const part = args.find((word) => !isLook(word));
export const mode = args.find(isLook) ?? 'light';
export const look = { dark: mode === 'dark', ...SIZES[mode] };
const label = [path.basename(process.argv[1], '.mjs'), part, mode].filter(Boolean).join('-');

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Results ---

let checks = 0;
let failed = 0;
const opened = new Set();
export function check(name, passed, detail = '') {
  checks++;
  if (!passed) failed++;
  console.log(passed ? 'PASS' : 'FAIL', name, passed ? '' : JSON.stringify(detail));
}
export function crashed(err) {
  failed++;
  console.log('FAIL stopped early:', err.stack.slice(0, 600), ...[...opened].flatMap((page) => page.logs.slice(-3)));
}
export async function finish() {
  for (const page of [...opened]) await page.close();
  process.exit(failed || !checks ? 1 : 0);
}

// --- Stand-ins ---

/** What's on the screen, for use inside the page. */
export const text = 'document.body.innerText';
export const id = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

/** Someone signed in. The token is made up, and only the stand-in database sees it. */
export const uid = '33333333-3333-4333-8333-333333333333';
const inAnHour = Math.floor(Date.now() / 1000) + 3600;
const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url');
export const session = {
  access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: inAnHour, role: 'authenticated' })}.c2ln`,
  refresh_token: 'r',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: inAnHour,
  user: { id: uid, email: 'test@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' },
};

/** Chrome without a screen has no push service, so this stands in for the browser's side of it. */
export const fakePush = (permission = 'default') =>
  `(()=>{let sub=null,perm=${JSON.stringify(permission)};window.asked=0;const k=new Uint8Array(65).fill(4).buffer;Object.defineProperty(Notification,'permission',{get:()=>localStorage.getItem('perm')??perm});Notification.requestPermission=async()=>{window.asked++;localStorage.setItem('perm',window.answer??'granted');return Notification.permission};PushManager.prototype.getSubscription=async()=>sub;PushManager.prototype.subscribe=async function(o){window.subbed=o.userVisibleOnly&&o.applicationServerKey.length;return sub={endpoint:'https://fcm.googleapis.com/fcm/send/x',options:{applicationServerKey:o.applicationServerKey.buffer},unsubscribe:async()=>{sub=null;return true},toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/x',keys:{p256dh:'B'.repeat(87),auth:'a'.repeat(22)}})}}})();`;

/** For use inside the page, after loadAxe: accessibility problems, as text. '[]' means none. */
export const AXE = `axe
  .run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] })
  .then((r) => JSON.stringify(r.violations.map((v) => [v.impact, v.id, v.nodes.slice(0, 3).map((n) => n.target.join(' ').slice(0, 90) + ': ' + (n.any[0]?.message ?? '').slice(0, 130))])))`;
export const loadAxe = (tab) => tab.ev(fs.readFileSync(path.join(import.meta.dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8') + ';0');

// --- Chrome ---

const CENTRAL_LONDON = [51.5074, -0.1278, 20];

/**
 * Opens the build in Chrome, with bench/server.mjs standing in for the database and the map.
 * `before` is run in the page before the app; `srv.state.hook` answers the app's requests. `location` is where
 * the phone is, as [latitude, longitude, accuracy in metres], or null if it isn't sharing that.
 */
export async function open({
  dist = DIST,
  beacons = 20,
  welcomed = true,
  before = '',
  width = 390,
  height = 844,
  dark = false,
  location = CENTRAL_LONDON,
} = {}) {
  const srv = await start(dist, 20000 + (process.pid % 20000));
  srv.state.beacons = beacons;
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'beacon-'));
  const chrome = spawn(
    process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${prof}`,
      '--no-first-run',
      '--disable-background-networking',
      '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const bail = setTimeout(() => {
    console.error('Took too long');
    chrome.kill();
    process.exit(1);
  }, 60000);
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    try {
      port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    } catch {
      await sleep(50);
    }
  }
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const wait = new Map(),
    logs = [],
    regs = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'ServiceWorker.workerRegistrationUpdated') m.params.registrations.forEach((r) => regs.add(r.registrationId));
    if (m.id) {
      const w = wait.get(m.id);
      wait.delete(m.id);
      m.error ? w[1](new Error(m.error.message)) : w[0](m.result);
    } else if (m.method === 'Runtime.exceptionThrown')
      logs.push('EXC ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 500));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type))
      logs.push(
        m.params.type +
          ' ' +
          m.params.args
            .map((a) => a.description ?? a.value)
            .join(' ')
            .slice(0, 300),
      );
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((a, b) => {
      const id = ++n;
      wait.set(id, [a, b]);
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const tab = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const c = (m, p) => send(m, p, sessionId);
    await Promise.all([c('Page.enable'), c('Runtime.enable'), c('Network.enable')]);
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await c('Page.addScriptToEvaluateOnNewDocument', {
      source: (welcomed ? "localStorage.setItem('welcomed','1');" : '') + (dark ? "localStorage.setItem('theme','dark');" : '') + before,
    });
    const locate = async ([latitude, longitude, accuracy]) => {
      await send('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'granted', origin: srv.O });
      await c('Emulation.setGeolocationOverride', { latitude, longitude, accuracy });
    };
    if (location) await locate(location);
    else await send('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin: srv.O });
    const ev = async (x) => {
      const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      c,
      ev,
      locate,
      go: (u = '/') => c('Page.navigate', { url: srv.O + u }),
      until: async (x, ms = 8000) => {
        for (let t = 0; t < ms; t += 50) {
          if (await ev(x).catch(() => false)) return true;
          await sleep(50);
        }
        return false;
      },
      tap: async (sel) => {
        const p = await ev(`(()=>{const e=${sel};if(!e)return null;const b=e.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})()`);
        if (!p) throw new Error('nothing to tap: ' + sel);
        for (const type of ['mousePressed', 'mouseReleased'])
          await c('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
      },
      offline: (offline) => c('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
      /** Saves a picture to tests/out/shots, to look over. */
      shot: async (name) =>
        fs.writeFileSync(path.join(SHOTS, `${label}-${name}`), Buffer.from((await c('Page.captureScreenshot', { format: 'png' })).data, 'base64')),
      close: () => send('Target.closeTarget', { targetId }),
    };
  };
  const page = {
    srv,
    tab,
    logs,
    regs,
    send,
    close: async () => {
      opened.delete(page);
      clearTimeout(bail);
      ws.close();
      chrome.kill();
      srv.close();
      await sleep(300);
      fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
  opened.add(page);
  return page;
}
