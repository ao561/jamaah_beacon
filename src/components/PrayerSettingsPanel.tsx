import type { ReactNode } from 'react';
import {
  ASR_OPTIONS,
  HIGH_LATITUDE_OPTIONS,
  AREA_RADIUS_KM,
  METHODS,
  usesOwnHighLatitudeRule,
  type AsrSetting,
  type HighLatitudeSetting,
  type MethodKey,
  type PrayerSettings,
} from '../lib/prayerSettings';
import { timetable } from '../lib/prayerTimes';
import { dayName } from '../lib/time';
import type { Coords } from '../lib/types';
import { INPUT } from './ui';

interface Props {
  settings: PrayerSettings;
  /** Whether these settings were saved for this area (vs. the default). */
  saved: boolean;
  /** Shows that day's times there too, for screens that don't already. */
  preview?: { coords: Coords; date: Date };
  onChange: (settings: PrayerSettings) => void;
  onReset: () => void;
  onDone: () => void;
}

export function PrayerSettingsPanel({ settings, saved, preview, onChange, onReset, onDone }: Props) {
  const ownHighLatitudeRule = usesOwnHighLatitudeRule(settings.method);

  return (
    <div className="mt-2 space-y-4 rounded-[1.125rem] border border-line bg-card p-4">
      <div>
        <p className="font-semibold">Prayer time calculation</p>
        <p className="text-sm text-muted">
          Match the timetable your community follows. Changes are saved on this device for this area
          (about {AREA_RADIUS_KM} km).
        </p>
        <p className="mt-1.5 flex items-center flex-wrap justify-between gap-x-2 text-sm">
          <span className={saved ? 'font-medium text-link' : 'text-muted'}>
            {saved ? 'Using your saved settings for this area' : 'Using the default (Moonsighting Committee)'}
          </span>
          {saved && (
            <button type="button" onClick={onReset} className="h-11 shrink-0 font-semibold underline underline-offset-4">
              Reset to default
            </button>
          )}
        </p>
      </div>

      <Select
        label="Method"
        hint={METHODS[settings.method].detail}
        value={settings.method}
        onChange={(method) => onChange({ ...settings, method: method as MethodKey })}
      >
        {(Object.keys(METHODS) as MethodKey[]).map((key) => (
          <option key={key} value={key}>
            {METHODS[key].label}
          </option>
        ))}
      </Select>

      <Select label="Asr" value={settings.asr} onChange={(asr) => onChange({ ...settings, asr: asr as AsrSetting })}>
        {(Object.keys(ASR_OPTIONS) as AsrSetting[]).map((key) => (
          <option key={key} value={key}>
            {ASR_OPTIONS[key]}
          </option>
        ))}
      </Select>

      <Select
        label="Summer adjustment"
        hint={
          ownHighLatitudeRule
            ? 'Moonsighting Committee applies its own seasonal adjustment, so this has no effect.'
            : 'Only matters where the sky never gets fully dark, e.g. the UK around June.'
        }
        disabled={ownHighLatitudeRule}
        value={settings.highLatitude}
        onChange={(highLatitude) => onChange({ ...settings, highLatitude: highLatitude as HighLatitudeSetting })}
      >
        {(Object.keys(HIGH_LATITUDE_OPTIONS) as HighLatitudeSetting[]).map((key) => (
          <option key={key} value={key}>
            {HIGH_LATITUDE_OPTIONS[key]}
          </option>
        ))}
      </Select>

      {preview && (
      <div>
        <p className="mb-1.5 text-sm font-semibold">{dayName(preview.date) === 'today' ? 'Today' : 'Tomorrow'} at this pin</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-[0.875rem] bg-sand p-3 text-sm">
          {timetable(preview.coords, preview.date, settings).map(({ name, time, wide }) => (
            <div key={name} className={`flex justify-between gap-2 ${wide ? 'col-span-2' : ''}`}>
              <dt className="text-muted">{name}</dt>
              <dd className="font-medium">{time}</dd>
            </div>
          ))}
        </dl>
      </div>
      )}

      <button
        type="button"
        onClick={onDone}
        className="h-11 w-full rounded-[0.875rem] bg-sand text-sm font-semibold text-link"
      >
        Done
      </button>
    </div>
  );
}

function Select({
  label,
  hint,
  disabled,
  value,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} mt-1.5 disabled:bg-sand disabled:text-muted`}
      >
        {children}
      </select>
      {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
    </label>
  );
}
