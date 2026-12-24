import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';

// Runs service-worker.js against small stand-ins for the browser's cache and network.

const PAGE = '<div id="root"></div>';
const template = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');
const pathOf = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, 'https://app.test').pathname;

let stores: Map<string, Map<string, Response>>;
let online: Record<string, string>;
let fetched: string[];
let shown: { title: string; body?: string; data?: { url: string } }[];
let opened: string[];
let windows: { url: string; postMessage: (m: unknown) => void; focus: () => Promise<void> }[];

function boot(version: string, files: string[], optional: string[] = []) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const fetch = async (request: string | { url: string }) => {
    const path = pathOf(request);
    fetched.push(path);
    if (!(path in online)) throw new TypeError('Failed to fetch');
    return new Response(online[path]);
  };
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (r: string | { url: string }, res: Response) => void store.set(pathOf(r), res),
        match: async (r: string) => store.get(pathOf(r))?.clone(),
        addAll: async (list: string[]) => {
          for (const path of list) store.set(path, await fetch(path));
        },
      };
    },
    match: async (r: string | { url: string }) => [...stores.values()].map((s) => s.get(pathOf(r))).find(Boolean)?.clone(),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
    skipWaiting: async () => {},
    registration: { showNotification: async (title: string, options: object) => void shown.push({ title, ...options }) },
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async (url: string) => void opened.push(url),
    },
  };
  const source = template
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace("['__FILES__']", JSON.stringify(files))
    .replace("['__OPTIONAL__']", JSON.stringify(optional));
  runInNewContext(source, { self, caches, fetch, URL, Promise, Error });

  const run = async (type: string, event: object = {}) => {
    let work: Promise<unknown> = Promise.resolve();
    listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
  };
  return {
    install: async () => {
      await run('install');
      await run('activate');
    },
    push: (data: unknown) => run('push', { data }),
    tap: (url: string) => run('notificationclick', { notification: { data: { url }, close: () => {} } }),
    /** What the page gets, or null if the request is left to the browser. */
    get: async (path: string, mode = 'cors') => {
      let answer: Promise<Response> | null = null;
      listeners.fetch({ request: { url: `https://app.test${path}`, method: 'GET', mode }, respondWith: (p: Promise<Response>) => (answer = p) });
      return answer && (await (answer as Promise<Response>)).text();
    },
  };
}

beforeEach(() => {
  stores = new Map();
  fetched = [];
  shown = [];
  opened = [];
  windows = [];
  online = { '/': `${PAGE}v1`, '/assets/a1.js': 'a1', '/assets/auth.js': 'auth' };
});

describe('service worker', () => {
  it('opens the app and shared links without a connection', async () => {
    const sw = boot('1', ['/assets/a1.js']);
    await sw.install();
    online = {};
    expect(await sw.get('/', 'navigate')).toBe(`${PAGE}v1`);
    expect(await sw.get('/?b=123', 'navigate')).toBe(`${PAGE}v1`);
    expect(await sw.get('/assets/a1.js')).toBe('a1');
  });

  it('leaves other pages and files to the server', async () => {
    const sw = boot('1', []);
    await sw.install();
    expect(await sw.get('/privacy', 'navigate')).toBeNull();
    expect(await sw.get('/icon.svg')).toBeNull();
  });

  it('moves to a new version, keeping the previous one for tabs still open', async () => {
    await boot('1', ['/assets/a1.js']).install();
    online = { '/': `${PAGE}v2`, '/assets/a2.js': 'a2' };
    const second = boot('2', ['/assets/a2.js']);
    await second.install();
    expect(await second.get('/', 'navigate')).toBe(`${PAGE}v2`);
    expect(await second.get('/assets/a1.js')).toBe('a1');

    online = { '/': `${PAGE}v3` };
    await boot('3', []).install();
    expect([...stores.keys()]).toEqual(['app-2', 'app-3']);
  });

  it('saves optional parts once used, and carries them into new versions', async () => {
    const first = boot('1', [], ['/assets/auth.js']);
    await first.install();
    expect(fetched).not.toContain('/assets/auth.js');
    await first.get('/assets/auth.js');
    await boot('2', [], ['/assets/auth.js']).install();
    expect(await stores.get('app-2')!.get('/assets/auth.js')?.clone().text()).toBe('auth');
  });

  it("won't save a page that isn't the app", async () => {
    online['/'] = 'Please log in';
    await expect(boot('1', []).install()).rejects.toThrow('Unexpected page');
  });

  it('shows what it was sent', async () => {
    const notification = { title: 'Asr in 15 min', body: '16:15 at Library', navigate: 'https://live.test/?b=1', tag: '1' };
    await boot('1', []).push({ json: () => ({ web_push: 8030, notification }) });
    expect(shown).toMatchObject([{ title: 'Asr in 15 min', body: '16:15 at Library', tag: '1', renotify: true }]);
  });

  it('always shows something, or phones withdraw permission', async () => {
    const sw = boot('1', []);
    const unreadable = () => {
      throw new SyntaxError('not JSON');
    };
    await sw.push(null);
    await sw.push({ json: unreadable });
    await sw.push({ json: () => ({}) });
    expect(shown.map((n) => n.title)).toEqual(Array(3).fill("Jama'ah Beacon"));
  });

  it('opens the beacon, without reloading an app that is already open', async () => {
    const sw = boot('1', []);
    await sw.tap('https://live.test/?b=12');
    expect(opened).toEqual(['/?b=12']);

    const told: unknown[] = [];
    windows = [{ url: 'https://app.test/?b=3', postMessage: (m) => void told.push(m), focus: async () => {} }];
    await sw.tap('https://live.test/?b=12');
    expect(told).toEqual([{ type: 'open-beacon', id: '12' }]);
    expect(opened).toHaveLength(1);
  });
});
