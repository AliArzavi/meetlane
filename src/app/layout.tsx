import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import { AppInstall } from "@/components/app-install";
import "./globals.css";
import "./meetlane.css";

// One family for the whole product: crisp at small UI sizes, firm in headlines.
const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "Meetlane — Video meetings that just work",
  description: "Start a video meeting in one click. HD voice and video, screen sharing and chat — in your browser or the Meetlane app.",
  applicationName: "Meetlane",
  icons: {
    icon: [{ url: "/favicon.svg?v=2", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Meetlane", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={sans.variable}><body>{children}<AppInstall /></body></html>;
}
