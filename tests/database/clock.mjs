// Makes it half past twelve today, whatever the time really is. Many checks make something that's on in an
// hour and expect it to be today, so late in the evening they'd fail. Postgres here reads the same clock.
//
// For another time, set globalThis.startAt to [hours, minutes] in UTC before this is loaded. For another day,
// set globalThis.startOn to a weekday (0 is Sunday), and it's the next one of those.
const [hours, minutes] = globalThis.startAt ?? [12, 30];

const RealDate = Date;
const start = new RealDate();
start.setUTCHours(hours, minutes, 0, 0);
if (globalThis.startOn !== undefined) start.setUTCDate(start.getUTCDate() + ((globalThis.startOn - start.getUTCDay() + 7) % 7));
const shift = start.getTime() - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + shift);
  }
  static now() {
    return RealDate.now() + shift;
  }
};
