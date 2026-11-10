# Worktimer — Design Spec (2026-07-01)

## Purpose
A lightweight desktop work timer. Start/pause a timer; each paused session's
elapsed time accumulates into that day's total (15m + 5m later = 20m today).
Shows today's total, a rolling last-7-days total, and a month heatmap of daily
productivity. Aesthetic light UI with a user-uploadable background image.

## Packaging
Electron desktop app (Node available, no Rust toolchain for Tauri).
Plain HTML/CSS/JS renderer — no framework. Run with `npm start`.

## Architecture
- `main.js` — Electron main process: window, JSON persistence in `userData`,
  background-image file dialog + copy, IPC handlers.
- `preload.js` — contextBridge exposing `loadData`, `saveDays`,
  `chooseBackground`, `clearBackground`.
- `src/timelogic.js` — pure date/time functions (CommonJS, unit tested):
  local date keys, midnight-splitting of elapsed sessions, 7-day totals,
  month grid construction, duration formatting.
- `renderer/` — `index.html`, `style.css`, `app.js` (UI + timer state).

## Data model (`worktimer-data.json` in userData)
```json
{ "days": { "2026-07-01": 1234 }, "background": "background.png" }
```
`days` maps local YYYY-MM-DD → accumulated seconds. `background` is a filename
inside userData or null.

## Timer behaviour
- Toggle Start/Pause. While running, display = saved today total +
  (now − runningSince), computed from wall-clock timestamps (accurate when
  backgrounded/suspended).
- On pause, elapsed is split across local midnights and added to the affected
  day buckets, then saved.
- Autosave: every 30s while running, commit elapsed so far and reset the
  running anchor — a crash loses at most 30s.

## Views
- Large timer readout, Start/Pause button, today's total.
- "This week": sum of last 7 local days including today.
- Month heatmap: Mon-first calendar grid; each day square tinted on a gradient
  from palest to deepest accent, scaled to the max day in the visible month;
  tooltip with exact duration; prev/next month navigation (not past the
  current month into the future).

## Background customisation
Upload button → file picker (png/jpg/jpeg/webp/gif) → copied to userData →
rendered full-bleed behind the UI under a soft light overlay for readability.
"Remove" reverts to the default pastel gradient.

## Style
Light and airy: warm off-white base, pastel gradient accents shared with the
heatmap scale, rounded translucent cards, clean modern type.

## Error handling
- Corrupt/missing data file → start fresh with empty days (keep a `.bak` of
  the corrupt file).
- Missing background file → fall back to default gradient.
- Save failures logged to console; UI keeps in-memory state.

## Testing
`node --test` unit tests for `src/timelogic.js` (date keys, midnight split,
7-day window, month grid edges, formatting). UI verified by running the app.
