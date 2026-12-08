import { DM_Sans, Fraunces, Instrument_Serif, Syne, Unbounded } from "next/font/google";

// Temporary page for picking the display font. Delete once one is chosen.
const instrument = Instrument_Serif({ subsets: ["latin"], weight: ["400"], style: ["normal", "italic"] });
const fraunces = Fraunces({ subsets: ["latin"], weight: ["300"] });
const syne = Syne({ subsets: ["latin"], weight: ["500"] });
const unbounded = Unbounded({ subsets: ["latin"], weight: ["300"] });
const dmSans = DM_Sans({ subsets: ["latin"], weight: ["400"] });

const OPTIONS = [
  { n: 1, name: "Instrument Serif", note: "fashion magazine, elegant", cls: instrument.className, bg: "bg-nwb-pink" },
  { n: 2, name: "Instrument Serif italic", note: "same, softer and more playful", cls: `${instrument.className} italic`, bg: "bg-nwb-lilac" },
  { n: 3, name: "Fraunces Light", note: "vintage, warm serif", cls: fraunces.className, bg: "bg-nwb-sky" },
  { n: 4, name: "Syne Medium", note: "quirky, art-school", cls: syne.className, bg: "bg-nwb-mint" },
  { n: 5, name: "Unbounded Light", note: "wide, y2k, airy", cls: unbounded.className, bg: "bg-nwb-orange" },
  { n: 6, name: "DM Sans", note: "clean and simple", cls: dmSans.className, bg: "bg-nwb-pink" },
];

export default function Fonts() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <p className="text-sm text-stone-500">Lighter options. Pick a number for the Jewelry Creator Studio headings.</p>
      {OPTIONS.map((o) => (
        <section key={o.n} className="rounded-2xl border border-black/10 p-6">
          <div className="flex items-center gap-3 text-sm">
            <span className={`flex h-8 w-8 items-center justify-center rounded-full font-semibold ${o.bg}`}>{o.n}</span>
            <span className="font-medium">{o.name}</span>
            <span className="text-stone-500">· {o.note}</span>
          </div>
          <p className={`${o.cls} mt-4 text-sm uppercase tracking-[0.2em]`}>Jewelry Creator Studio</p>
          <h1 className={`${o.cls} mt-2 text-5xl leading-[1.1]`}>An AI content creator for your jewelry brand.</h1>
          <h2 className={`${o.cls} mt-4 text-2xl`}>The jewelry</h2>
        </section>
      ))}
    </main>
  );
}
