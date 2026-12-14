import type { MetadataRoute } from "next";

// Installable app ("Add to Home Screen") on Android and iPhone.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Family Wealth OS",
    short_name: "Wealth OS",
    description: "Private family wealth command centre.",
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#080d18",
    theme_color: "#080d18",
    categories: ["finance", "business"],
    shortcuts: [
      { name: "Broker Hub", url: "/broker-hub" },
      { name: "Funds Register", url: "/funds-register" },
      { name: "Workflow Centre", url: "/workflow-centre" },
    ],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
