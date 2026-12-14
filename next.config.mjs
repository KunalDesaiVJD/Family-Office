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
  ...(allowedOrigins.length ? { experimental: { serverActions: { allowedOrigins } } } : {}),
};

export default nextConfig;
