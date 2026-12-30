import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The same "@/..." imports the app uses, so tests can load its routes.
export default defineConfig({ resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "") } } });
