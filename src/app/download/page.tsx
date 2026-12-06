import type { Metadata } from "next";
import { DownloadPage } from "@/components/download-page";
import { getLatestRelease } from "@/lib/releases";
import { SHARE_IMAGE } from "@/lib/site";
import "./download.css";

const TITLE = "Download Meetlane — Windows, Mac, Linux, Android and iPhone";
const DESCRIPTION = "Get Meetlane for your computer and phone: video meetings with system-wide mute, push to talk, a tray icon and notifications.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/download" },
  openGraph: { type: "website", siteName: "Meetlane", url: "/download", title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
};

export default async function Download() {
  return <DownloadPage release={await getLatestRelease()} />;
}
