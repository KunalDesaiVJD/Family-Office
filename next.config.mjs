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
  experimental: {
    // Keep screens the browser has already shown for a short time, so going
    // back to a tab is instant. Any form submit (server action) clears this
    // cache, and live figures will arrive over the live stream.
    staleTimes: { dynamic: 30, static: 300 },
    ...(allowedOrigins.length ? { serverActions: { allowedOrigins } } : {}),
  },
};

export default nextConfig;
