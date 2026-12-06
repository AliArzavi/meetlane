"use client";

import type { CSSProperties, ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

/** Flat colours with white text (all pass WCAG AA for large text), chosen to sit next to Meetlane blue. */
const AVATAR_COLORS = ["#3E46F4", "#0F766E", "#B45309", "#BE185D", "#6D28D9", "#0369A1", "#4D7C0F", "#C2410C", "#7E22CE", "#1D4ED8", "#047857", "#9F1239"];

function nameHash(name: string) {
  let hash = 0;
  for (const char of name.trim().toLowerCase() || "guest") hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash;
}

/** One letter, like Meet: the first letter of the first name (works for Persian, Arabic and emoji too). */
export function initials(name: string) {
  const first = (name.trim() || "Guest").split(/\s+/)[0];
  const letter = typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(first)[Symbol.iterator]().next().value?.segment
    : Array.from(first)[0];
  return (letter ?? "G").toLocaleUpperCase();
}

/** The person's main color, used for tile backgrounds. */
export function avatarColor(name: string) {
  return AVATAR_COLORS[nameHash(name) % AVATAR_COLORS.length];
}

/** Without `size`, the avatar is sized by CSS (width, height and font-size). */
export function Avatar({ name, size, className, style }: { name: string; size?: number; className?: string; style?: CSSProperties }) {
  const dimensions = size ? { width: size, height: size, fontSize: Math.round(size * 0.44) } : {};
  return <span className={cn("avatar", className)} role="img" aria-label={name} style={{ ...dimensions, background: avatarColor(name), ...style }}><span aria-hidden="true">{initials(name)}</span></span>;
}

export function Tip({ label, children, side = "top" }: { label: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return <Tooltip.Root delayDuration={350}><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal><Tooltip.Content className="tooltip" side={side} sideOffset={8}>{label}</Tooltip.Content></Tooltip.Portal></Tooltip.Root>;
}

/** The Meetlane mark: a camera with an M. `size` is the height in pixels. */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  return <svg width={Math.round(size * 101 / 62)} height={size} viewBox="-1.5 0 101 62" aria-hidden="true" className={cn("brand-mark", className)}>
    <rect width="78" height="62" rx="15" fill="var(--brand, #3E46F4)" />
    <path d="M76 18 98 8v46L76 44Z" fill="var(--brand, #3E46F4)" stroke="var(--brand, #3E46F4)" strokeWidth="6" strokeLinejoin="round" />
    <path d="M13.5 49.6V27L27.6 17 39 24.6 50.4 17l14.1 10v22.6H54.9V32l-4.5-3.1L39 36.4l-11.4-7.5-4.5 3.1v17.6Z" fill="#fff" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>;
}

/** Mark + name, as in the Meetlane logo. */
export function BrandLogo({ size = 22 }: { size?: number }) {
  return <span className="brand-logo" style={{ fontSize: Math.round(size * 0.98) }}><BrandMark size={size} /><span>Meetlane</span></span>;
}

export function clockLabel(now: Date | null, withDate = false) {
  if (!now) return "";
  const time = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return withDate ? `${time} • ${now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : time;
}
