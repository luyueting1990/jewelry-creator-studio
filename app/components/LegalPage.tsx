import Link from "next/link";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-12 text-sm leading-relaxed text-stone-800">
      <h1 className="font-display text-3xl font-black text-black">{title}</h1>
      <p className="mt-1 text-xs text-stone-500">Last updated {updated}</p>
      <div className="mt-8 space-y-4 [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-black [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </div>
      <Link href="/" className="mt-10 inline-block underline">
        ← Back to the studio
      </Link>
    </main>
  );
}
