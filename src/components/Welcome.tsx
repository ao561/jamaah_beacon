import { useEffect, useRef } from 'react';
import { PRIMARY, SECONDARY } from './ui';

interface Props {
  /** `withLocation` is false when they'd rather look around first. */
  onDone: (withLocation: boolean) => void;
}

/** What someone sees on their very first visit: what this is, and why it asks for their location. */
export function Welcome({ onDone }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDone(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-[1300] flex bg-paper md:items-center md:justify-center md:bg-ink/50 md:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        className="flex w-full flex-col overflow-y-auto bg-paper md:max-h-full md:max-w-md md:rounded-[1.75rem] md:shadow-2xl"
      >
        <Picture />
        <div className="flex grow flex-col px-6 pt-6 [@media(max-height:40rem)]:pt-4">
          <h2 id="welcome-title" ref={title} tabIndex={-1} className="text-[2rem] max-[22rem]:text-[1.75rem] leading-[1.15] font-semibold outline-none">
            Pray in jama'ah, wherever you are
          </h2>
          <p className="mt-3 text-muted">
            Find people praying together near you, now or in the next 24 hours, or host your own in under a minute. No sign-up.
          </p>
          <p className="mt-4 mb-4 rounded-[1.125rem] bg-sand px-4 py-3.5 text-[0.9375rem]">
            <strong className="font-semibold">Why location helps:</strong> it shows what's in walking distance. Your exact location stays on
            your phone unless you host.
          </p>
          {/* In reach even where the rest has to scroll. */}
          <div className="sticky bottom-0 -mx-6 mt-auto space-y-2.5 bg-paper px-6 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => onDone(true)} className={PRIMARY}>
              Use my location
            </button>
            <button type="button" onClick={() => onDone(false)} className={SECONDARY}>
              Look around first
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const MATS = [
  { x: 39, mat: '#1c6349', edge: '#a9d3be' },
  { x: 92, mat: '#7a2f22', edge: '#efc7a6' },
  { x: 145, mat: '#1c6349', edge: '#a9d3be' },
];

/** Prayer mats through an arch, on a pattern of eight-pointed stars. */
function Picture() {
  return (
    <div className="relative h-[min(38dvh,calc(100dvh-29rem))] min-h-28 shrink-0 overflow-hidden bg-[#1c6349] md:h-72" aria-hidden>
      <svg className="absolute inset-0 size-full">
        <defs>
          <pattern id="stars" width="80" height="80" patternUnits="userSpaceOnUse" x="-5" y="-2">
            <g fill="none" stroke="#5e9c82" strokeWidth="1.5">
              <rect x="17" y="17" width="46" height="46" />
              <rect x="17" y="17" width="46" height="46" transform="rotate(45 40 40)" />
              <path d="M40 0v7.5M40 72.5V80M0 40h7.5M72.5 40H80" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#stars)" />
      </svg>
      <svg viewBox="0 0 230 290" className="absolute bottom-0 left-1/2 h-[82%] -translate-x-1/2">
        <path d="M8 290V138C8 74 70 58 115 12c45 46 107 62 107 126v152z" className="fill-paper" />
        <path d="M30 290V146c0-50 50-64 85-101 35 37 85 51 85 101v144z" fill="#e9c98b" />
        <path d="M30 290V214h170v76z" fill="#c98f45" />
        <path d="M30 218c30-20 54-22 86-8s58 10 84-6v20H30z" fill="#d9a95f" />
        <circle cx="115" cy="150" r="27" fill="#fff6e2" />
        {MATS.map(({ x, mat, edge }) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <path d="M0 290l6-66h34l6 66z" fill={mat} />
            <path d="M10 290l3-36c0-9 6-12 10-18 4 6 10 9 10 18l3 36z" fill="none" stroke={edge} strokeWidth="2" />
          </g>
        ))}
      </svg>
    </div>
  );
}
