import type { OrbitRoom, ChatMessage } from "./backend";

export const PREVIEW_ROOMS: OrbitRoom[] = [
  { id: "preview-lounge", name: "Design sync", description: "Talk through ideas and share what you’re working on.", category: "voice", isPrivate: false },
  { id: "preview-studio", name: "Team catch-up", description: "A quick check-in with your team.", category: "voice", isPrivate: false },
  { id: "preview-focus", name: "Focus session", description: "A quiet meeting to work alongside each other.", category: "focus", isPrivate: false },
  { id: "preview-afterhours", name: "Coffee chat", description: "An open conversation, whenever you need one.", category: "hangout", isPrivate: false },
];

export const SAMPLE_PEOPLE = [
  { id: "sample-sarah", name: "Sarah Chen", avatar: "sarah", role: "Making things happen", speaking: true, muted: false, color: "sage" },
  { id: "sample-leo", name: "Leo Martinez", avatar: "leo", role: "Here for the good ideas", speaking: false, muted: false, color: "blue" },
  { id: "sample-maya", name: "Maya Johnson", avatar: "maya", role: "A little creative chaos", speaking: false, muted: true, color: "lilac" },
  { id: "sample-james", name: "James Park", avatar: "james", role: "Coffee in hand", speaking: false, muted: false, color: "sand" },
];

export function sampleMessages(roomId: string): ChatMessage[] {
  if (roomId !== "preview-lounge") return [];
  return [
    { id: "sample-message-1", roomId, userId: "sample-sarah", author: "Sarah Chen", body: "Hey everyone! A little space to catch up and share what we’re working on ☀️", createdAt: "2026-11-04T10:24:00Z" },
    { id: "sample-message-2", roomId, userId: "sample-leo", author: "Leo Martinez", body: "Exactly the midweek energy I needed.", createdAt: "2026-11-04T10:25:00Z" },
    { id: "sample-message-3", roomId, userId: "sample-maya", author: "Maya Johnson", body: "Working on a new concept today. Would love a fresh pair of eyes 👀", createdAt: "2026-11-04T10:26:00Z" },
    { id: "sample-message-4", roomId, userId: "sample-james", author: "James Park", body: "Always down for a little creative brainstorming!", createdAt: "2026-11-04T10:27:00Z" },
    { id: "sample-message-5", roomId, userId: "sample-sarah", author: "Sarah Chen", body: "That’s what this room is for. Make yourself at home 💚", createdAt: "2026-11-04T10:28:00Z" },
  ];
}
