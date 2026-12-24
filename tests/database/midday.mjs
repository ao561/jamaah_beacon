// Makes it half past twelve today, whatever the time really is. Many checks make something that's on in an
// hour and expect it to be today, so late in the evening they'd fail. Postgres here reads the same clock.
const RealDate = Date;
const midday = new RealDate();
midday.setUTCHours(12, 30, 0, 0);
const shift = midday.getTime() - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + shift);
  }
  static now() {
    return RealDate.now() + shift;
  }
};
