# Meetlane — development notes

A focused voice-room app with an English interface, room chat, screen sharing, and a deliberate dark visual design. Built with Next.js App Router, React, TypeScript, Tailwind CSS, LiveKit, and Supabase.

## Run locally

Requirements: Node.js 24.x and npm. The installed Supabase client requires Node.js 22 or newer.

```powershell
npm install
npm run dev
```

Open the local URL printed in your terminal. No service accounts or environment variables are required to explore the empty local workspace and create your own rooms.

```powershell
npm run typecheck
npm test
npm run build
npm start
```

## Preview and live rooms

Preview mode is explicitly labeled and starts empty. Orbit does not supply fictional participants, rooms, or messages. Rooms and messages you create in preview stay in this browser. Browser microphone tests and screen-capture previews require your permission and a secure context (HTTPS or localhost). They do not transmit media to other people.

Supabase enables guest sessions, shared rooms, invitations, persistent chat, and Realtime messages independently of voice. The application checks `/api/livekit` separately for voice readiness; until LiveKit is configured, chat stays live and voice controls show that calls are unavailable. Missing Supabase configuration leaves the app in local preview mode. The supplied static preview build deliberately omits all service configuration and remains a preview. Run the full Next.js app to enable live calls.

## Connect Supabase

1. Create a Supabase project.
2. Run [supabase/schema.sql](supabase/schema.sql) in its SQL editor. It creates the rooms, memberships, and messages tables, row-level access policies, invitation functions, and Realtime inserts for messages. It does not seed any rooms, accounts, or messages; create your first room in the app.
3. Enable **Authentication > Providers > Anonymous Sign-Ins**. Each guest receives a real authenticated user ID; a display name is not an access credential.
4. Copy `.env.example` to `.env.local` and set the project's URL and **publishable** key:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR-PUBLISHABLE-KEY
```

The browser uses the publishable key with Supabase row-level security. A service-role key is neither required nor supported. Guest sessions persist in this browser; clearing browser data loses access to private rooms unless the invitation is saved.

Restart the dev server after setting these values, or rebuild a production deployment. You can test room creation, chat history, Realtime messages, and private invitations before configuring LiveKit. Voice controls remain unavailable until LiveKit is ready.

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

### Vercel

1. Import the repository into Vercel and use the repository root as the **Root Directory**. The included `vercel.json` selects **Next.js**, installs the lockfile with `npm ci`, and runs `npm run build`. Leave the **Output Directory** override disabled so Vercel keeps the server route. These settings follow [Vercel's Next.js build configuration](https://vercel.com/docs/builds/configure-a-build).
2. Use **Node.js 24.x**, matching the local runtime. Vercel supports this version and respects the project's `engines.node` setting; see [supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).
3. Before the first build, add the following five names under **Settings > Environment Variables** for **Production**, and for **Preview** if those deployments should connect to the services:

   | Name | Value source |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase project API URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
   | `LIVEKIT_URL` | LiveKit secure WebSocket URL (`wss://…`) |
   | `LIVEKIT_API_KEY` | LiveKit server API key |
   | `LIVEKIT_API_SECRET` | LiveKit server API secret |

   Copy the configured values privately from your local `.env.local` or service dashboards. Keep the three LiveKit values server-only. The two `NEXT_PUBLIC_` values are embedded during the build, so redeploy after changing them; see [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables).
4. Deploy the full Next.js app. After deployment, open `/api/livekit` and confirm that `supabaseConfigured` and `livekitConfigured` are both `true`. This endpoint reports readiness flags without returning credentials. Then create a room and test chat, a private invitation in a separate browser, and a voice call. Invitation links automatically use the current deployed domain.

Vercel runs `/api/livekit` as a Node.js function; media and Realtime connections go directly to LiveKit and Supabase. No extra WebSocket server or URL rewrite is needed. `.vercelignore` excludes local environment files, generated builds, and test artifacts from uploads; [Vercel documents these exclusions here](https://vercel.com/docs/deployments/vercel-ignore). Keep `.env.local` and LiveKit secrets out of Git and public artifacts.

### Other Node.js hosts

Configure the same environment variables, run `npm ci` and `npm run build`, then serve with `npm start` on a host that supports Next.js server routes.

### Static preview

`npm run build:preview` creates a separate static export in `out/` for preview hosting. It stages only the application and public assets in `.preview-build/`, excludes API routes and environment files, and disables live-service credentials during that build. The full Next.js source and its token route remain unchanged. Static previews always use local preview mode.

The guest-room model is intended for a small initial release. Before opening a large public community, add durable account login and a shared rate limiter for anonymous sign-up, room creation, and message abuse. Recording, video-camera calls, moderation tools, file uploads, and cross-device account recovery are not included in this version.
