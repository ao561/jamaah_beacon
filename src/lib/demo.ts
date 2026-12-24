// Sample beacons held in memory, for running the app without a Supabase project.

import { isInActiveWindow } from './active';
import type { BeaconApi } from './beacons';
import { FALLBACK_CENTER } from './config';
import type { Prayer } from './types';

export function createDemoApi(): BeaconApi {
  const [lat, lng] = FALLBACK_CENTER;
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const rows: Prayer[] = [
    {
      id: 'demo-1',
      salah_name: 'Dhuhr',
      latitude: lat + 0.0041,
      longitude: lng + 0.0118,
      location_name: "King's College Strand, multi-faith room",
      location_notes: 'Ground floor, east wing. Follow the signs past the café.',
      iqamah_time: at(-3),
      sisters_friendly: true,
      wudu_nearby: true,
      attendee_count: 6,
      created_at: at(-20),
    },
    {
      id: 'demo-2',
      salah_name: 'Dhuhr',
      latitude: lat + 0.0006,
      longitude: lng + 0.0053,
      location_name: 'Victoria Embankment Gardens',
      location_notes: 'On the grass behind the bandstand. Look for the green prayer mats.',
      iqamah_time: at(8),
      sisters_friendly: false,
      wudu_nearby: false,
      attendee_count: 2,
      created_at: at(-5),
    },
    {
      id: 'demo-3',
      salah_name: 'Asr',
      latitude: lat + 0.0032,
      longitude: lng - 0.0012,
      location_name: 'Charing Cross Library, 2nd floor',
      location_notes: 'Quiet study room 2B, at the far end past the periodicals.',
      iqamah_time: at(95),
      sisters_friendly: true,
      wudu_nearby: true,
      attendee_count: 1,
      created_at: at(-1),
    },
  ];
  const tokens = new Map<string, { id: string; role: 'host' | 'attendee' }>();
  const regularTokens = new Map<string, string>(); // regular id -> host token
  const photos = new Map<string, string>(); // beacon id -> data URL
  const isHost = (id: string, token: string | null) => {
    if (!token) return false;
    const row = rows.find((r) => r.id === id);
    const issued = tokens.get(token);
    return (issued?.id === id && issued.role === 'host') || (!!row?.regular_id && regularTokens.get(row.regular_id) === token);
  };
  const issueToken = (id: string, role: 'host' | 'attendee') => {
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    tokens.set(token, { id, role });
    return token;
  };
  const latency = () => new Promise((resolve) => setTimeout(resolve, 300));

  return {
    async fetchActive() {
      await latency();
      const active = rows
        .filter((r) => isInActiveWindow(r.iqamah_time))
        .sort((a, b) => a.iqamah_time.localeCompare(b.iqamah_time))
        .map((r) => ({ ...r }));
      return { rows: active, truncated: false };
    },

    async create(input) {
      await latency();
      const row: Prayer = { ...input, id: `demo-${Date.now()}`, attendee_count: 1, created_at: new Date().toISOString() };
      rows.push(row);
      return { prayer: { ...row }, hostToken: issueToken(row.id, 'host') };
    },

    async createRegular(input, days, timeZone) {
      const { prayer, hostToken } = await this.create(input);
      void timeZone; // The demo doesn't schedule future days.
      const regularId = `demo-regular-${Date.now()}`;
      regularTokens.set(regularId, hostToken);
      const row = rows.find((r) => r.id === prayer.id)!;
      Object.assign(row, { regular_id: regularId, repeat_days: [...new Set(days)].sort() });
      return { prayer: { ...row }, hostToken, regularId };
    },

    async update(id, token, changes) {
      await latency();
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("This jama'ah no longer exists.");
      if (!isHost(id, token)) throw new Error("Only the host can edit this jama'ah.");
      Object.assign(row, changes, { updated_at: new Date().toISOString() });
      return { ...row };
    },

    // There's only ever one day of each here.
    updateRegular(id, token, changes) {
      return this.update(id, token, changes);
    },

    async stopRegular(regularId, token) {
      await latency();
      if (regularTokens.get(regularId) !== token) return false;
      regularTokens.delete(regularId);
      rows.filter((r) => r.regular_id === regularId).forEach((r) => (r.repeat_days = null));
      return true;
    },

    async join(id) {
      await latency();
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      row.attendee_count += 1;
      return { count: row.attendee_count, token: issueToken(id, 'attendee') };
    },

    async leave(id, token) {
      await latency();
      const issued = token ? tokens.get(token) : undefined;
      const row = rows.find((r) => r.id === id);
      if (!row || issued?.id !== id || issued.role !== 'attendee') return null;
      tokens.delete(token!);
      row.attendee_count = Math.max(1, row.attendee_count - 1);
      return row.attendee_count;
    },

    async cancel(id, token) {
      await latency();
      const index = rows.findIndex((r) => r.id === id);
      if (index === -1 || !isHost(id, token)) return false;
      rows.splice(index, 1);
      return true;
    },

    async report() {
      await latency();
      // One demo device can never reach the threshold of 3.
      return false;
    },

    async setPhoto(id, token, imageBase64) {
      await latency();
      if (!isHost(id, token)) throw new Error('Only the host can change the photo.');
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      if (imageBase64) photos.set(id, `data:image/jpeg;base64,${imageBase64}`);
      else photos.delete(id);
      row.photo_updated_at = imageBase64 ? new Date().toISOString() : null;
    },

    async getPhoto(id) {
      await latency();
      return photos.get(id) ?? null;
    },

    track() {},

    subscribe() {
      return () => {};
    },
  };
}
