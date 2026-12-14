import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { THEME_COLORS, themeBootScript } from "@/components/theme/theme";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Family Wealth OS",
    template: "%s · Family Wealth OS",
  },
  description:
    "Private family wealth command centre — consolidated net worth, broker, Tally, insurance, tax, reconciliation and document operations.",
  applicationName: "Family Wealth OS",
  robots: { index: false, follow: false },
  // Full-screen app mode when added to the iPhone home screen.
  appleWebApp: {
    capable: true,
    title: "Wealth OS",
    // Status bar follows the app's own header colour in either theme.
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: THEME_COLORS.dark,
  width: "device-width",
  initialScale: 1,
  // Draw under the notch / home indicator; layout pads with safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // The theme class is set before paint by the boot script, so React must
    // not complain that the server rendered <html> without it.
    <html lang="en" className={`${inter.variable} dark`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="font-sans text-ink antialiased">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
