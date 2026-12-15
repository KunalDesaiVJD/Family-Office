/** @type {import('next').NextConfig} */

// Sites the browser uses to reach the portal, e.g. "familyoffice-ten.vercel.app".
// Server actions (sign-in, forms) are accepted only from these origins when the
// portal on the office PC is reached through the Vercel site.
const allowedOrigins = (process.env.FWOS_PUBLIC_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Self-contained server build for the office PC only; Vercel builds are unaffected.
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" } : {}),
  // Icons and the app manifest change only with a release: let phones and
  // Vercel's edge keep them for a day instead of asking the office PC (across
  // the tunnel) on every visit.
  async headers() {
    const day = "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800";
    return ["/icons/:path*", "/apple-icon.png", "/icon.svg", "/manifest.webmanifest", "/offline.html"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: day }],
    }));
  },
  experimental: {
    // Keep screens the browser has already shown (dynamic) or fetched in the
    // background (static: the main screens, see NavPrefetcher) for a short
    // time, so a click shows them at once instead of crossing the tunnel.
    // Any form submit (server action) or live update clears this cache, and
    // live figures arrive over the live stream.
    staleTimes: { dynamic: 30, static: 120 },
    ...(allowedOrigins.length ? { serverActions: { allowedOrigins } } : {}),
  },
};

export default nextConfig;
