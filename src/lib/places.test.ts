import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Places from './places';

const rpc = vi.fn();
let signedInAs: string | null;
vi.mock('./api', () => ({ rpc: (...args: unknown[]) => rpc(...args) }));
vi.mock('./session', () => ({ getSession: async () => (signedInAs ? { user: { id: signedInAs } } : null) }));

let store: Record<string, string>;
let places: typeof Places;
const reopen = async () => {
  vi.resetModules();
  places = await import('./places');
};
const names = () => places.places.get().items.map((p) => p.name);
const library = { name: 'Library', notes: null, latitude: 51.5, longitude: -0.1, sisters: true, wudu: false };
const add = (name: string, latitude = 51.5) => places.savePlace({ ...library, name, latitude });

beforeEach(async () => {
  store = {};
  signedInAs = null;
  rpc.mockReset();
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
  await reopen();
});

describe('on this phone', () => {
  it('remembers places, newest first', async () => {
    add('Library');
    add(' Gym ');
    await reopen();
    expect(names()).toEqual(['Gym', 'Library']);
    expect(places.places.get().items[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("doesn't save the same place twice, but does save the same name elsewhere", () => {
    add('Library');
    add('library', 51.5001);
    expect(names()).toEqual(['Library']);
    add('Library', 51.6);
    expect(names()).toHaveLength(2);
  });

  it('has a limit', () => {
    for (let i = 0; i < places.MAX_PLACES; i++) expect(add(`Place ${i}`)).toBe(true);
    expect(add('One more')).toBe(false);
  });

  it('renames and removes, and survives damaged storage', async () => {
    add('Library');
    const [{ id }] = places.places.get().items;
    places.renamePlace(id, ' ');
    places.renamePlace(id, 'Quiet room');
    expect(names()).toEqual(['Quiet room']);
    places.places.remove(id);
    expect(names()).toEqual([]);
    store.saved_places = '{"places":[null,{"id":1}]}';
    await reopen();
    expect(names()).toEqual([]);
  });
});

describe('with an account', () => {
  /** A stand-in for migration 0012. */
  let account: Places.SavedPlace[] | null;
  beforeEach(async () => {
    signedInAs = 'me';
    account = [];
    rpc.mockImplementation(async (fn: string, args: { saved: Places.SavedPlace[]; removed?: string[] }) => {
      if (fn === 'forget_places') return void (account = null);
      if (!account) return null;
      const changed = new Set([...args.saved.map((p) => p.id), ...(args.removed ?? [])]);
      account = [...args.saved, ...account.filter((p) => !changed.has(p.id))];
      return account;
    });
    add('Library');
    await places.places.keepWith('me');
  });

  it('sends changes, and picks up ones from other devices', async () => {
    add('Gym');
    await places.places.sync();
    expect(account!.map((p) => p.name)).toEqual(['Gym', 'Library']);
    account = [{ ...library, id: 'other', name: 'From my laptop' }, ...account!.slice(0, 1)];
    await places.places.sync();
    expect(names()).toEqual(['From my laptop', 'Gym']);
  });

  it('keeps changes made offline until they can be sent', async () => {
    const online = rpc.getMockImplementation()!;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    rpc.mockRejectedValue(new Error('offline'));
    const [{ id }] = places.places.get().items;
    add('Gym');
    places.places.remove(id);
    await places.places.sync();
    expect(names()).toEqual(['Gym']);
    await reopen();
    rpc.mockImplementation(online);
    await places.places.sync();
    expect(account!.map((p) => p.name)).toEqual(['Gym']);
    expect(places.places.get().unsent).toEqual({ saved: [], removed: [] });
  });

  it("doesn't lose what's changed while it's sending", async () => {
    const answer = rpc.getMockImplementation()!;
    let release = () => {};
    rpc.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return answer(...args);
    });
    add('Gym');
    const sync = places.places.sync();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    places.renamePlace(places.places.get().items[0].id, 'New gym');
    add('Park');
    release();
    await sync;
    expect(names().sort()).toEqual(['Library', 'New gym', 'Park']);
    expect(account!.map((p) => p.name).sort()).toEqual(['Library', 'New gym', 'Park']);
  });

  it('stays on this phone when switched off, here or elsewhere', async () => {
    account = null;
    await places.places.sync();
    expect(places.places.get()).toMatchObject({ account: null, items: [{ name: 'Library' }] });
  });

  it('leaves the phone on signing out, and never reaches the next account', async () => {
    signedInAs = 'someone else';
    rpc.mockClear();
    await places.places.sync();
    expect(rpc).not.toHaveBeenCalled();
    expect(names()).toEqual([]);
    add('Mine');
    places.places.drop();
    expect(names()).toEqual(['Mine']);
  });
});
