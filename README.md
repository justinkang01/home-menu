# home-menu

A simple menu + order tracker for home cafes. Guests order on a shared iPad at the counter; the host watches orders come in on a laptop.

## How it works

- **Host** creates a menu and gets a private admin link to manage items and watch orders come in live (via Supabase Realtime), no need to refresh.
- **Ordering iPad** stays open on the menu's ordering link (`/m/<slug>`, shown on the admin dashboard). A guest taps items, taps **Place order**, types their name, and sends it. A confirmation shows for 6 seconds, then the iPad resets to the menu for the next guest. No accounts, no passwords, no payments — this just tracks who ordered what.
- Orders flow `pending` → `preparing` → `served` on the host's dashboard.
- Items marked 86'd on the dashboard disappear from the iPad the next time it returns to the menu.

### Setting up the iPad

1. Open the ordering link in Safari on the iPad.
2. Share → **Add to Home Screen**, then launch it from the home screen icon — it runs full-screen without Safari's address bar.
3. Optional: turn on **Guided Access** (Settings → Accessibility → Guided Access) and triple-click the top button to lock the iPad to the ordering screen.

Built for a small scale: one menu, one ordering iPad, a steady stream of orders.

## Tech stack

- [Next.js](https://nextjs.org) (App Router, TypeScript) — one app for both the host and guest UI, plus API routes
- [Supabase](https://supabase.com) — Postgres for storage, Realtime for live order updates
- [Tailwind CSS](https://tailwindcss.com) for styling
There's no traditional accounts/auth system: the host is identified by a secret admin-token URL, and each order simply carries the name typed in at checkout (a `guests` row is created per order). See `supabase/schema.sql` for the full data model and RLS setup — no schema changes are needed for the iPad flow.

## Local setup

1. Create a [Supabase](https://supabase.com) project.
2. Run `supabase/schema.sql` in the Supabase SQL Editor — creates the tables, sets up RLS, and enables Realtime.
3. Copy `.env.local.example` to `.env.local` and fill in your Supabase project URL, anon key, and service-role key.
4. `npm install`
5. `npm run dev` and open http://localhost:3000

## Deployment

Deployed on [Railway](https://railway.app). Set the same three env vars from `.env.local` on the Railway service, then either `railway up` or push to `main` if the GitHub repo is connected with autodeploy enabled.
