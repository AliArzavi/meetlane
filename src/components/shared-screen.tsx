"use client";

import { useEffect, useRef } from "react";
import type { Track } from "livekit-client";

interface SharedScreenProps {
  track: MediaStreamTrack;
  /** LiveKit track; when given it is attached through LiveKit so adaptive stream sees the element and keeps it playing. */
  source?: Track;
  local: boolean;
  className?: string;
}

export function SharedScreen({ track, source, local, className }: SharedScreenProps) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (source) {
      source.attach(video);
      video.muted = true;
      return () => { source.detach(video); };
    }
    video.srcObject = new MediaStream([track]);
    void video.play().catch(() => {});
    return () => { video.srcObject = null; };
  }, [track, source]);
  // Screen audio is handled by the room's audio renderer, never this video.
  return <video ref={ref} autoPlay muted playsInline className={className} aria-label={local ? "Your shared screen" : "Shared screen"} />;
}
