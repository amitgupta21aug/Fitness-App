# Health Tracker

Daily calorie and step tracking with food photo estimation and a heart-health
snapshot. Log meals by name, by photo, or by describing them in words, and
see calories and macros roll up for the day against your goals.

## What it does

- **Food log** — add meals by name, photo, or a written description. Every
  entry carries calories plus protein, carbs, sugar, fiber, saturated fat,
  unsaturated fat, and sodium.
- **Photo estimation** — snap a meal and get an item-by-item breakdown: each
  food on the plate is identified (including hidden oils, butter, dressings,
  and sauces), portions are estimated, and calories are cross-checked against
  the protein / carb / fat numbers. Each estimate shows what was counted and
  what it assumed, so misreads are easy to spot, and a note added before
  snapping (e.g. "large portion, cooked in butter") is trusted over the photo.
- **Cholesterol verdict** — every food gets a plain verdict on whether it
  helps or hurts cholesterol health, driven mainly by its saturated-fat
  profile.
- **Heart snapshot** — 7-day average saturated fat against the ~13 g/day AHA
  guide, days within guide, average fiber, and your step-goal streak. Today's
  saturated-fat tile flags amber when it passes the guide.
- **Blood work & meal plan** — upload a lab report as a photo, screenshot,
  or PDF, or paste key values as text. Multi-page PDFs are read end to end
  (PDF.js text layer, every page); a PDF that is only scanned page images is
  saved for viewing with an honest note pointing to a screenshot or paste.
  The app extracts each marker with its value, reference range, and a
  High/Low/In-range flag, plus a plain-language summary, key findings,
  concerns, and a "The good / Needs attention" split. Before any plan is
  generated it asks Veg or Non-veg, then builds a 7-day plan tailored to your
  actual results (cholesterol/ApoB, blood sugar, vitamin D, etc.) and your
  calorie goal, with daily nutrition targets, a shopping list, and tips. Each
  plan meal has a "Log this" button that adds it straight to the day you're
  viewing. A report uploaded before PDF reading existed can be re-read in
  place with "Read results from this PDF" — no re-upload needed.
- **Steps** — manual entry or quick-adds, plus a daily sync from Apple Health
  (in the original setup). Step and calorie progress show against editable
  goals (defaults: 2,000 kcal / 10,000 steps).
- **Day navigation, 7-day chart, recent-days history, and "Log again"** to
  re-log regular meals in one tap.

## Stack

- React 19 + TypeScript, Tailwind CSS 4, Recharts
- Server actions with Zod validation, Drizzle ORM + SQLite
- Bun as the runtime and package manager

## Running it

This app was built for [Muse](https://muse.ai)'s Spaces runtime, where it
runs as a hosted full-stack app. That matters if you want to run it yourself:

- The data layer uses `@hatch/space-sdk` (server actions, typed RPC client,
  SQLite storage) and the photo / text meal estimation runs on the platform's
  AI. Those pieces are not standalone — to run this outside Muse you would
  need to swap the space-sdk data layer for your own backend and wire the
  `estimateFoodFromPhoto` / `estimateFoodFromText` actions to your own
  estimation service.
- The code here is the complete app source, published so others can use it as
  a starting point, adapt it, or port it.

```bash
bun install
bun run typecheck   # client + server
bun run build       # server bundle + client bundle
```

## Project layout

```
client/src/    React UI (App, theme, typed API client)
server/src/    Actions (food/step entries, goals, estimates) + Drizzle schema
drizzle/       SQLite migrations
```

## Privacy

No personal data is included in this repository — no logged meals, no step
history, no photos. It is source code only; your own data stays in your own
deployment.

## License

MIT — see [LICENSE](LICENSE).
