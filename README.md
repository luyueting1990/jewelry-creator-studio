# Jewelry Creator Studio

An AI content creator customized for your jewelry brand. Add up to 3 pieces (earrings, rings, bracelets, necklaces) with product photos (earrings also take their real size in mm), a model (your own photos, an AI model described in words, or no model), a style reference or storyline, and music. Jewelry Creator Studio writes a shot brief and generates 4 on-brand photos that keep every real piece exactly as it is.

## How it works

1. **Upload** — product photos + length/width in mm, model photos (with consent) or a model description, and a style reference.
2. **Shot brief** (`app/api/brief`) — Gemini reads the reference (image, video or link) and returns JSON: lighting, framing, pose, background, palette, mood and camera movement, validated with Zod. The mm size becomes a plain-language scale line (`lib/brief.ts`), because image models ignore millimetres but understand "reaches the jawline".
3. **Generate** (`app/api/generate`) — Nano Banana (Gemini image model) gets the product photos, the model photos or description, and the brief, and returns 4 variations.

Coming next: a scale check with MediaPipe face landmarks, image-to-video with music, accounts and credits.

## Run it

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY; without it the app runs in demo mode
npm run dev
```

API keys are only used in server routes and never reach the browser.
