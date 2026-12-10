import type { MetadataRoute } from "next";

/** Web app manifest: name and icons used when the app is added to a phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Quản lý trường",
    short_name: "Quản lý trường",
    description: "Điểm danh, học phí và quản lý trường",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0b8a6b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
