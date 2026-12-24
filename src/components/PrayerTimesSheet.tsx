import { useState } from 'react';
import { useNow } from '../hooks/useNow';
import { formatCountdown } from '../lib/countdown';
import { getPrayerSettings, METHODS, resetPrayerSettings, savePrayerSettings } from '../lib/prayerSettings';
import { prayerLabel, prayerNow, prayersOn } from '../lib/prayerTimes';
import { formatClock } from '../lib/time';
import type { Coords } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { PrayerSettingsPanel } from './PrayerSettingsPanel';
import { Segments } from './Segments';
import { CARD, SheetHeader } from './ui';

const DAYS = [
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
] as const;

/** Clocks follow borders rather than the sun, so only a difference this big means another time zone. */
const HOURS_OFF = 2.5;
const elsewhereInTime = ([, lng]: Coords, date: Date) => Math.abs(lng / 15 + date.getTimezoneOffset() / 60) > HOURS_OFF;

interface Props {
  coords: Coords;
  /** Where that is, in words: "where you are". */
  where: string;
  onClose: () => void;
}

export function PrayerTimesSheet({ coords, where, onClose }: Props) {
  const now = useNow(1000);
  const [day, setDay] = useState<'today' | 'tomorrow'>('today');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Read from storage on every render (cheap); this only forces one after saving.
  const [, setVersion] = useState(0);
  const { settings, saved } = getPrayerSettings(coords);

  const today = new Date(now);
  const date = new Date(now);
  if (day === 'tomorrow') date.setDate(date.getDate() + 1);
  const status = prayerNow(coords, today, settings);
  const shown = prayersOn(coords, date, settings);

  return (
    <BottomSheet open onClose={onClose} labelledBy="times-title">
      <div className="space-y-4">
        <div>
          <SheetHeader id="times-title" title="Prayer times" onClose={onClose} />
          <p className="text-sm text-muted">Calculated for {where}. These aren't any mosque's jama'ah times.</p>
        </div>

        {status && shown ? (
          <>
            <div className="rounded-[1.125rem] bg-brand px-4 py-4 text-on-brand">
              <p className="text-sm">{status.sunrise ? `Fajr now, until sunrise at ${formatClock(status.sunrise)}. Next:` : status.current ? `${prayerLabel(status.current.name)} now. Next:` : 'Next prayer'}</p>
              <div className="mt-1 flex flex-wrap items-end justify-between gap-x-3">
                <p className="text-[1.6875rem] leading-tight font-semibold">
                  {prayerLabel(status.next.name)} {formatClock(status.next.at)}
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  <span className="sr-only">in </span>
                  {formatCountdown(status.next.at.getTime() - now)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <Segments label="Day" options={DAYS} value={day} onChange={setDay} />
            </div>

            <ul className={`${CARD} divide-y divide-line`}>
              {shown.times.map(({ name, at }) => {
                const current = status.current?.at.getTime() === at.getTime();
                return (
                  <li
                    key={name}
                    aria-current={current ? 'time' : undefined}
                    className={`flex min-h-12 items-center justify-between gap-3 px-4 py-2 ${current ? 'bg-soon font-semibold text-on-soon first:rounded-t-[1.0625rem] last:rounded-b-[1.0625rem]' : ''} ${name === 'Sunrise' ? 'text-muted' : 'font-medium'}`}
                  >
                    <span>
                      {prayerLabel(name)}
                      {current && <span className="ml-2 text-sm">now</span>}
                    </span>
                    <span className="text-right">
                      {formatClock(at)}
                      {name === 'Asr' && shown.asrHanafi && <span className="block text-sm font-normal">Hanafi {formatClock(shown.asrHanafi)}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
            Prayer times can't be calculated here at this time of year, because the sun doesn't rise or set. Follow a local mosque's timetable.
          </p>
        )}

        {elsewhereInTime(coords, date) && <p className="text-sm font-medium">Shown in your phone's time zone, not the one there.</p>}
        <p className="text-sm text-muted">
          Method: {METHODS[settings.method].label}. Mosques often use slightly different times, so go by yours if they differ.{' '}
          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            className="min-h-6 font-semibold text-link underline underline-offset-4"
          >
            Change how they're calculated
          </button>
        </p>
        {settingsOpen && (
          <PrayerSettingsPanel
            settings={settings}
            saved={saved}
            onChange={(next) => {
              savePrayerSettings(coords, next);
              setVersion((v) => v + 1);
            }}
            onReset={() => {
              resetPrayerSettings(coords);
              setVersion((v) => v + 1);
            }}
            onDone={() => setSettingsOpen(false)}
          />
        )}
      </div>
    </BottomSheet>
  );
}
