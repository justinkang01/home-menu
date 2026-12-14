# home-menu

A simple menu + order tracker for home cafes. Guests order on a shared iPad at the counter; the host watches orders come in on a laptop. Everything runs on the laptop: no cloud services, no accounts.

## How it works

- **Laptop** runs the app and keeps all data in one SQLite file (`data/home-menu.db`). The host creates a menu and gets a private admin link to manage items and watch orders come in (the dashboard checks for new orders every 2 seconds).
- **Ordering iPad** on the same Wi-Fi stays open on the menu's ordering link (`http://<laptop>.local:3000/m/<slug>`, shown on the admin dashboard). A guest taps items, taps **Place order**, types their name, and sends it. A confirmation shows for 6 seconds, then the iPad resets to the menu for the next guest. No accounts, no passwords, no payments — this just tracks who ordered what.
- The dashboard is a board: **New** and **Preparing** columns (oldest order on top, with how long it's been waiting), one big button per order (**Start preparing** → **Mark served**), and a **Served** list with Undo. The browser tab shows how many new orders are waiting, e.g. "(2) cafe 205".
- The menu panel has an **Available / 86'd** switch per item; 86'd items disappear from the iPad within a few seconds (if one was in a guest's order, it's removed and they're told it sold out). **Edit menu** opens the tools for loading a menu file, adding, editing and deleting items.

## Running it at the cafe

First time only:

```bash
npm install
```

Each service:

```bash
npm run cafe
```

This builds the app and serves it on your Wi-Fi at port 3000, and keeps the Mac from going to sleep while it runs (closing the lid still sleeps it — keep it open). Stop it with Ctrl+C.

1. On the laptop, open http://localhost:3000 and create your menu the first time. **Bookmark the admin page you land on** — its link is the only way back to the dashboard.
2. On the iPad (same Wi-Fi), open the **iPad ordering link** shown on the dashboard. It uses your Mac's `.local` name, so it keeps working if the router gives the Mac a new IP; the dashboard also shows an IP-address link as a fallback.

### Setting up the iPad

1. Open the ordering link in Safari on the iPad.
2. Share → **Add to Home Screen**, then launch it from the home screen icon — it runs full-screen without Safari's address bar.
3. Optional: turn on **Guided Access** (Settings → Accessibility → Guided Access) and triple-click the top button to lock the iPad to the ordering screen.

### Your data

Everything lives in `data/home-menu.db` (ignored by git). To back up, copy the `data` folder while the app is stopped. To start fresh, stop the app and delete the folder. Set `DATABASE_PATH` in `.env.local` to keep the file somewhere else.

To get your orders out, use **Export orders** on the dashboard: **Today's orders** or **All orders** as a CSV file that opens in Numbers, Excel or Google Sheets. There's one row per item ordered (date, time, order #, name, item, option, quantity, status). Times are in New York time; set `CAFE_TIME_ZONE` (e.g. `America/Los_Angeles`) to change it. This works the same on Railway.

### Loading a menu from JSON

The **Menu items** section of the admin dashboard can replace the whole menu in one step:

- **Presets:** every `menu-presets/*.json` file in this repo shows up in the dropdown. Add or edit a file, restart the app, and pick it.
- **Upload JSON file:** load a file straight from your computer.
- **Download current menu as JSON:** saves the current items as a file — an easy starting point for a new preset.

Loading replaces all current items (past orders keep their item names). The iPad picks up the new menu within a few seconds.

```json
{
  "name": "cafe 205 — winter",
  "items": [
    { "name": "First Snow", "category": "Drinks", "description": "milk punch · marshmallow · jasmine", "options": ["iced"] },
    { "name": "Americano", "category": "Drinks", "options": ["iced", "hot"] },
    { "name": "Gumbo", "category": "Food", "available": false }
  ]
}
```

Only `name` is required per item. Items appear in the order listed; `"available": false` loads an item as 86'd.

`options` controls drink choices on the iPad:
- **Two or more** (`["iced", "hot"]`): tapping the item on the iPad opens a popup with a − / + counter per option and an **Add to order** button (greyed out until something is picked). Each pick shows on the card as a tag ("Iced 1 −", tap to remove one), and the dashboard shows it on the order, e.g. "Latte (iced)".
- **Exactly one** (`["hot"]`): shown as a small label next to the name; nothing to pick.
- **None**: no options.

You can also change an item's options from the dashboard: **Edit**, then type them comma-separated in the Options box.

## Tech stack

- [Next.js](https://nextjs.org) (App Router, TypeScript) — one app for both the host and iPad UI, plus API routes
- [SQLite](https://sqlite.org) via [`better-sqlite3`](https://github.com/WiseLibs/better-sqlite3) — the schema is created automatically on first run (see `lib/db.ts`)
- [Tailwind CSS](https://tailwindcss.com) for styling

There's no accounts/auth system: the host is identified by a secret admin-token URL, and each order carries the name typed in at checkout. Anyone on the same Wi-Fi can reach the ordering page, so keep the admin link private.

## Hosting on Railway instead

The same app can run on [Railway](https://railway.app) so the laptop doesn't need to be on (the iPad then needs internet). SQLite keeps working as long as the database file lives on a Railway volume:

1. Add a **Volume** to the service with mount path `/data`.
2. Add the variable `DATABASE_PATH` with the value `/data/home-menu.db`.
3. Deploy. Railway runs `npm run build` and `npm start`; the database is created on the volume on first run and survives redeploys.

On Railway, the dashboard's iPad link uses the Railway web address. Services with a volume can't run replicas and have a brief downtime on each redeploy, so avoid deploying during service. Turn off app sleeping if it's enabled.

## Development

```bash
npm install
npm run dev -- -H 0.0.0.0
```

Open http://localhost:3000. The iPad can use the dev server too, at `http://<your-mac>.local:3000` (allowed in `next.config.ts`).
