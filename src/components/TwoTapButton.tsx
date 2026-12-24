import { useEffect, useState } from 'react';

const CONFIRM_TIMEOUT_MS = 4000;

interface Props {
  label: string;
  /** What it's for, for screen readers. */
  of: string;
  /** Rarely needed, so it shouldn't stand out. */
  quiet?: boolean;
  onConfirm: () => void;
}

/** Removes something from a list, on the second tap. */
export function TwoTapButton({ label, of, quiet, onConfirm }: Props) {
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
      className={`h-11 rounded-full px-3 text-sm font-semibold ${armed ? 'bg-danger text-card' : `-mr-2 hover:bg-sand ${quiet ? 'text-muted' : 'text-danger'}`}`}
    >
      {armed ? 'Tap again' : label}
    </button>
  );
}
