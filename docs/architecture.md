# Design decisions

- **Stable IDs, editable focus names:** renaming changes presentation, preserving past category identifiers and exports.
- **Independent persistence:** preferences/notes use `workspace-settings.json`. Failed settings reads disable settings writes rather than overwrite notes with defaults.
- **Two measurements:** credited minutes and completed sessions are separate. Pauses and unconfirmed work do not count; checklist items never credit time.
- **Optional incentives:** streaks start disabled, can use either focus or both, and do not break before today's deadline has passed.
- **Recoverable notes:** removed notes stay local and the latest recent removal can be undone, including after reopening.
- **A small local service:** Python/SQLite reuses the existing ledger and browser workflow. It starts hidden on demand, reserves one loopback port and requires Python.
- **Google consent:** one registered application client, separate local tokens per user. The renderer never receives bearer tokens.
- **Unreviewed does not mean missed:** import does not infer attendance. Reminders link to the right day without changing records and are globally limited to one per day.
- **Shape follows role:** joined selectors, underlined mode tabs, quiet text actions and a circular main play button. Type, spacing and colour provide continuity.
- **Bounded scope:** two focuses and a Windows source installation first; more focuses, hosted accounts and cloud backups are outside this release.
