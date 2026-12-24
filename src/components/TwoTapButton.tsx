import { useEffect, useState } from 'react';

const CONFIRM_TIMEOUT_MS = 4000;

/** Removes something from a list, on the second tap. */
export function TwoTapButton({ label, of, onConfirm }: { label: string; /** What it's for, for screen readers. */ of: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      type="button"
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      aria-label={armed ? `Tap again to ${label.toLowerCase()} ${of}` : `${label} ${of}`}
      className={`h-11 rounded-full px-3 text-sm font-semibold ${armed ? 'bg-danger text-card' : '-mr-2 text-danger hover:bg-sand'}`}
    >
      {armed ? 'Tap again' : label}
    </button>
  );
}
