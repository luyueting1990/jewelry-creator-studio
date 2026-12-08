// Copies ffmpeg.wasm's browser files into public/ so they load from our own origin at runtime.
// Turbopack can't bundle its Worker (dynamic `new URL(...)`), so the app imports it from /ffmpeg instead.
import { cpSync, existsSync, mkdirSync } from "node:fs";

const src = "node_modules/@ffmpeg/ffmpeg/dist/esm";
if (existsSync(src)) {
  mkdirSync("public/ffmpeg", { recursive: true });
  cpSync(src, "public/ffmpeg", { recursive: true });
}
