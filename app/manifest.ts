import type { MetadataRoute } from "next";

/** Gives the dashboard an installable home-screen identity. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Pataa",
    short_name: "Pataa",
    start_url: "/",
    display: "standalone",
    background_color: "#fcfaf5",
    theme_color: "#154437",
    icons: [
      { src: "/pataa-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pataa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
