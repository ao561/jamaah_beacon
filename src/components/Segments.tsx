/** Two or three choices in one track, of which one is on. */
export function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex h-10 shrink-0 rounded-full bg-sand p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-full px-3 text-sm font-medium ${value === option.value ? 'bg-ink text-paper' : 'text-ink'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
