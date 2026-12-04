import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orbit Meet — Crystal-clear voice meetings",
  description: "A simple space for voice meetings, screen sharing, and team conversations.",
  icons: { icon: [{ url: "/favicon.svg?v=2", type: "image/svg+xml" }], apple: "/favicon.svg?v=2" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
