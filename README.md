# Never Post Boring

An AI content studio for jewelry brands (formerly Jewelry Creator Studio). Live at **https://jewelry-creator-studio.vercel.app**

Small jewelry brands upload their pieces (or paste a product link), pick a model (their own photos, an AI model described in words, or no model for still life), and show a style they love (a post, screenshot, video or a written storyline). The app writes a shot brief and makes 4 on-brand photos that keep every real piece exactly as it is, then turns the favorite into a 5-second video with music.

## Features

- **Jewelry types:** earrings, rings, bracelets, necklaces; combine up to 3 pieces of one type (10 for members), with stacking rules (ear stacks, ring stacks, layered necklaces)
- **True to size:** earrings take their real size in mm; a size check measures the earring against the ear in each shot and flags anything more than 20% off
- **Product link import:** pulls a piece's photos (and its listed size) from a shop page
- **Revisions:** regenerate any shot with plain-language revision ideas; every version is kept
- **Instagram sizes:** 4:5 feed, 1:1 square, 9:16 story/reel
- **Video:** 5-second clip from any shot, music upload or recommendation, MP4 export at 30 fps in 2K or 4K (in the browser)
- **Accounts:** sign in, every shoot saved to a private library, credit balance and history
- **Credits:** 3 free shoots; a photo shoot is 1, a video is 3, a scene filmed again is 1; packs of 5 / 15 / 40 through Stripe Checkout, refunds when a generation fails
- **Safety:** consent check for real faces, usage limits, row-level security, AI note on every page

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Gemini 3.5 Flash-Lite (brief, ideas, size check) and Gemini 3.1 Flash Image, "Nano Banana 2" (photos) · fal.ai Kling (video) · ffmpeg.wasm (export) · Supabase (auth, Postgres, storage) · Stripe (payments) · Vercel (hosting) · Vitest

## How it works

| Step | Route | What it does |
| --- | --- | --- |
| Shot brief | `POST /api/brief` | Reads the reference or storyline and returns lighting, framing, pose, background, palette, mood, camera and music |
| Photos | `POST /api/generate` | Product photos + model + brief → 4 shots, or one reshoot with a revision |
| Ideas | `POST /api/revise` | 4 revision ideas for a shot |
| Size check | `POST /api/check` | Finds the ear and earring, compares their ratio with the real size |
| Product link | `POST /api/product-link` | Reads a shop page's photos and listed size |
| Video | `POST /api/video`, `GET /api/video/[id]` | Starts and polls a 5-second video job |
| Credits | `GET /api/credits`, `POST /api/checkout`, `POST /api/stripe-webhook` | Balance, Stripe Checkout, credits after payment |

Without API keys the app runs in demo mode, so the whole flow can be tried for free.

## Environment variables

See `.env.example`: `GEMINI_API_KEY`, `FAL_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

## Database

SQL migrations live in `supabase/migrations/` (shoots and shots, feedback, table grants, credits). Run them in order in the Supabase SQL editor.

## Development

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # Vitest
npx tsc --noEmit && npx eslint app lib
```
