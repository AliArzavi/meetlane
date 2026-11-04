"use client";

import { useEffect, useRef } from "react";

interface SharedScreenProps {
  track: MediaStreamTrack;
  local: boolean;
  className?: string;
}

export function SharedScreen({ track, local, className }: SharedScreenProps) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = new MediaStream([track]);
    void video.play().catch(() => {});
    return () => { video.srcObject = null; };
  }, [track]);
  // Screen audio is handled by the room's audio renderer, never this video.
  return <video ref={ref} autoPlay muted playsInline className={className} aria-label={local ? "Your shared screen" : "Shared screen"} />;
}
