import { BadgeCheck, Droplets, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { SALAH_LABELS } from '../lib/config';
import { countFilters, NO_FILTERS, type Filters } from '../lib/filters';
import { RADII_KM } from '../lib/nearby';
import { SALAH_NAMES } from '../lib/types';
import { BottomSheet } from './BottomSheet';
import { CARD, PRIMARY, SheetHeader, Switch } from './ui';

const DISTANCES = [null, 1, ...RADII_KM] as const;

interface Props {
  filters: Filters;
  onChange: (filters: Filters) => void;
  /** How many the list shows with these filters. */
  count: number;
  onClose: () => void;
}

export function FilterSheet({ filters, onChange, count, onClose }: Props) {
  const set = (changes: Partial<Filters>) => onChange({ ...filters, ...changes });
  const any = countFilters(filters) > 0;

  const footer = (
    <button type="button" onClick={onClose} className={PRIMARY}>
      {count === 0 ? 'Nothing matches' : `Show ${count} jama'ah${count === 1 ? '' : 's'}`}
    </button>
  );

  return (
    <BottomSheet open onClose={onClose} labelledBy="filters-title" footer={footer}>
      <div className="space-y-5">
        <div>
          <SheetHeader id="filters-title" title="Filters" onClose={onClose} />
          <button
            type="button"
            disabled={!any}
            onClick={() => onChange(NO_FILTERS)}
            className="-mt-1 -ml-2 h-9 rounded-full px-2 text-sm font-semibold text-link disabled:text-muted"
          >
            Clear all
          </button>
        </div>

        <Choices label="Prayer">
          {(['All', ...SALAH_NAMES] as const).map((salah) => (
            <Choice key={salah} on={filters.salah === salah} onClick={() => set({ salah })}>
              {salah === 'All' ? 'All' : SALAH_LABELS[salah]}
            </Choice>
          ))}
        </Choices>

        <div className={`${CARD} divide-y divide-line`}>
          <Switch checked={filters.sisters} onChange={(sisters) => set({ sisters })} icon={<Users className="size-5" />} label="Sisters' space" />
          <Switch checked={filters.wudu} onChange={(wudu) => set({ wudu })} icon={<Droplets className="size-5" />} label="Wudu nearby" />
          <Switch checked={filters.verified} onChange={(verified) => set({ verified })} icon={<BadgeCheck className="size-5" />} label="Verified hosts" />
        </div>

        <Choices label="Distance" hint="Automatic looks further when little is on.">
          {DISTANCES.map((radiusKm) => (
            <Choice key={radiusKm} on={filters.radiusKm === radiusKm} onClick={() => set({ radiusKm })}>
              {radiusKm === null ? 'Automatic' : `${radiusKm} km`}
            </Choice>
          ))}
        </Choices>
      </div>
    </BottomSheet>
  );
}

function Choices({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 font-semibold">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
      {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}
    </div>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-11 rounded-full border px-4 text-[0.9375rem] font-medium ${on ? 'border-ink bg-ink text-paper' : 'border-handle bg-card hover:bg-sand'}`}
    >
      {children}
    </button>
  );
}
