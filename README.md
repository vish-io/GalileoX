# GalileoX · v0.1.1 development build

A local-first desktop companion with a command palette, voice transcription, screen questions and reviewed actions. Starts in **Local mode**, with no API key required. This is source for a development build, not a signed or certified release.

## What's new in v0.1.1

- **Automatic app discovery**: scan Start Menu (Windows), Applications (macOS) or desktop entries (Linux) for installed apps. Approve them individually — no manual path browsing.
- **Multiple aliases**: assign several names to the same app. “Open browser”, “Open chrome” and “Open Google Chrome” can all launch Chrome.
- **Conversational shortcuts**: say or type “When I say music, open Spotify” to create an alias instantly. “Remember that classroom is https://classroom.google.com” creates a website shortcut.
- **Custom routines**: “When I say coding, open VS Code, GitHub and Spotify” saves a multi-app routine. Type the routine name to review and launch all apps at once.
- **Fuzzy name matching**: single-character typos like “Open calcualtor” still resolve to Calculator.
- **First-run onboarding**: a welcome dialog guides new users through the core features.

## Run it

Use Node 22.22+ and npm. Install on the OS you want to run. Keep optional dependencies enabled: they include platform-specific Whisper.cpp bindings. Installation requires npm registry and Electron release download access.

```sh
npm ci
npm start                 # build the renderer, then open Electron
```

For the **browser preview** use `npm run dev` instead. On a machine without Electron download access, `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` permits preview-only installation. Run normal `npm ci` again before desktop use. The browser version cannot start native applications, register system hotkeys or use the OS key store. Use a trusted local build for real keys. Browser screen, microphone and cache APIs require a secure context and appropriate permissions, and some embedded previews restrict them.

## First run

1. Try `Open calculator`, `12 * (8 + 3)`, `Start a 5 minute timer`, `Open quick note` or `help`. These use no model. Notes are session-only.
2. In **Apps & sites**, approve an HTTPS bookmark or (desktop only) select an installed application. Click **Discover installed apps** to scan your system — no manual path browsing needed. Approve each app individually. `Open <name>` is an exact, immediate launch grant. Add aliases like “browser” for Chrome — “Open browser” works too. Say “When I say music, open Spotify” to create a conversational alias. Remove any shortcut to revoke. Windows accepts `.exe` and `.lnk`, macOS `.app`, Linux executable files resolving inside `/usr/bin/`. Applications launch without arguments. A changed file stamp requires approval again. The receipt means the launch was requested, not that a particular window was verified.
3. For voice, go to **Settings → Voice**, download Whisper tiny.en (~75 MiB, English, from Hugging Face), then click the mic twice or hold Space outside input fields. Release, review the text and press Enter. Audio is processed locally; no automatic submission from partials. Recording stops at 30 seconds. Esc discards recording or stops pending work.
4. For AI, in **Settings → Providers** save your own key(s), optionally run a billable connection test, choose a brain and explicitly enable cloud requests. The default limit is 50 attempted calls per UTC day (not 50 turns). Local reset clears this counter; it's not an account spending limit.
5. **Point & ask**: choose a screen or upload an image, drag to crop, inspect the preview, then press **Send to Google**. Only the JPEG selection and question are submitted. Do not select secrets. To use text instead, paste it into **Ask**.
6. In **Activity** check routing, provider, timing and token usage where reported. First text is measured at the core, not display paint. **Settings → Privacy** pauses the assistant or clears/reset local state. Closing the desktop window switches to a floating orb. Use the tray/menu bar to quit.

### Modes and data flow

| Mode | Behavior |
|---|---|
| Auto | Exact tools and launches stay on-device. With cloud enabled, unmatched commands go to Google `gemini-decision-1` at `POST /v1beta/decisions`. A classified question or plan then goes to the configured brain. Plans include approved names and IDs, not app paths or URLs. |
| Ask | Skip Decision and stream a read-only answer directly from Google Gemini 3.5 Flash-Lite or Groq GPT-OSS 120B. Groq alone works here. Follow up explicitly includes up to four recent text exchanges with that provider. |
| Deep | Same read-only path with a larger completion budget and medium reasoning effort on Groq. |
| Image | Google only, no classification or actions. No automatic rerouting on failure. |

Cloud-selected actions require a single-use review expiring after 30 seconds. Plans are limited to three validated steps. No generic shell, arbitrary clicks, synthetic typing or automatic submission. Review a draft, then use Copy or explicitly append to Quick note. Stop cannot undo an OS launch already dispatched.

Desktop preferences and grants are stored in SQLite under Electron's user data folder. API keys use Electron `safeStorage` when an encrypted backend is available; otherwise keys are session-only. Browser preferences use local storage, keys stay in memory and the model uses Cache Storage. No GalileoX service, telemetry or persistent prompt history. Provider processing and retention follow your chosen services' policies. Clearing the session is not provider deletion.

**Default shortcuts:** Ctrl+Alt+Space opens the palette, Ctrl+Alt+V toggles voice, Ctrl+Alt+P opens Point. Rebind in Settings. Space is hold-to-talk in the focused companion, `/` focuses the input, Shift+Enter adds a line. Use the tray if a shortcut conflicts or the compositor blocks it.

## Verify and package

```sh
npm test                  # Node tests, synthetic responses, no keys
npm run test:browser      # builds, then Playwright against installed Chrome or CHROME_BIN
npm run test:desktop      # Electron smoke test, requires graphical desktop
npm run bench             # local dispatch core only, no speech, IPC, OS or cloud
npm run package           # unpacked native build under release/
npm run dist              # current OS installer: NSIS / DMG / AppImage
```

Build on each target OS. CI is configured for three runners. Signing, notarization, and human permission/voice checks are release responsibilities. See [verification and known gaps](docs/verification.md) before distribution.

## Architecture and design

- `core/` — shared local grammar, Google/Groq adapters, session state, validation and policy.
- `desktop/` — Electron main process, sandboxed preload, native launch, storage, shortcuts, capture and Whisper.cpp worker.
- `src/` — React interface, recording, selection and browser-only adapter. The desktop renderer uses the IPC bridge, not browser provider calls.
- [Product requirements](docs/PRD.md) · [v0.1 design proposal](docs/v0.1.md) · [Decision request](docs/decision.json) · [NŪS Companion study and reference archive](research/README.md). The downloaded research site is not included in the app.
