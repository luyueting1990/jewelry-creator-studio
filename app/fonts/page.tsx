import { Archivo_Black, Bricolage_Grotesque, Instrument_Serif, Syne, Unbounded } from "next/font/google";

// Temporary page for picking the display font. Delete once one is chosen.
const unbounded = Unbounded({ subsets: ["latin"], weight: ["800"] });
const syne = Syne({ subsets: ["latin"], weight: ["800"] });
const archivo = Archivo_Black({ subsets: ["latin"], weight: ["400"] });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["800"] });
const instrument = Instrument_Serif({ subsets: ["latin"], weight: ["400"], style: ["normal", "italic"] });

const OPTIONS = [
  { n: 1, name: "Unbounded", note: "wide, rounded, y2k", cls: unbounded.className, bg: "bg-nwb-pink" },
  { n: 2, name: "Syne", note: "quirky, art-school, editorial", cls: syne.className, bg: "bg-nwb-lilac" },
  { n: 3, name: "Archivo Black", note: "loud, poster-like, clean", cls: archivo.className, bg: "bg-nwb-sky" },
  { n: 4, name: "Bricolage Grotesque", note: "playful, chunky, friendly", cls: bricolage.className, bg: "bg-nwb-mint" },
  { n: 5, name: "Instrument Serif (italic)", note: "fashion magazine, soft", cls: `${instrument.className} italic`, bg: "bg-nwb-orange" },
];

export default function Fonts() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <p className="text-sm text-stone-500">Pick a number for the Jewelry Creator Studio headings.</p>
      {OPTIONS.map((o) => (
        <section key={o.n} className="rounded-2xl border border-black/10 p-6">
          <div className="flex items-center gap-3 text-sm">
            <span className={`flex h-8 w-8 items-center justify-center rounded-full font-semibold ${o.bg}`}>{o.n}</span>
            <span className="font-medium">{o.name}</span>
            <span className="text-stone-500">· {o.note}</span>
          </div>
          <p className={`${o.cls} mt-4 text-sm uppercase tracking-[0.2em]`}>Jewelry Creator Studio</p>
          <h1 className={`${o.cls} mt-2 text-5xl leading-[1.05]`}>An AI content creator for your jewelry brand.</h1>
          <h2 className={`${o.cls} mt-4 text-2xl`}>The jewelry</h2>
        </section>
      ))}
    </main>
  );
}
