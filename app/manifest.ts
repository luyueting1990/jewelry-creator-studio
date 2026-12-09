import type { MetadataRoute } from "next";

/** Lets people add the app to their phone's home screen; it then opens full-screen like a native app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Jewelry Creator Studio",
    short_name: "Jewelry Studio",
    description: "An AI content creator customized for your jewelry brand.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
