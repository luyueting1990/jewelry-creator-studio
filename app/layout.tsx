import type { Metadata } from "next";
import { Bodoni_Moda, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Link from "next/link";
import { AccountMenu } from "./components/AccountMenu";
import { Feedback } from "./components/Feedback";
import { AuthHashHandler } from "./components/AuthHashHandler";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Heavy high-contrast serif, close to the Never Wear Boring wordmark.
const display = Bodoni_Moda({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["700", "900"],
});

export const metadata: Metadata = {
  title: "Never Post Boring",
  description: "Never Post Boring: an AI content studio customized for your jewelry brand: on-brand photos and videos that keep every real piece exactly as it is.",
  appleWebApp: { capable: true, title: "Never Post Boring", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-white text-black">
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
          <Link href="/" className="min-w-0 leading-tight">
            <span className="block truncate font-display text-xs font-black uppercase tracking-[0.15em] sm:text-sm sm:tracking-[0.25em]">
              Never Post Boring
            </span>
            <span className="block font-display text-[11px] italic text-stone-500 sm:text-xs">✦ AI content studio for jewelry brands</span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Link href="/trends" className="rounded-full border border-black px-3 py-1.5 text-xs font-medium hover:bg-stone-100">
              ✨ Trends
            </Link>
            <AccountMenu />
          </div>
        </header>
        {children}
        <footer className="mx-auto mt-auto flex w-full max-w-3xl flex-col items-center gap-2 px-4 pb-10 pt-8 text-center text-xs text-stone-500 sm:px-6">
          <p>Results are AI-generated. Check them before you post.</p>
          <nav className="flex items-center gap-4">
            <Link href="/terms" className="underline">Terms</Link>
            <Link href="/privacy" className="underline">Privacy</Link>
            <Feedback />
          </nav>
        </footer>
        <AuthHashHandler />
      </body>
    </html>
  );
}
