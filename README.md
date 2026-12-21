# Pairdesk: 1-on-1 mentorship platform
Next.js + Express + Socket.io + WebRTC + Supabase.

## Setup
1. Create a Supabase project. Run `supabase/schema.sql` in the SQL Editor.
2. Authentication settings: turn off "Confirm email" for testing.
3. Fill `server/.env` and `web/.env.local` (URL and keys from Project Settings > API). The service role key goes in the server only.
4. `npm install` and `npm run dev` in both `server` and `web`. Open http://localhost:3000.

Test with a mentor in one window and a student in an incognito window.

## Deploy
- Render/Railway: root `server`, start `npm start`, set its env vars; CLIENT_URL = your Vercel URL.
- Vercel: root `web`, set the NEXT_PUBLIC_ vars; NEXT_PUBLIC_API_URL = backend URL.

## Architecture
```mermaid
flowchart LR
  Web -- REST + Socket.io --> Server --> Supabase
  Web -- Auth --> Supabase
  Web <-- WebRTC --> Peer
```
```mermaid
erDiagram
  profiles ||--o{ sessions : joins
  sessions ||--o{ messages : has
  profiles ||--o{ messages : sends
```

## Limits
Editor sync is last-write-wins (simultaneous typing can differ until the next keystroke). STUN only, so video can fail on strict networks. Sessions expire after 3 hours.

## Repositories
- Frontend (web): https://github.com/dharshinikalaiselvi1979-eng/Mentor_platform_frontend
- Backend (server): https://github.com/dharshinikalaiselvi1979-eng/Mentor_platform_backend
