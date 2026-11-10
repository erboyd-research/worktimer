# Google Calendar setup

## Developer setup, once per application

Register a Google Cloud project, enable Calendar API and configure Google Auth Platform branding and audience. Create an OAuth client with application type **Desktop app**. In testing mode, add testing accounts under Audience → Test users.

Request only:

```
https://www.googleapis.com/auth/calendar.calendarlist.readonly
https://www.googleapis.com/auth/calendar.events.readonly
```

For development, use Calendar → Developer setup to import the downloaded client JSON, or place it at `resources/google-oauth.json`. In a packaged build, copy it as an extra resource to `process.resourcesPath/google-oauth.json`. Users should not create Cloud projects or import JSON.

Before public distribution, complete appropriate Google OAuth publication/verification and supply the application's branding, support details, home page and privacy policy. No real client registration is included in this source.

Desktop clients are public clients: distributed client identifiers/secrets cannot be treated as confidential. Each user's tokens are separate and must never be bundled. Worktimer uses PKCE, random state and a temporary loopback callback on an OS-assigned port, separate from Study's port 8765.

## User flow

Calendar → Connect Google Calendar → browser consent → choose calendars → Sync now. Optional refresh runs every 15 minutes while Worktimer is open. The sync window covers the past 60 days and next 120 days. Testing-mode authorizations may expire after seven days; organizations may restrict third-party apps. Manual ICS/JSON import remains available.

Primary event IDs are retained for previous direct imports. Secondary calendar IDs are namespaced. All selected calendars and pages are fetched before importing. Existing review decisions are preserved.

References: [desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app), [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth), [verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
