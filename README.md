# Orbit

A focused voice-room app with an English interface, room chat, screen sharing, and a deliberate dark visual design. Built with Next.js App Router, React, TypeScript, Tailwind CSS, LiveKit, and Supabase.

## Run locally

Requirements: Node.js 20.9 or newer and npm.

```powershell
npm install
npm run dev
```

Open the local URL printed in your terminal. No service accounts or environment variables are required to explore the preview.

```powershell
npm run typecheck
npm test
npm run build
npm start
```

## Preview and live rooms

Preview mode is explicitly labeled. Sample participants and messages illustrate the interface; they are not real connected users. Preview messages and custom rooms stay in this browser. Browser microphone tests and screen-capture previews require your permission and a secure context (HTTPS or localhost). They do not transmit media to other people.

Real group calls and shared persistent chat become available after both services are configured. The application checks `/api/livekit` for service readiness; missing configuration leaves it in preview mode. A static hosted preview has no token server and remains a preview. Run the full Next.js app to enable live calls.

## Connect Supabase

1. Create a Supabase project.
2. Run [supabase/schema.sql](supabase/schema.sql) in its SQL editor. It creates rooms, memberships, messages, row-level access policies, invitation functions, and four empty public starter rooms. The script enables Realtime inserts for messages.
3. Enable **Authentication > Providers > Anonymous Sign-Ins**. Each guest receives a real authenticated user ID; a display name is not an access credential.
4. Copy `.env.example` to `.env.local` and set the project's URL and **publishable** key:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR-PUBLISHABLE-KEY
```

The browser uses the publishable key with Supabase row-level security. A service-role key is neither required nor supported. Guest sessions persist in this browser; clearing browser data loses access to private rooms unless the invitation is saved.

## Connect LiveKit

1. Create a LiveKit Cloud project, or run your own LiveKit server.
2. Add these **server-only** values to `.env.local`:

```dotenv
LIVEKIT_URL=wss://YOUR-PROJECT.livekit.cloud
LIVEKIT_API_KEY=YOUR-API-KEY
LIVEKIT_API_SECRET=YOUR-API-SECRET
```

3. Restart the Next.js dev server. Public environment variables are embedded at build time, so rebuild production deployments after changing them.
4. Open the app in two browsers, join the same room, grant microphone permission, and verify audio in both directions. Verify chat history after reloading, then test a private invitation with a new guest session.

`POST /api/livekit` validates the bearer session with Supabase and checks the user's room membership before generating a ten-minute token. Tokens are scoped to one room and only allow microphone, screen-share, and screen-share audio publication. No API secret reaches the browser. A room ID alone does not grant access to a private room; the invitation must be accepted first.

Screen sharing depends on browser support. Sharing audio may require selecting a browser tab and checking **Share tab audio**. HTTPS is required on deployed hosts. Audio output selection is available only where the browser supports it.

## Deployment

Deploy the complete app to a host that supports Next.js server routes (for example Vercel or a Node.js server). Configure the same environment variables in that host, run `npm run build`, and serve with `npm start`. Never put `.env.local` or LiveKit server secrets in a repository or public build artifact.

`npm run build:preview` creates a separate static export in `out/` for preview hosting. It stages only the application and public assets in `.preview-build/`, excludes API routes and environment files, and disables live-service credentials during that build. The full Next.js source and its token route remain unchanged. Static previews always use local preview mode.

The guest-room model is intended for a small initial release. Before opening a large public community, add durable account login and a shared rate limiter for anonymous sign-up, room creation, and message abuse. Recording, video-camera calls, moderation tools, file uploads, and cross-device account recovery are not included in this version.
