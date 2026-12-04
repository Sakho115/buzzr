# BUZZR — Event Buzzer & English Challenge Platform

**BUZZR** is a fast, lightweight, sketch-ink styled buzzer and qualification platform built for live quiz events where main questions are shown on a projector.

Participants buzz in on their phones, solve a timed 20-second English mini-puzzle (from a preloaded 120-puzzle bank), earn English challenge points, and enter a deterministic server-ordered eligible-answer queue for the host.

---

## Routes

| Route | Access | Purpose |
| :--- | :--- | :--- |
| `/` | Public | Minimal landing page |
| `/join` | Public | Participant join flow (supports `?code=ROOM`) |
| `/room/:roomCode` | Participant (session-verified) | Live buzzer, 20s puzzle challenge, queue & points |
| `/admin/login` | Public | Administrator sign-in (no public signup) |
| `/admin` | Admin only | Overview stats, room lifecycle, Test Mode & Health Check |
| `/admin/rooms/create` | Admin only | Create room (code, timer, points, max players) |
| `/admin/rooms/:roomId` | Admin only | Room participants, leaderboard, quiz results |
| `/host/:roomCode` | Admin only | Live host stage: priority queue, round & outcome controls |

---

## 1. Local Setup

### Prerequisites
- Node.js 20+ (`v20.20.2` verified)
- npm 10+

### Install & Run
```bash
npm install
cp .env.example .env
```

Fill in `.env` with your Supabase project credentials:
```dotenv
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

Start the development server:
```bash
npm run dev
```

> **Note:** If Supabase credentials are not configured, BUZZR displays an explicit setup banner and falls back to a browser-only Local Development Fallback (single-device `localStorage` + `BroadcastChannel`), or connects to the Local LAN Coordinator if `VITE_LOCAL_COORDINATOR_URL` is set. It never silently pretends a remote database is connected.

---

## 2. Supabase Database & Security Setup

Apply the SQL migrations in `supabase/migrations/` in exact numeric order via the Supabase SQL Editor or Supabase CLI:

1. `supabase/migrations/001_schema.sql` — Normalized schema (`profiles`, `rooms`, `participants`, `puzzles`, `rounds`, `buzz_attempts`, `eligible_queue`, `round_results`, `score_events`, `room_events`, `room_live_state`) with unique constraints and single-open-round partial index.
2. `supabase/migrations/002_rls_and_rpcs.sql` — Strict Row Level Security (`is_admin()`), `normalize_answer()`, SHA-256 participant session hashing, atomic `FOR UPDATE` queue insertion RPCs (`join_room`, `request_buzz`, `submit_puzzle_answer`, `host_*`), and Realtime publication.
3. `supabase/migrations/003_seed_puzzles.sql` — Seeds 120 English mini-puzzles across 10 categories (70% Rebus, Wordplay, Idioms, Riddles, Hidden Words, Expressions; 30% Vocabulary, Spelling, Word Associations, Tongue Twisters).
4. `supabase/migrations/004_simplified_admin_auth.sql` — Enables simplified password-only admin dashboard and host RPCs without external Supabase Auth user setup.

### Admin Access
Navigate to `/admin/login` and enter the admin password (`Paelc@sakho2026`). No email, username, OTP, or external auth setup is required. Use the **Logout** button in the dashboard header to sign out.

---

## 3. Deploying to Vercel with Supabase Marketplace Integration

1. Push this repository to GitHub/GitLab/Bitbucket and import it into **Vercel**.
2. In your Vercel project, go to **Integrations -> Browse Marketplace -> Supabase** and connect your Supabase project (official Vercel Marketplace integration).
3. Vercel automatically provisions environment variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and/or `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
4. `vite.config.ts` safely maps the public URL and public anon/publishable key at build time via `define` (`__BUZZR_SUPABASE_URL__` and `__BUZZR_SUPABASE_ANON_KEY__`) while **never exposing** `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or JWT secrets.
5. `vercel.json` configures SPA rewrites (`/(.*) -> /index.html`), `no-cache` for `/sw.js`, and immutable caching for `/assets/*`.
6. Deploy and immediately visit `/admin`, sign in, and run **Run System Health Check** to confirm Database, Auth, Realtime, Room, Registration, Buzzer, and Host Queue Sync all pass in production.

---

## 4. Offline Venue Backup: Local LAN Coordinator

If the venue loses internet completely and you have a local Wi-Fi router, run BUZZR on the organizer laptop:

```bash
npm run local-coordinator
# Optional custom admin credentials or disk persistence:
# BUZZR_ADMIN_EMAIL=host@club.local BUZZR_ADMIN_PASSWORD=secret node server/local-coordinator.mjs --port 8787 --persist ./event-backup.json
```

Then serve the frontend pointing to your laptop's LAN IP (for example `http://192.168.1.100:8787`):
```bash
VITE_LOCAL_COORDINATOR_URL=http://192.168.1.100:8787 npm run build
npx vite preview --host 0.0.0.0 --port 4173
```

---

## 5. Event-Day Operating Instructions

1. **Pre-Event Check (15 min before doors open):**
   - Sign in at `/admin/login`.
   - Click **Setup / Reset Test Data** to create isolated rehearsal room `TESTBUZZ`.
   - Click **Run System Health Check** and verify all 7 checks report **pass**.
2. **Create Event Room:**
   - Click **Create Room**, confirm points (default `+5`) and timer (default `20s`), set status to **Open**, and click **Copy Join Link** or project the **Room Code**.
3. **Live Event Hosting (`/host/:roomCode`):**
   - Wait for teams to join `/join` and verify they appear on the host screen.
   - Show Question #1 on the projector, then click **OPEN BUZZER**.
   - As players solve their 20s mini-puzzles, they appear in **CURRENT PRIORITY (#1)** and **NEXT IN QUEUE (#2, #3...)** in exact server-validated order.
   - Call on **#1 CURRENT PRIORITY** to answer the projector question:
     - If right: click **MARK CORRECT** (closes buzzer, marks round complete, preserves result).
     - If wrong: click **MARK INCORRECT** (automatically advances **#2** into **CURRENT PRIORITY**).
   - Click **NEXT ROUND** for the next projector question.
   - Use **RESET ROUND** (with confirmation) to clear an active round's queue while preserving score and attempt history.

---

## 6. Verification & Testing

```bash
npm run typecheck   # TypeScript strict check
npm run lint        # ESLint
npm test            # Vitest unit, security, RLS static check, and 10-player concurrency stress test
npm run test:e2e    # Playwright Chromium multi-context E2E tests
npm run build       # Production Vite bundle
```

### Known Limitations
- **Supabase production deployment cannot run offline without internet**; in a total venue internet outage, switch to the documented `npm run local-coordinator` LAN server on a local router.
- **Public registration & password reset UI** are intentionally omitted for admins per security requirements; organizer accounts must be provisioned directly in Supabase Auth + `public.profiles`.
- **Service Worker (`/sw.js`)** caches static app shell & assets only when served over HTTPS (or localhost) in production builds (`import.meta.env.PROD`), and intentionally bypasses `/admin`, `/host`, `/api/`, and cross-origin Supabase requests.
# buzzr
# buzzr
