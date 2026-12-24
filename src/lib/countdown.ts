// What only the details show, kept out of the first download.

/** mm:ss, or h:mm:ss past an hour. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(Math.abs(ms) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** The next `count` dates a weekly jama'ah falls on after `after`: ["Fri 1 Jan", "Mon 4 Jan"]. */
export function upcomingDays(days: readonly number[], after: string | Date, count: number): string[] {
  const dates: string[] = [];
  const day = new Date(after);
  for (let i = 0; i < 7 * count && dates.length < count && days.length > 0; i++) {
    day.setDate(day.getDate() + 1);
    if (days.includes(day.getDay())) dates.push(day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''));
  }
  return dates;
}
