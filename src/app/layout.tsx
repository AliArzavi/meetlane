import type { Metadata, Viewport } from "next";
import { AppInstall } from "@/components/app-install";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orbit Meet — Crystal-clear voice meetings",
  description: "A simple space for voice meetings, screen sharing, and team conversations.",
  applicationName: "Orbit Meet",
  icons: {
    icon: [{ url: "/favicon.svg?v=2", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Orbit Meet", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<AppInstall /></body></html>;
}
