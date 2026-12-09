import { HowItWorks } from "./components/HowItWorks";
import { Studio } from "./components/Studio";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="mt-2 font-display text-3xl sm:text-4xl font-black leading-[1.1] tracking-tight">An AI content creator customized for your jewelry brand.</h1>
      <p className="mt-3 text-stone-600">
        Add earrings, rings, bracelets or necklaces (combine up to 3 pieces, or 10 with membership), your own photos or an AI model, and a
        post, video or storyline whose style you love. You get on-brand photos or a 5-second video that keep every real piece exactly as it is.
      </p>
      <HowItWorks />
      <div className="mt-8">
        <Studio />
      </div>
    </main>
  );
}
