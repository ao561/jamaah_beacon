// A short list kept on this phone, which people who are signed in can choose to keep with their account
// as well. Then this is a copy, and changes made offline are sent the next time. Used for saved places
// and for followed jama'ahs.

import { getSession } from './session';

export interface Kept<T> {
  /** Newest first. */
  items: T[];
  /** The account they're also kept with, if any. */
  account: string | null;
  /** Ids the account hasn't been told about yet. */
  unsent: { saved: string[]; removed: string[] };
}

interface Options<T> {
  /** lib/account.ts looks for these before loading this file. */
  storageKey: string;
  /** What the list is called in storage. */
  field: string;
  valid: (item: unknown) => item is T;
  /** Tells the account what changed and returns its list, or null if it isn't kept there any more. */
  sync: (saved: T[], removed: string[]) => Promise<T[] | null>;
  /** They've agreed to it: adds this phone's and returns the whole list. */
  keep: (items: T[]) => Promise<T[]>;
  /** Deletes the account's copy. */
  forget: () => Promise<unknown>;
  /** Puts back what only this phone knows about the account's list. */
  merge?: (list: T[], here: T[]) => Promise<T[]>;
}

export function keptList<T extends { id: string }>({ storageKey, field, valid, sync, keep, forget, merge = async (list) => list }: Options<T>) {
  const empty: Kept<T> = { items: [], account: null, unsent: { saved: [], removed: [] } };

  function load(): Kept<T> {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as (Partial<Kept<T>> & Record<string, unknown>) | null;
      const items = parsed?.[field];
      if (!Array.isArray(items)) return empty;
      return { items: items.filter(valid), account: parsed!.account ?? null, unsent: { ...empty.unsent, ...parsed!.unsent } };
    } catch {
      return empty;
    }
  }

  let current = load();
  const listeners = new Set<() => void>();
  const announce = () => listeners.forEach((fn) => fn());

  // Changed in another tab.
  window.addEventListener('storage', (e) => {
    if (e.key !== storageKey) return;
    current = load();
    announce();
  });

  function set(next: Kept<T>): void {
    current = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ [field]: next.items, account: next.account, unsent: next.unsent }));
    } catch {
      // Private mode or full: kept until the app closes.
    }
    announce();
  }

  const without = (ids: string[], id: string) => ids.filter((x) => x !== id);

  /** Applies a change here straight away, and tells the account about it if there is one. */
  function change(items: T[], id: string, how: 'saved' | 'removed'): void {
    const { account, unsent } = current;
    const other = how === 'saved' ? 'removed' : 'saved';
    set({
      items,
      account,
      unsent: account ? { ...unsent, [how]: [...without(unsent[how], id), id], [other]: without(unsent[other], id) } : empty.unsent,
    });
    void syncNow();
  }

  let syncing: Promise<void> | null = null;

  /** Sends what's changed here and picks up what's changed elsewhere. Failures wait for the next time. */
  function syncNow(): Promise<void> {
    syncing ??= run()
      .catch((err: unknown) => console.warn('Not synced with the account', err))
      .finally(() => (syncing = null));
    return syncing;
  }

  async function run(): Promise<void> {
    // Again if something changed while it was being sent.
    for (let again = current.account !== null; again; ) {
      const { account } = current;
      const session = await getSession();
      if (!session || !account) return;
      // Someone else has signed in on this phone since.
      if (session.user.id !== account) return drop();

      const before = current;
      const sent = before.items.filter((item) => before.unsent.saved.includes(item.id));
      const answer = await sync(sent, before.unsent.removed);
      const list = answer && (await merge(answer, before.items));
      if (current.account !== account) return;
      // Switched off on another device. What's here stays, on this phone only.
      if (!list) return set({ ...current, account: null, unsent: empty.unsent });

      const { items, unsent } = current;
      const saved = unsent.saved.filter((id) => !sent.includes(items.find((item) => item.id === id)!));
      const removed = unsent.removed.filter((id) => !before.unsent.removed.includes(id));
      set({
        account,
        unsent: { saved, removed },
        items: [
          ...items.filter((item) => saved.includes(item.id)),
          ...list.filter((item) => !saved.includes(item.id) && !removed.includes(item.id)),
        ],
      });
      again = saved.length + removed.length > 0;
    }
  }

  /** After signing out or deleting the account: its list leaves this phone. One that was only ever here stays. */
  function drop(): void {
    if (current.account) set(empty);
  }

  return {
    get: () => current,
    onChange(fn: () => void): () => void {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    add: (item: T) => change([item, ...current.items], item.id, 'saved'),
    edit: (id: string, edit: (item: T) => T) => change(current.items.map((item) => (item.id === id ? edit(item) : item)), id, 'saved'),
    remove: (id: string) => change(current.items.filter((item) => item.id !== id), id, 'removed'),
    /** Notes something only this phone needs to know. */
    note: (items: T[]) => set({ ...current, items }),
    sync: syncNow,
    async keepWith(account: string): Promise<void> {
      const here = current.items;
      const items = await merge(await keep(here), here);
      set({ items, account, unsent: empty.unsent });
    },
    /** Deletes the account's copy. This phone's stays. */
    async stopKeeping(): Promise<void> {
      await forget();
      set({ ...current, account: null, unsent: empty.unsent });
    },
    drop,
  };
}
