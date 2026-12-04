"use client";

import type { CSSProperties, ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

/** Hand-picked hues that look good as gradients with white text. */
const AVATAR_HUES = [214, 262, 291, 330, 352, 14, 28, 152, 168, 188, 200, 236];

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
  return `hsl(${AVATAR_HUES[nameHash(name) % AVATAR_HUES.length]} 70% 52%)`;
}

export function avatarGradient(name: string) {
  const hue = AVATAR_HUES[nameHash(name) % AVATAR_HUES.length];
  return `linear-gradient(145deg, hsl(${hue} 92% 70%) 0%, hsl(${hue} 74% 54%) 48%, hsl(${hue + 16} 72% 40%) 100%)`;
}

/** Without `size`, the avatar is sized by CSS (width, height and font-size). */
export function Avatar({ name, size, className, style }: { name: string; size?: number; className?: string; style?: CSSProperties }) {
  const dimensions = size ? { width: size, height: size, fontSize: Math.round(size * 0.44) } : {};
  return <span className={cn("avatar", className)} role="img" aria-label={name} style={{ ...dimensions, background: avatarGradient(name), ...style }}><span aria-hidden="true">{initials(name)}</span></span>;
}

export function Tip({ label, children, side = "top" }: { label: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return <Tooltip.Root delayDuration={350}><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal><Tooltip.Content className="tooltip" side={side} sideOffset={8}>{label}</Tooltip.Content></Tooltip.Portal></Tooltip.Root>;
}

/** Orbit's mark: a ring with a voice wave. */
export function OrbitLogo({ size = 30 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="orbit-logo">
    <defs><linearGradient id="orbit-logo-gradient" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse"><stop stopColor="#4285f4" /><stop offset=".55" stopColor="#1a73e8" /><stop offset="1" stopColor="#0b57d0" /></linearGradient></defs>
    <rect width="40" height="40" rx="12" fill="url(#orbit-logo-gradient)" />
    <rect x="9" y="17" width="3.2" height="6" rx="1.6" fill="#fff" opacity=".75" />
    <rect x="14.6" y="12.5" width="3.2" height="15" rx="1.6" fill="#fff" />
    <rect x="20.2" y="9" width="3.2" height="22" rx="1.6" fill="#fff" />
    <rect x="25.8" y="14" width="3.2" height="12" rx="1.6" fill="#fff" />
    <circle cx="32.4" cy="20" r="1.8" fill="#fbbc04" />
  </svg>;
}

export function clockLabel(now: Date | null, withDate = false) {
  if (!now) return "";
  const time = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return withDate ? `${time} • ${now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : time;
}
