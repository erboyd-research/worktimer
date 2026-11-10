# Local application configuration

For a registered Google Desktop OAuth client, place its downloaded JSON at `resources/google-oauth.json` for development. A packaged build should copy it to `process.resourcesPath/google-oauth.json`. Do not include account tokens or private calendar data. This source includes no real client registration.

An existing installation can preserve its established Study database location with an ignored `ledger-location.json` containing a `directory` property. New source installations default to the bundled `study` directory. `WORKTIMER_LEDGER_DIR` overrides either location, and `WORKTIMER_PYTHON` can select a Python interpreter.

These per-installation JSON files are excluded from Git and the public source bundle.
