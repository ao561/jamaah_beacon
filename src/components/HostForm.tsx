import { Droplets, MapPin, Move, Repeat, Users, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useEvent } from '../hooks/useEvent';
import { useNow } from '../hooks/useNow';
import { IQAMAH_OFFSETS, LOOKAHEAD_MINUTES, SALAH_LABELS, startLabel } from '../lib/config';
import { resolveIqamah, toTimeInput, type IqamahChoice } from '../lib/iqamah';
import { getPrayerSettings, METHODS, resetPrayerSettings, savePrayerSettings, type PrayerSettings } from '../lib/prayerSettings';
import { describeWindow, jumuahComing, nextTimeFor, suggestSalah, timingWarning } from '../lib/prayerTimes';
import { formatWait, minutesUntil } from '../lib/stage';
import { addMinutes, dayName, formatClock, formatDays, formatWhen, isFriday } from '../lib/time';
import { SALAH_NAMES, type Beacon, type Coords, type NewPrayer, type SalahName } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { PhotoPicker, type PhotoChange } from './PhotoPicker';
import { PrayerSettingsPanel } from './PrayerSettingsPanel';
import { Callout, CARD, INPUT, PRIMARY, Switch } from './ui';

export type PinSource = 'gps' | 'manual' | 'place' | 'map' | 'adjusted' | 'existing';

export type BeaconFormValues = Omit<NewPrayer, 'latitude' | 'longitude'> & {
  /** Weekdays to repeat on (0 = Sunday), or null for a one-off. Always null when editing. */
  repeatDays: number[] | null;
  photo: PhotoChange;
};

const WEEKDAY_CHIPS = [
  { day: 1, label: 'M' },
  { day: 2, label: 'T' },
  { day: 3, label: 'W' },
  { day: 4, label: 'T' },
  { day: 5, label: 'F' },
  { day: 6, label: 'S' },
  { day: 0, label: 'S' },
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const NAME_MAX = 80;
const NOTES_MAX = 280;
const LOW_ACCURACY_M = 50;

type Step = 'when' | 'where' | 'check';
const STEPS: Step[] = ['when', 'where', 'check'];

interface Props {
  open: boolean;
  /** The form can be filled in, but publishing has to wait for a connection. */
  offline: boolean;
  /** Set when editing an existing beacon; the form starts from its values. */
  initial?: Beacon;
  /** Signed-in host's public name (null = hidden), or undefined when hosting anonymously. */
  hostingAs?: { name: string | null } | undefined;
  /** Shown when hosting anonymously; omitted in demo mode. */
  onSignIn?: () => void;
  /** Where the beacon will be; used for prayer-time suggestions. */
  coords: Coords;
  pinSource: PinSource;
  gpsAccuracy: number | null;
  error: string | null;
  onAdjustPin: () => void;
  /** What the pin should say while the host is checking the preview, or null before that. */
  onPreview: (pinLabel: string | null) => void;
  /** Called once it's on the page. */
  onReady: () => void;
  onCancel: () => void;
  /** Swiped away part-way through: closes, but keeps what's been filled in. */
  onPutAside: () => void;
  onSubmit: (values: BeaconFormValues) => void;
}

/**
 * Hosting in three short steps: when, where, then a look at what people will see before it's
 * published. Editing starts at the last one, with a way into the others.
 */
export function HostForm({
  open,
  offline,
  initial,
  hostingAs,
  onSignIn,
  coords,
  pinSource,
  gpsAccuracy,
  error,
  onAdjustPin,
  onPreview,
  onReady,
  onCancel,
  onPutAside,
  onSubmit,
}: Props) {
  const now = useNow(10_000, open);
  const editing = initial !== undefined;
  // Until the host taps a prayer, follow the suggestion for the chosen time.
  const [picked, setPicked] = useState<SalahName | null>(initial?.salah_name ?? null);
  const [timing, setTiming] = useState<IqamahChoice>(
    initial ? { kind: 'fixed', iso: initial.iqamah_time } : { kind: 'offset', minutes: 10 },
  );
  const [locationName, setLocationName] = useState(initial?.location_name ?? '');
  const [notes, setNotes] = useState(initial?.location_notes ?? '');
  const [sisters, setSisters] = useState(initial?.sisters_friendly ?? false);
  const [wudu, setWudu] = useState(initial?.wudu_nearby ?? false);
  const [repeat, setRepeat] = useState(false);
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  /** Null until they choose: the day of the first one. */
  const [chosenDays, setRepeatDays] = useState<number[] | null>(null);
  /** They've picked a time themselves, so changing the prayer leaves it alone. */
  const [timeChosen, setTimeChosen] = useState(initial !== undefined);
  const [localError, setLocalError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Settings depend on where the pin is, so they're re-read from storage on every render
  // (cheap) and this counter just forces a render after saving.
  const [, setSettingsVersion] = useState(0);
  const { settings: prayerSettings, saved: settingsSaved } = getPrayerSettings(coords);

  const changePrayerSettings = (next: PrayerSettings) => {
    savePrayerSettings(coords, next);
    setSettingsVersion((v) => v + 1);
  };
  const resetToDefault = () => {
    resetPrayerSettings(coords);
    setSettingsVersion((v) => v + 1);
  };

  const preview = resolveIqamah(timing, new Date(now));
  const repeatDays = chosenDays ?? [(preview ?? new Date(now)).getDay()];
  const offerJumuah = (preview !== null && isFriday(preview)) || jumuahComing(coords, new Date(now), prayerSettings);
  const options = SALAH_NAMES.filter((name) => name !== 'Jumuah' || offerJumuah);
  const suggested = preview ? suggestSalah(coords, preview, prayerSettings) : null;
  const salah = picked && options.includes(picked) ? picked : suggested;
  const timesLine = salah && preview ? describeWindow(coords, salah, preview, prayerSettings, new Date(now)) : null;
  const warning = salah && preview ? timingWarning(coords, salah, preview, prayerSettings) : null;
  // Jumu'ah can only ever repeat on Fridays.
  const effectiveDays = salah === 'Jumuah' ? [5] : repeatDays;

  const toggleDay = (day: number) =>
    setRepeatDays(repeatDays.includes(day) ? repeatDays.filter((d) => d !== day) : [...repeatDays, day]);

  const chooseTime = (choice: IqamahChoice) => {
    setTimeChosen(true);
    setTiming(choice);
  };
  /** Picking a prayer that isn't in yet also suggests when to hold it. */
  const pickPrayer = (name: SalahName) => {
    setPicked(name);
    if (timeChosen) return;
    const next = nextTimeFor(coords, name, new Date(), prayerSettings);
    setTiming(next ? { kind: 'manual', value: toTimeInput(next) } : { kind: 'offset', minutes: 10 });
  };

  const [step, setStep] = useState<Step>(editing ? 'check' : 'when');
  /** Here from the preview to change one part, so go straight back to it afterwards. */
  const [changing, setChanging] = useState(false);

  const go = (next: Step) => {
    setLocalError(null);
    setChanging(false);
    setStep(next);
  };
  const change = (part: Step) => {
    go(part);
    setChanging(true);
  };

  const heading = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    // Opening the sheet moves focus there by itself.
    if (firstStep.current) firstStep.current = false;
    else heading.current?.focus();
  }, [step]);

  useEffect(onReady, [onReady]);

  const showPreview = useEvent(onPreview);
  const pinLabel = open && step === 'check' && salah && preview ? `${SALAH_LABELS[salah]} ${formatClock(preview)}` : null;
  useEffect(() => showPreview(pinLabel), [pinLabel, showPreview]);

  /** What's wrong with one step's answers, if anything. */
  const problemWith = (which: Step, at: Date): string | null => {
    if (which === 'when') {
      const iqamah = resolveIqamah(timing, at);
      if (!salah) return 'Choose which prayer you are leading.';
      // A kept time may already have passed (the jama'ah is under way); the server allows that.
      if (!iqamah || (timing.kind !== 'fixed' && iqamah > addMinutes(at, LOOKAHEAD_MINUTES))) {
        return `Pick a ${startLabel(salah).toLowerCase()} time within the next ${LOOKAHEAD_MINUTES / 60} hours.`;
      }
      if (salah === 'Jumuah' && !isFriday(iqamah)) return "Jumu'ah is only on Fridays. Choose Dhuhr instead.";
    }
    if (which === 'where' && !locationName.trim()) return 'Add a short name for the place so people can find you.';
    if (which === 'check' && repeat && !editing && effectiveDays.length === 0) return 'Pick at least one day to repeat on.';
    return null;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const submittedAt = new Date();
    if (step !== 'check') {
      const problem = problemWith(step, submittedAt);
      if (problem) {
        if (step === 'where') document.getElementById('location-name')?.focus();
        return setLocalError(problem);
      }
      return go(changing ? 'check' : STEPS[STEPS.indexOf(step) + 1]);
    }
    for (const which of STEPS) {
      const problem = problemWith(which, submittedAt);
      if (!problem) continue;
      if (which !== 'check') change(which);
      return setLocalError(problem);
    }
    setLocalError(null);
    onSubmit({
      salah_name: salah!,
      iqamah_time: resolveIqamah(timing, submittedAt)!.toISOString(),
      location_name: locationName.trim(),
      location_notes: notes.trim() || null,
      sisters_friendly: sisters,
      wudu_nearby: wudu,
      repeatDays: repeat && !editing ? effectiveDays : null,
      photo,
    });
  };

  const number = STEPS.indexOf(step) + 1;
  const first = !changing && step === (editing ? 'check' : 'when');
  const back = () => (first ? onCancel() : go(changing ? 'check' : STEPS[number - 2]));
  const started = step !== 'when' || changing || picked !== null || timing.kind !== 'offset' || timing.minutes !== 10;
  const shownError = localError ?? (step === 'check' ? error : null);
  const title = { when: 'When are you praying?', where: 'Where will you be?', check: editing ? "Edit your jama'ah" : 'Ready to share?' }[step];

  const footer = (
    <div className="space-y-3">
      {/* Down here so it's in view wherever they've scrolled to. */}
      {shownError && <Callout tone="error">{shownError}</Callout>}
      <button type="submit" form="host-form" disabled={offline && step === 'check'} className={PRIMARY}>
        {step !== 'check' ? (changing ? 'Done' : 'Next') : editing ? 'Save changes' : 'Publish'}
      </button>
    </div>
  );

  return (
    <BottomSheet open={open} onClose={onCancel} onSwipeAway={started && !editing ? onPutAside : onCancel} labelledBy="create-title" footer={footer}>
      <form id="host-form" onSubmit={handleSubmit} noValidate>
        <div className="flex h-11 items-center justify-between">
          <button type="button" onClick={back} className="-ml-2 h-11 rounded-full px-2 font-semibold text-link">
            {first ? 'Cancel' : 'Back'}
          </button>
          {!editing && (
            <span className="text-sm text-muted">
              Step {number} of {STEPS.length}
            </span>
          )}
        </div>
        {!editing && (
          <div className="mt-1 mb-4 flex gap-1.5" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s} className={`h-[5px] flex-1 rounded-full ${i < number ? 'bg-brand' : 'bg-line'}`} />
            ))}
          </div>
        )}
        <h2 id="create-title" ref={heading} tabIndex={-1} className="mb-4 text-[1.6875rem] leading-tight font-semibold outline-none">
          {title}
        </h2>

        <div className="space-y-5">
          {step === 'when' && (
            <>
              <Field label="Prayer" hint={!picked && salah ? "suggested from prayer times" : undefined}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-1.5">
                  {options.map((name) => (
                    <Chip key={name} active={salah === name} onClick={() => pickPrayer(name)}>
                      {SALAH_LABELS[name]}
                    </Chip>
                  ))}
                </div>
              </Field>

              <Field label={startLabel(salah ?? 'Dhuhr')} hint={preview ? `at ${formatWhen(preview, now)}` : undefined}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-1.5">
                  {initial && (
                    <Chip active={timing.kind === 'fixed'} onClick={() => chooseTime({ kind: 'fixed', iso: initial.iqamah_time })}>
                      Keep {formatWhen(initial.iqamah_time, now)}
                    </Chip>
                  )}
                  {IQAMAH_OFFSETS.map((minutes) => (
                    <Chip
                      key={minutes}
                      active={timing.kind === 'offset' && timing.minutes === minutes}
                      onClick={() => chooseTime({ kind: 'offset', minutes })}
                    >
                      {minutes} min
                    </Chip>
                  ))}
                  <Chip
                    active={timing.kind === 'manual'}
                    onClick={() =>
                      timing.kind !== 'manual' && chooseTime({ kind: 'manual', value: toTimeInput(addMinutes(new Date(), 30)) })
                    }
                  >
                    Set a time
                  </Chip>
                </div>
                {timing.kind === 'manual' && (
                  <>
                    <input
                      type="time"
                      aria-label={`${startLabel(salah ?? 'Dhuhr')} time`}
                      aria-describedby="time-day"
                      value={timing.value}
                      onChange={(e) => chooseTime({ kind: 'manual', value: e.target.value })}
                      className={`${INPUT} mt-2`}
                    />
                    {/* A time that's already gone means tomorrow, which should never be a surprise. */}
                    <p id="time-day" className="mt-2 text-sm">
                      {preview ? (
                        <>
                          <strong className="font-semibold capitalize">{dayName(preview, now)}</strong>, in {formatWait(minutesUntil(preview.toISOString(), now))}
                        </>
                      ) : (
                        'Any time in the next 24 hours.'
                      )}
                    </p>
                  </>
                )}
              </Field>

              {warning && <Callout tone="warning">{warning}</Callout>}
              {timesLine && (
                <div>
                  <p className="text-sm text-muted">
                    {timesLine}
                    <button
                      type="button"
                      onClick={() => setSettingsOpen((o) => !o)}
                      aria-expanded={settingsOpen}
                      className="block min-h-6 py-1 text-left font-medium text-link underline underline-offset-4"
                    >
                      {METHODS[prayerSettings.method].label}
                    </button>
                  </p>
                  {settingsOpen && (
                    <PrayerSettingsPanel
                      settings={prayerSettings}
                      saved={settingsSaved}
                      coords={coords}
                      date={preview ?? new Date(now)}
                      onChange={changePrayerSettings}
                      onReset={resetToDefault}
                      onDone={() => setSettingsOpen(false)}
                    />
                  )}
                </div>
              )}
            </>
          )}

          {step === 'where' && (
            <>
              <PinSummary source={pinSource} gpsAccuracy={gpsAccuracy} onAdjust={onAdjustPin} />
              <Field label="Name of the place" htmlFor="location-name">
                <input
                  id="location-name"
                  value={locationName}
                  onChange={(e) => {
                    setLocationName(e.target.value);
                    setLocalError(null);
                  }}
                  maxLength={NAME_MAX}
                  placeholder="e.g. Library 3rd Floor"
                  autoComplete="off"
                  className={INPUT}
                />
              </Field>
              <Field label="How to find you" htmlFor="location-notes" hint="optional">
                <textarea
                  id="location-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={NOTES_MAX}
                  rows={2}
                  placeholder="e.g. Behind aisle 14, by the quiet study carrels"
                  className={`${INPUT} resize-none`}
                />
              </Field>
              <div className={`${CARD} divide-y divide-line`}>
                <Switch checked={sisters} onChange={setSisters} icon={<Users className="size-5" />} label="Sisters' space" />
                <Switch checked={wudu} onChange={setWudu} icon={<Droplets className="size-5" />} label="Wudu nearby" />
              </div>
              <Field label="Photo" hint="optional, helps people find indoor spots">
                <PhotoPicker value={photo} onChange={setPhoto} existing={initial} onError={setLocalError} />
              </Field>
            </>
          )}

          {step === 'check' && (
            <>
              {!editing && <p className="-mt-3 text-muted">This is what people nearby will see.</p>}
              <div className={`${CARD} divide-y divide-line px-4`}>
                <Summary
                  label="When"
                  value={salah && preview ? `${SALAH_LABELS[salah]}, ${formatClock(preview)} ${dayName(preview, now)}` : 'Not set'}
                  detail={preview ? (preview.getTime() > now ? `In ${formatWait(minutesUntil(preview.toISOString(), now))}` : 'Already started') : ''}
                  onChange={() => change('when')}
                />
                <Summary label="Where" value={locationName.trim() || 'No name yet'} detail={notes.trim()} onChange={() => change('where')} />
                <Summary
                  label="Good to know"
                  value={[sisters && "Sisters' space", wudu && 'Wudu nearby'].filter(Boolean).join(', ')}
                  detail={sisters ? (wudu ? '' : 'No wudu nearby') : wudu ? "No sisters' space" : "No sisters' space or wudu nearby"}
                  onChange={() => change('where')}
                />
              </div>
              {warning && <Callout tone="warning">{warning}</Callout>}

              {!editing && (
                <div className={CARD}>
                  <Switch checked={repeat} onChange={setRepeat} icon={<Repeat className="size-5" />} label="Repeat every week" />
                  {repeat && (
                    <div className="px-3.5 pb-3.5">
                      {salah !== 'Jumuah' && (
                        <div className="mb-2 flex justify-between gap-1" role="group" aria-label="Repeat on">
                          {WEEKDAY_CHIPS.map(({ day, label }) => (
                            <button
                              key={day}
                              type="button"
                              aria-pressed={repeatDays.includes(day)}
                              aria-label={DAY_NAMES[day]}
                              onClick={() => toggleDay(day)}
                              className={`grid size-10 place-items-center rounded-full border text-sm font-semibold ${
                                repeatDays.includes(day) ? 'border-ink bg-ink text-paper' : 'border-handle'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                      <p className="text-sm font-medium">
                        {effectiveDays.length > 0
                          ? `${formatDays(effectiveDays)} at ${preview ? formatClock(preview) : 'this time'}, here.`
                          : 'Pick the days it repeats on.'}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        It appears a day before each time, and stops after 30 days with nobody joining or whenever you stop it.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <p className="text-center text-sm text-muted">
                {editing ? (
                  'Everyone sees your changes straight away.'
                ) : hostingAs ? (
                  <>
                    Hosting as <strong className="font-semibold text-ink">{hostingAs.name ?? 'a verified host'}</strong>. You can change or cancel it at any time.
                  </>
                ) : (
                  <>
                    You're hosting anonymously, and can change or cancel it at any time.
                    {onSignIn && (
                      <>
                        {' '}
                        <button type="button" onClick={onSignIn} className="min-h-6 font-semibold text-link underline underline-offset-4">
                          Sign in
                        </button>{' '}
                        to show your name.
                      </>
                    )}
                  </>
                )}
              </p>
              {offline && (
                <p className="flex items-start gap-2.5 rounded-[1.125rem] bg-sand px-3.5 py-3 text-sm">
                  <WifiOff className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                  You're offline. Everything's kept here, so you can {editing ? 'save' : 'publish'} it once you're back online.
                </p>
              )}
            </>
          )}

        </div>
      </form>
    </BottomSheet>
  );
}

function Summary({ label, value, detail, onChange }: { label: string; value: string; detail: string; onChange: () => void }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] text-muted">{label}</p>
        {value && <p className="font-semibold break-words">{value}</p>}
        {detail && <p className="line-clamp-2 text-sm break-words text-muted">{detail}</p>}
      </div>
      <button type="button" onClick={onChange} aria-label={`Change ${label.toLowerCase()}`} className="-mr-2 h-11 shrink-0 rounded-full px-2 text-[0.9375rem] font-semibold text-link">
        Change
      </button>
    </div>
  );
}

function PinSummary({ source, gpsAccuracy, onAdjust }: { source: PinSource; gpsAccuracy: number | null; onAdjust: () => void }) {
  const needsAdjusting = source === 'map' || source === 'place';
  const lowAccuracy = source === 'gps' && gpsAccuracy !== null && gpsAccuracy > LOW_ACCURACY_M;
  const label = {
    gps: "The pin is where you are now",
    manual: 'The pin is at the location you set',
    place: 'The pin is at the place you searched for. Move it to the exact spot',
    map: "We don't know where you are, so the pin is in the middle of the map",
    adjusted: 'The pin is where you put it',
    existing: 'The pin is where it was',
  }[source];

  return (
    <div className={`rounded-[1.125rem] border p-3.5 ${needsAdjusting ? 'border-warning bg-warning text-on-warning' : 'border-line bg-card'}`}>
      <div className="flex items-start gap-2.5">
        <MapPin className={`mt-0.5 size-5 shrink-0 ${needsAdjusting ? '' : 'text-link'}`} aria-hidden />
        <div className="flex-1">
          <p className="font-medium">{label}</p>
          {lowAccuracy && <p className="mt-0.5 text-sm text-muted">That's only accurate to {Math.round(gpsAccuracy)} m here, so move it to the exact spot.</p>}
        </div>
      </div>
      <button
        type="button"
        onClick={onAdjust}
        className={`mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[0.875rem] text-sm font-semibold ${needsAdjusting ? 'bg-ink text-paper' : 'bg-sand text-link'}`}
      >
        <Move className="size-4" aria-hidden /> Move the pin
      </button>
    </div>
  );
}

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  const text = (
    <>
      {label}
      {hint && <span className="text-sm font-normal text-muted">{hint}</span>}
    </>
  );
  const classes = 'mb-2 flex flex-wrap items-baseline gap-x-2 font-semibold';
  // A label for one input, or the name of a group of buttons.
  return htmlFor ? (
    <div>
      <label htmlFor={htmlFor} className={classes}>
        {text}
      </label>
      {children}
    </div>
  ) : (
    <div role="group" aria-label={label}>
      <p className={classes}>{text}</p>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-2 text-[0.9375rem] font-medium ${active ? 'border-ink bg-ink text-paper' : 'border-handle bg-card hover:bg-sand'}`}
    >
      {children}
    </button>
  );
}
