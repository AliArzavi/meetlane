"use client";

import type { CSSProperties, ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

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

/** Spreads the bits of the name hash so nearby names still get very different avatars. */
function mix(hash: number, salt: number) {
  let value = (hash ^ Math.imul(salt, 0x9E3779B1)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85EBCA6B) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xC2B2AE35) >>> 0;
  return (value ^ (value >>> 16)) >>> 0;
}

/** The avatar's hues, all derived from the name. OKLCH keeps every hue equally rich. */
function hues(name: string) {
  const hash = nameHash(name);
  // Skip the olive band (70°–125°): it turns muddy behind white text.
  const raw = mix(hash, 1) % 305;
  const base = raw >= 70 ? raw + 55 : raw;
  // Every colour in the mesh avoids the olive band too.
  const clean = (hue: number) => (hue >= 70 && hue <= 125 ? (hue + 55) % 360 : hue);
  return {
    hash,
    base,
    near: clean((base + 45 + (mix(hash, 2) % 55)) % 360),
    far: clean((base + 360 - 40 - (mix(hash, 3) % 55)) % 360),
    accent: clean((base + 150 + (mix(hash, 4) % 70)) % 360),
  };
}

/** The person's main colour, used for tile backgrounds. */
export function avatarColor(name: string) {
  return `oklch(0.55 0.16 ${hues(name).base})`;
}

/**
 * A soft mesh of three or four colours, unique to each name: the hues, where each
 * colour sits and how far it spreads all come from the name.
 */
export function avatarArt(name: string) {
  const { hash, base, near, far, accent } = hues(name);
  const at = (salt: number) => `${mix(hash, salt) % 101}% ${mix(hash, salt + 50) % 101}%`;
  const spread = (salt: number, min: number, range: number) => min + (mix(hash, salt) % range);
  return [
    `radial-gradient(circle at ${at(8)}, oklch(0.88 0.12 ${accent} / .8) 0, transparent ${spread(10, 26, 16)}%)`,
    `radial-gradient(circle at ${at(5)}, oklch(0.78 0.17 ${near}) 0, transparent ${spread(11, 50, 18)}%)`,
    `radial-gradient(circle at ${at(6)}, oklch(0.52 0.22 ${far}) 0, transparent ${spread(12, 55, 20)}%)`,
    `oklch(0.63 0.2 ${base})`,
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
