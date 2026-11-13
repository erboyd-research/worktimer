# Worktimer

A calm desktop workspace for focused work and reviewing what actually happened.

![Worktimer with optional streaks and Next up](docs/images/worktimer-demo.png)

Worktimer combines a persistent timer, personal daily goals, a small next-step checklist and calendar review. It grew from a real university study workflow through AI-assisted development, daily use and iterative testing.

## Features

- Stopwatch and focus blocks with pause/resume and explicit confirmation before block time counts.
- Two renameable focuses, optional daily minute goals and separate daily session targets. Tracking also works with no goals.
- Editable history, category totals, calendar heatmap and CSV export.
- Next up checklist: add, edit, complete, reopen, delete and undo. Notes never add study time.
- Optional streaks, off by default: choose qualifying minutes, consecutive-day target and which focuses count.
- Study: automatic Timer time plus calendar attendance, with a separate catch-up checklist and matching light/dark view.
- Read-only Google Calendar connection, calendar selection, manual sync and optional refresh while the app is open; ICS/JSON imports also work.
- In-app review reminders, limited to one per day, with one follow-up for an unreviewed date. These do not send desktop notifications.
- Optional Windows desktop Obsidian launcher.

## Run locally

The source checkout runs on Windows. A self-contained Windows ZIP can also be built with the command below.

Prerequisites: Node.js 20+, npm and Python 3.10+. On Windows, `py -3` should work; elsewhere, `python3` should work. Set `WORKTIMER_PYTHON` to an interpreter path if needed.

```sh
npm ci
npm start
```

Worktimer starts its Python Study service when syncing completed Timer work or opening Study at `http://127.0.0.1:8765`, reusing a running compatible service. Other localhost ports are independent. No hosted backend or OS startup service is required.

Fresh installs begin empty. To try fictional calendar events:

```sh
python study/app.py import examples/calendar-demo.json
```

Use `py -3` or `python3` instead of `python` if appropriate for your system.

## Build the Windows install ZIP

After installing the development dependencies, run this on Windows with Python 3.10 or later:

```sh
python tools/package-windows.py
```

If Python uses a virtual environment, point the builder at a full Windows Python installation:

```sh
python tools/package-windows.py --python-runtime "C:/Path/To/Python"
```

The builder creates `dist/Worktimer-Windows.zip`. Use a new output directory for a later build, or archive the old build first. To install, extract the ZIP and double-click `Install.cmd`. The installer creates desktop and Start menu shortcuts under the current user without administrator access.

The ZIP includes Electron and Python. Recipients do not need developer tools or Google Calendar. Application records start empty. Packaged Study files and its database live under Electron's user-data directory. Google credentials and personal databases are excluded from the build.

This build is unsigned. Windows can show an unknown-publisher warning. The installer and app were tested on the development Windows computer with isolated records, including restart persistence and Study sync. A separate clean-machine test remains due.

## Make it yours

Open the top-bar gear. Rename the two focuses, change or remove daily minute goals, set optional session targets, choose which focuses count in Study, show/hide Next up and optionally enable a streak.

A saved stopwatch, confirmed block or manually added timer session counts once on its finish date. Running sessions, zero-length records, to-do checkmarks and calendar imports do not count. A block's internal checkpoints do not create extra completions.

Streaks use credited, completed timer work. An unfinished today does not break yesterday's streak until the day ends. Timer dates use the computer's timezone; Study and its reminders currently use Europe/London. Wider timezone selection remains on the release roadmap.

Appearance changes leave the selected background image, blur and brightness unchanged. Personal preferences and notes are stored separately from timer records.

## Study totals

The last-30-days total adds completed Timer work from study-enabled focuses to attended calendar events categorised as Study. University counts by default; Commercial does not. Choose **Count timer time in Study** for each focus in workspace settings. Running stopwatches and unconfirmed blocks are excluded until saved or confirmed.

Past Timer work is backfilled automatically. Corrections, deletions and changes to study-enabled focuses reconcile the same daily credits instead of appending duplicates. Timer work is split over Europe/London dates with paused intervals excluded. Totals retain milliseconds internally and display whole minutes.

Catch-up completion and its minutes remain records, separate from the total. Older manually logged Study entries remain in the database/export but are excluded. Add or correct off-calendar time in Timer history. Attendance and Timer are deliberately additive: recording the same lecture in both will count both, so use Timer for additional study if you want a distinct-time total.

## Google Calendar

The developer registers one Google Desktop OAuth client and supplies it in the build. Users choose Connect Google Calendar, select their account and approve read-only access. There is no per-user Cloud project or JSON-import step in a configured release.

See [client setup](docs/google-calendar.md). No real client registration, tokens, calendar exports or databases are included here. A build without a registered client reports that developer setup is pending.

Refreshes preserve existing attendance, category and catch-up decisions. Removed Google events do not erase local review records. Worktimer does not edit the source calendar.

## Obsidian

Copy `obsidian-plugin` to your vault's `.obsidian/plugins/worktimer-launcher`, enable Worktimer Launcher, and configure the Worktimer folder in its settings. Install npm dependencies first. Floating Timer / Study buttons focus the existing app window. The plugin is Windows desktop only and targets this development installation; it is not listed in the Obsidian community directory.

## Data and privacy

Timer records, personal settings and reminder history live in Electron's user-data directory. In this source distribution Study uses `study/tracker.sqlite3`. Back up these files before moving an installation. An ignored `resources/ledger-location.json` can point an existing installation at its established Study directory.

Google credentials/tokens are encrypted with OS-backed Electron safeStorage. Renderers and the Study iframe do not receive bearer tokens. Windows DPAPI does not isolate stored values from every process running under the same Windows user. Disconnect revokes access and removes tokens while retaining imported events.

No Worktimer analytics service or account backend is used. See [privacy notes](docs/privacy.md).

## Validation

```sh
npm test
python -m unittest discover -s study -p "test_*.py"
npm run smoke:goals
npm run smoke:personal
npm run smoke:study-sync
```

Desktop smoke checks use temporary Electron data directories. Run them in a desktop session. For `npm run smoke:reminders`, set `WORKTIMER_STUDY_ASSETS` to the absolute Study directory and `WORKTIMER_STUDY_REVIEW_JS` to its `app.js`; it uses a synthetic, read-only calendar fixture.

## Architecture

```mermaid
flowchart LR
  Timer[Timer and Next up] --> IPC[Restricted Electron IPC]
  IPC --> Files[Local records and settings]
  Files --> Snapshot[Completed Timer daily snapshot]
  Snapshot --> SQLite
  IPC --> OAuth[Google OAuth and read-only sync]
  OAuth --> Ledger[Loopback Python service]
  Study[Isolated Study iframe] --> Ledger
  Ledger --> SQLite[(SQLite)]
  Obsidian[Obsidian launcher] --> IPC
```

The single-instance lock prevents competing timer windows. Switching views preserves timers and forms. Focus blocks retain work intervals so breaks are excluded. Study has no timer preload bridge. See [design decisions](docs/architecture.md).

## Before distribution

Complete Google app branding and appropriate OAuth verification; review the runtime/dependencies and maintain the Windows ZIP builder; validate a clean Windows setup; and inspect any release for personal data. Other desktop platforms and broader timezone support need dedicated testing. The Windows build script is included. Public OAuth registration is separate.

Created by [Rafael Boyd](https://github.com/erboyd-research). Development was AI-assisted; this project documents its decisions and validation rather than claiming independent authorship of every line. Contributions and focused feedback are welcome.
