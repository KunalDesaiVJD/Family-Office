import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";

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
    // Dark status-bar text over the light app header.
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#f5f7fb",
  width: "device-width",
  initialScale: 1,
  // Draw under the notch / home indicator; layout pads with safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans text-ink antialiased">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
