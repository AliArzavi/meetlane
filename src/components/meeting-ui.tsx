"use client";

import type { CSSProperties, ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

/**
 * Colour families for avatars: [base, mid, light]. Each person gets one family,
 * and their name decides where the shapes sit, so every avatar is unique.
 */
const AVATAR_FAMILIES: [string, string, string][] = [
  ["#3E46F4", "#6D74FF", "#B4B8FF"],
  ["#0F766E", "#14B8A6", "#99F6E4"],
  ["#B45309", "#F59E0B", "#FDE68A"],
  ["#BE185D", "#EC4899", "#FBCFE8"],
  ["#6D28D9", "#8B5CF6", "#DDD6FE"],
  ["#0369A1", "#0EA5E9", "#BAE6FD"],
  ["#4D7C0F", "#84CC16", "#D9F99D"],
  ["#C2410C", "#FB923C", "#FED7AA"],
  ["#1D4ED8", "#60A5FA", "#BFDBFE"],
  ["#047857", "#34D399", "#A7F3D0"],
  ["#9F1239", "#FB7185", "#FECDD3"],
  ["#7E22CE", "#C084FC", "#F3E8FF"],
];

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

function family(name: string) {
  return AVATAR_FAMILIES[nameHash(name) % AVATAR_FAMILIES.length];
}

/** The person's main colour, used for tile backgrounds. */
export function avatarColor(name: string) {
  return family(name)[0];
}

/**
 * The avatar's artwork: two crisp circles in lighter shades over the base colour.
 * Positions and sizes come from the name, so the same person always looks the same.
 */
export function avatarArt(name: string) {
  const [base, mid, light] = family(name);
  const hash = nameHash(name);
  const pick = (shift: number, range: number, min: number) => min + ((hash >>> shift) % range);
  // A larger shape in one top corner, a smaller one in the opposite bottom corner;
  // the middle stays the base colour so the letter always reads clearly.
  const flip = (hash >>> 2) % 2 === 0;
  const x1 = flip ? pick(3, 30, 70) : pick(3, 30, 0), y1 = pick(7, 25, -8), r1 = pick(11, 10, 30);
  const x2 = flip ? pick(15, 25, 0) : pick(15, 25, 75), y2 = pick(19, 20, 85), r2 = pick(23, 10, 20);
  return [
    `radial-gradient(circle at ${x2}% ${y2}%, ${light}80 0 ${r2}%, transparent ${r2 + 0.6}%)`,
    `radial-gradient(circle at ${x1}% ${y1}%, ${mid} 0 ${r1}%, transparent ${r1 + 0.6}%)`,
    base,
  ].join(", ");
}

/** Without `size`, the avatar is sized by CSS (width, height and font-size). */
export function Avatar({ name, size, className, style }: { name: string; size?: number; className?: string; style?: CSSProperties }) {
  const dimensions = size ? { width: size, height: size, fontSize: Math.round(size * 0.42) } : {};
  return <span className={cn("avatar", className)} role="img" aria-label={name} style={{ ...dimensions, background: avatarArt(name), ...style }}><span aria-hidden="true">{initials(name)}</span></span>;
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
