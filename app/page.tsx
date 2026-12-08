import { Studio } from "./components/Studio";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-stone-900">Jewelry Creator Studio</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">A photo shoot for your jewelry, true to the real piece.</h1>
      <p className="mt-3 text-stone-600">
        Add earrings, rings, bracelets or necklaces (combine up to 3 pieces, or 10 with membership), your own photos or an AI model, and a
        post, video or storyline whose style you love. You get four on-brand shots that keep every real piece exactly as it is.
      </p>
      <div className="mt-10">
        <Studio />
      </div>
    </main>
  );
}
