import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Research Assistant",
    short_name: "Research AI",
    description: "Upload research papers, create structured summaries, and ask grounded questions.",
    start_url: "/",
    display: "standalone",
    background_color: "#0f1012",
    theme_color: "#16171a",
    orientation: "any",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
