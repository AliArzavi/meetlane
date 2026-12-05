import type { Metadata } from "next";
import { DownloadPage } from "@/components/download-page";
import { getLatestRelease } from "@/lib/releases";
import "./download.css";

export const metadata: Metadata = {
  title: "Download Orbit Meet — Windows, Mac, Linux, Android & iPhone",
  description: "Get Orbit Meet for your computer and phone: crystal-clear voice and video meetings with system-wide mute, push-to-talk, a tray icon and notifications.",
};

export default async function Download() {
  return <DownloadPage release={await getLatestRelease()} />;
}
