import type { MetadataRoute } from "next";

export const dynamic = "force-static";

/** Makes Orbit Meet installable: "Add to Home Screen" on iPhone, "Install app" on Android and in Chrome/Edge. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Orbit Meet",
    short_name: "Orbit Meet",
    description: "Crystal-clear voice and video meetings, screen sharing and chat.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["business", "productivity", "social"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Get the apps", url: "/download", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
