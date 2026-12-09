import { HowItWorks } from "./components/HowItWorks";
import Link from "next/link";
import { ClientStudio } from "./components/ClientStudio";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="mt-2 font-display text-3xl sm:text-4xl font-black leading-[1.1] tracking-tight">An AI content creator customized for your jewelry brand.</h1>
      <p className="mt-3 text-stone-600">
        Add earrings, rings, bracelets or necklaces (combine up to 3 pieces, or 10 with membership), your own photos or an AI model, and a
        post, video or storyline whose style you love. You get on-brand photos or a 8-second Reel that keep every real piece exactly as it is.
      </p>
      <Link
        href="/trends"
        className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-black bg-nwb-lilac/40 p-4 transition hover:bg-nwb-lilac/60"
      >
        <span>
          <span className="block font-display text-lg font-bold">✨ Not sure what to post?</span>
          <span className="block text-sm text-stone-700">See this week&apos;s trending Reel ideas, picked by AI. One tap to make your version.</span>
        </span>
        <span className="shrink-0 rounded-full bg-black px-4 py-2 text-xs font-medium text-white">Trends →</span>
      </Link>
      <HowItWorks />
      <div className="mt-8">
        <ClientStudio />
      </div>
    </main>
  );
}
