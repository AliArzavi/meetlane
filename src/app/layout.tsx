import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import { AppInstall } from "@/components/app-install";
import { DesktopTitleBar } from "@/components/desktop-title-bar";
import { SHARE_IMAGE, SITE_URL } from "@/lib/site";
import "./globals.css";
import "./meetlane.css";

// One family for the whole product: crisp at small UI sizes, firm in headlines.
const sans = Instrument_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });

const TITLE = "Meetlane — Video meetings that just work";
const DESCRIPTION = "Start a video meeting in one click. HD voice and video, screen sharing and chat, in your browser or the Meetlane app.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Meetlane", url: "/", title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
  applicationName: "Meetlane",
  icons: {
    icon: [{ url: "/favicon.ico?v=3", sizes: "any" }, { url: "/favicon.svg?v=3", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Meetlane", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={sans.variable}><body><DesktopTitleBar />{children}<AppInstall /></body></html>;
}
