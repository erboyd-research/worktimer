# Privacy and data handling

Timer history, notes, focus settings and reminder history stay in local files. Study stores imported event titles, times, links, locations, category, attendance and catch-up decisions in a local SQLite database. Local study data is not uploaded to a Worktimer service.

When Google Calendar is connected, the main process sends OAuth requests to Google and uses granted read-only permissions to fetch calendars/events. Consent happens in the user's browser. Tokens are encrypted with Electron safeStorage and not exposed to the UI or Study iframe.

The Study service binds to 127.0.0.1. This does not protect against other processes on a compromised computer. Windows DPAPI similarly does not isolate tokens from every process under the same Windows account.

Disconnect revokes Google access and removes saved tokens; imported local events remain. Exported files are controlled by the user. Back up local data before moving/reinstalling the application.

These technical notes describe this source distribution. The distributor must supply an appropriate hosted privacy policy, publisher contact information and Google app verification for a public OAuth release.
