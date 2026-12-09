"use client";

type Chip = { id: string; label: string; help: string };

/** A row of choice chips, each with a ? that explains it. */
export function ChipRow({
  title,
  items,
  value,
  onChange,
  help,
  setHelp,
}: {
  title: string;
  items: readonly Chip[];
  value: string;
  onChange: (id: string) => void;
  help: string | null;
  setHelp: (key: string | null) => void;
}) {
  const open = items.find((m) => help === `${title}:${m.id}`);
  return (
    <div className="mt-4">
      <p className="text-sm font-medium">{title}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {items.map((m) => {
          const key = `${title}:${m.id}`;
          const on = value === m.id;
          return (
            <span
              key={m.id}
              className={`inline-flex items-center rounded-full border text-xs ${on ? "border-black bg-black text-white" : "border-stone-300 hover:border-black"}`}
            >
              <button type="button" onClick={() => onChange(m.id)} aria-pressed={on} className="py-1.5 pl-3 pr-1.5">
                {m.label}
              </button>
              <button
                type="button"
                onClick={() => setHelp(help === key ? null : key)}
                aria-label={`What is ${m.label}?`}
                aria-expanded={help === key}
                className={`mr-1 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${on ? "bg-white/20" : "bg-stone-100 text-stone-600"}`}
              >
                ?
              </button>
            </span>
          );
        })}
      </div>
      {open && (
        <p className="mt-2 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">
          <span className="font-medium">{open.label}:</span> {open.help}
        </p>
      )}
    </div>
  );
}
