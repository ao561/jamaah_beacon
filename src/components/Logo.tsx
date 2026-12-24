/** A mihrab arch with someone at its centre. The same drawing as public/icon.svg and index.html. */
export function Logo({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 34 34" className={className} aria-hidden>
      <rect width="34" height="34" rx="17" className="fill-brand" />
      <path d="M9 25V16.5C9 11.5 13 9.6 17 6.5c4 3.1 8 5 8 10V25" fill="none" className="stroke-on-brand" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="17" cy="18" r="2.6" className="fill-on-brand" />
    </svg>
  );
}
