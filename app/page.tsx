import { Studio } from "./components/Studio";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-rose-600">Jewelry Creator Studio</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">A photo shoot for your earrings, true to size.</h1>
      <p className="mt-3 text-stone-600">
        Add your earring and its size, your own photos as the model, and a post or video whose style you love. You get four
        on-brand shots that keep the real earring and its real scale.
      </p>
      <div className="mt-10">
        <Studio />
      </div>
    </main>
  );
}
