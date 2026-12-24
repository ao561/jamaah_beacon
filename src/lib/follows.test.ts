import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Follows from './follows';

const rpc = vi.fn();
const syncPush = vi.fn();
let signedInAs: string | null;
vi.mock('./api', () => ({ rpc: (...args: unknown[]) => rpc(...args) }));
vi.mock('./env', () => ({ hasBackend: true }));
vi.mock('./session', () => ({ getSession: async () => (signedInAs ? { user: { id: signedInAs } } : null) }));
vi.mock('./push', () => ({ syncPush: (...args: unknown[]) => syncPush(...args) }));

let store: Record<string, string>;
let lib: typeof Follows;
const beacon = (id: string) => ({ regular_id: id, salah_name: 'Jumuah', location_name: 'Library' }) as const;
const series = (id: string, more: Partial<Follows.Series> = {}): Follows.Series => ({
  id,
  salah_name: 'Jumuah',
  location_name: 'Library',
  time_of_day: '13:15',
  timezone: 'Europe/London',
  days: [5],
  active: true,
  next_at: '2026-12-25T13:15:00Z',
  beacon: null,
  ...more,
});
let live: Follows.Series[];

beforeEach(async () => {
  store = {};
  signedInAs = null;
  live = [series('a'), series('b')];
  rpc.mockReset();
  syncPush.mockReset().mockResolvedValue(undefined);
  rpc.mockImplementation(async (_fn: string, { ids }: { ids: string[] }) => live.filter((s) => ids.includes(s.id)));
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
  vi.resetModules();
  lib = await import('./follows');
});

describe('following', () => {
  it('stays on the phone', () => {
    lib.follow(beacon('a'));
    lib.follow(beacon('a'));
    expect(lib.followedIds()).toEqual(['a']);
    lib.unfollow('a');
    expect(lib.followedIds()).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('has a limit', () => {
    for (let i = 0; i < lib.MAX_FOLLOWS; i++) expect(lib.follow(beacon(`${i}`))).toBe(true);
    expect(lib.follow(beacon('more'))).toBe(false);
  });

  it("tells notifications only once that's been agreed to", async () => {
    store.push = JSON.stringify({ secret: 'x', settings: { follow: null } });
    lib.follow(beacon('a'));
    store.push = JSON.stringify({ secret: 'x', settings: { follow: { before: 60 } } });
    lib.follow(beacon('b'));
    await vi.waitFor(() => expect(syncPush).toHaveBeenCalledTimes(1));
  });

  it('points out a change once', async () => {
    lib.follow(beacon('a'));
    let [row] = (await lib.checkFollows())!;
    expect(lib.whatChanged(row.seen, row.now!)).toBeNull();
    live = [series('a', { time_of_day: '13:30' })];
    [row] = (await lib.checkFollows())!;
    expect(lib.whatChanged(row.seen, row.now!)).toBe('New time. It was 13:15');
    [row] = (await lib.checkFollows())!;
    expect(lib.whatChanged(row.seen, row.now!)).toBeNull();
  });

  it('keeps ones that are over until they are removed', async () => {
    lib.follow(beacon('a'));
    live = [];
    await lib.checkFollows();
    expect(lib.follows.get().items).toMatchObject([{ id: 'a', ended: true, location_name: 'Library' }]);
    expect(lib.followedIds()).toEqual([]);
  });
});

describe('with an account', () => {
  it('tells removed elsewhere from over', async () => {
    signedInAs = 'me';
    let account = ['a', 'b', 'c'];
    const answer = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (fn: string, args: never) => (fn === 'followed_series' ? answer(fn, args) : account.map((id) => ({ id }))));
    live.push(series('c'));
    for (const id of ['c', 'b', 'a']) lib.follow(beacon(id));
    await lib.follows.keepWith('me');
    expect(lib.followedIds()).toEqual(['a', 'b', 'c']);
    // b was unfollowed on another phone. c ended, and is gone.
    account = ['a'];
    live = live.filter((s) => s.id !== 'c');
    await lib.follows.sync();
    expect(lib.follows.get().items).toMatchObject([
      { id: 'a', location_name: 'Library' },
      { id: 'c', ended: true },
    ]);
  });
});

describe('describeNext', () => {
  const thursday = Date.parse('2026-12-24T10:00:00Z');
  it('names the day', () => {
    expect(lib.describeNext(series('a', { next_at: '2026-12-24T13:15:00Z' }), thursday)).toBe('today at 13:15');
    expect(lib.describeNext(series('a'), thursday)).toBe('tomorrow at 13:15');
    expect(lib.describeNext(series('a', { next_at: '2026-12-28T13:15:00Z' }), thursday)).toBe('Monday at 13:15');
    expect(lib.describeNext(series('a', { next_at: '2027-01-08T13:15:00Z' }), thursday)).toBe('Fri 8 Jan at 13:15');
  });

  it("points out a day that's different", () => {
    const day = { beacon: {} as Follows.Series['beacon'], next_at: '2026-12-25T13:30:00Z' };
    expect(lib.describeNext(series('a', day), thursday)).toBe('tomorrow at 13:30, not 13:15');
  });
});
