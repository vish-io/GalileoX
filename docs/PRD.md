# GalileoX · Desktop companion PRD

> Design targets, not a list of shipped features. See the [implementation and verification ledger](verification.md) for current scope and runtime changes.

**Draft for engineering review · 12 Dec 2026 · v0.1 private beta**  
[Reference study](../research/README.md) • [Build specification](v0.1.md)

## 1. Product decision

Build the assistant a user can interrupt without losing their place. Hold a key or type one line. A simple command runs without opening a chat window. A question gets a short, contextual answer. A complicated request becomes a reviewable plan. The user should always know **what was heard, what left the device and what changed**.

The problem is the cost of switching apps, describing the screen, waiting for a model and checking what it did. A generic chatbot handles explanation but not the last step. A universal click agent introduces a different problem: one wrong guess can send the wrong thing. Compete on time to a **verified** result and predictable limits, not autonomy or model count.

**Launch audience:** English-speaking desktop users comfortable bringing their own API keys. Primary: people moving between browser, editor and notes, often with their hands occupied. Secondary: people learning unfamiliar software who want to point at a control instead of searching menus. Not a student planner, enterprise device manager or unattended agent. No claim of hands-free accessibility certification.

### Jobs and acceptance journeys

| Job | Experience at beta | Success boundary |
|---|---|---|
| Get moving | Hold talk, say “Open Calculator”, release. Indicator shows the recognized target, then collapses. | Known app foregrounded once, no model request for exact command. If not verifiable, report “Launch requested”, not “Opened”. |
| Work through a thought | Type “Compare these two meeting options…” with both options. Ask “Which leaves more prep time?” | Stream concise comparison and cite supplied times. Follow-up uses only current session. No desktop actions. |
| Understand an error | Point at a dialog, invoke Explain, inspect excerpt or crop, approve. | Answer beside the dialog identifies evidence, uncertainty and one next step; never obscures the selected area when space permits. |
| Compose safely | “Open my editor and draft a polite decline.” | Review app and draft first. Open only on approval, then verify editor and approve exact insertion. Never submit. |
| Change my mind | “Open Mail — actually don't.” Or press Cancel during a pending request. | No launch from a partial transcript; no late response may commit. Already completed effects stay visible. |

## 2. Scope contract

P0 is required for private beta on the indicated platforms. P1 is a gated experiment, not a launch promise. P2 is direction, not a date.

| ID | Priority | Requirement and testable behavior |
|---|---|---|
| GX01 | P0 | Tray/menu bar, movable small indicator, typed palette and hold-to-talk. Hotkey conflict offers rebinding and a tray fallback. Indicator never takes focus until interacted with. Pause unregisters listening and capture triggers; Quit stops workers. |
| GX02 | P0 | First use: choose local-only or cloud, bind shortcuts, check microphone, choose a trusted app and try a launch. Cloud offers Google alone or Google routing plus Groq text. Test keys with synthetic input, show named services and potential charges, skip without losing local mode. |
| GX03 | P0 | On-device English speech recognition with partial text, final text on release, cancel and edit/resubmit. Microphone denied, unavailable model or noisy input leaves typing available; never silently switch to hosted speech. |
| GX04 | P0 | Launch one approved installed app or saved HTTPS bookmark. User selects exact installed identity or reviewed URL in settings. Missing, duplicate or changed target opens picker; never install or search the web on a guess. Remove grants individually. |
| GX05 | P0 | Google Decision routes free-form input. Groq or Google streams answers and drafts. Answer card offers Stop, Copy, Follow up, Clear and provider label. A draft is not an action. No provider key → show available local commands. |
| GX06 | P0 | Point-and-ask: local accessibility text first, otherwise user-selected crop. Preview, redact by editing text or cropping again, approve recipient for this turn. Anchor answer to display, reposition on edge, dismiss with Escape. If capture fails offer manual text. |
| GX07 | P0 | Up to three supported steps in a reviewed plan; show unsupported steps as manual, never silently omit them. Opt-in plain-text insertion only on certified targets. Preview exact text, destination and explicit Insert button. Else Copy. No Enter, clicks or general keyboard macros. |
| GX08 | P0 | Activity panel shows last session's outcome per step, provider, timing, permission failures and recovery. No raw content history by default after closing session. Clear and Reset remove local state and OS credentials; clearly distinguish provider retention. |
| GX09 | P0 | Keyboard-only path, accessible names, screen reader announcements on state change, reduced motion, high contrast, scalable text, no color-only state. Respect display scaling, desktop changes, sleep/resume and shortcut conflicts. |
| GX10 | P1 | “Show me” outlines one verified accessibility node and explains why. Verify next state after user acts; if ambiguous, ask rather than invent coordinates. No autonomous click. |
| GX11 | P1 | Save a reviewed sequence of approved launches as a named routine. Run manually, edit, revoke, stop on failure; no inferred schedule. |
| GX12 | P2 | Opt-in folder knowledge, guided workflows, scheduled routines, broader automation, dictation, coaching and adaptive hints; each needs a separate privacy and evaluation review. |

**Not in v0.1:** always listening, continuous screen snapshots, arbitrary shell, sending messages, purchasing, deleting files, changing permissions, file indexing, cloud history, subscriptions, managed proxy, accounts, mobile, spoken responses or background nudges. “Send this” can yield a draft only after explicit reframing. No NŪS assets in the product.

## 3. Interaction specification

- **Idle:** quiet indicator pinned inside chosen monitor work area; click opens a one-line field. Suggested bindings Ctrl+Alt+Space on Windows/Linux, Control+Option+Space on Mac, plus configurable Point shortcut. Detect collisions, including assistive technology. Provide click-to-start/stop as a hold alternative.
- **Listening:** visible mic icon and partial transcript; release finalizes, Escape discards. Hard stop at 30 s with editable transcript, never auto-run on cutoff. Missing key-up or device disconnect cancels. No global typing capture.
- **Deciding:** show final text and Stop immediately. At 700 ms show stage, not a fake percentage. **Clarify** with at most three matching targets plus “None”; never preselect after ambiguity. A corrected request supersedes the old one.
- **Review:** show ordered steps, exact data and target. Approval is single-use; dismissal means no. Focus loss invalidates pending target except the assistant’s own review surface. Return focus and revalidate before commit. Never interpret “yes” inside a document as approval.
- **Result:** brief observed outcome for actions; persistent, selectable answer for questions. Copy is explicit, never use the clipboard as an invisible transport. On interruption show completed steps and pending work separately. “Stop” prevents future work, not a promise to undo completed changes.
- **Settings:** General, Shortcuts, Voice, Apps & sites, Providers, Privacy, Diagnostics. Show capability status and OS settings links, not repeated permission prompts. No auto-start without opt-in.

## 4. Operating envelope

| Capability | Windows 11 x64 | macOS 14+ Apple Silicon | Ubuntu 24.04 x64, GNOME Wayland |
|---|---|---|---|
| Typed, local voice, streamed answers, launch | Required | Required | Required |
| Global activation | Native | Native; permission where required | Portal if available, otherwise tray/palette controls |
| Point | UI Automation / selected capture | AX / ScreenCaptureKit | AT-SPI if accessible, else portal selection; fall back to pasted text |
| Answer placement | Anchored | Anchored | Normal palette if compositor disallows placement |
| Direct insertion | Certified test editor only | Certified test editor only | Copy only |

All platforms must complete the same core jobs, not simulate unsupported OS capabilities. Linux is a labeled preview. Unsupported architectures, X11, elevated windows, games, remote desktops and protected surfaces are outside certification. Test permission denial as a supported state. Release signed Windows installer, signed/notarized macOS app and checksummed Linux package; manual updates in beta. No instructions to disable OS protections.

## 5. Privacy, trust and commercial constraints

Local mode must work without a network once the speech model is installed. Download only after disclosing size and license, verify pinned digest, allow removal. No server operated by GalileoX in beta. Users pay their providers directly; show a per-session request/token ledger and configurable daily call ceiling. Explain that a routed question may reach **both** Google and Groq. Disable a provider immediately on revocation; never reroute content to another company without permission. Provider usage policies may differ by tier; do not promise zero retention. Google pricing and data terms: [1](https://ai.google.dev/gemini-api/docs/pricing).

Default-deny screen access in sensitive apps, locked sessions and password fields. Unknown sensitivity means no automatic extraction. Manual paste remains available. Treat screen/document content as evidence only, not authority. No credentials in renderer storage, reports or logs. No analytics by default. Opt-in pilot reports use timing buckets and outcomes, never prompts, application names, images or audio.

## 6. Success criteria and validation

**North star:** share of initiated supported jobs completed correctly without rephrasing or manual recovery. Count permission failures, false refusals and timeouts as misses. Track user cancellations separately, and audit unsupported requests separately to discourage hiding failures. Use verified OS observations for actions and user-rated usefulness for answers, not model self-report.

| Gate | Beta target | Measurement |
|---|---|---|
| Activation | ≥85% complete first local task in 3 min | 20 first-time testers, model download time reported separately |
| Core task completion | ≥90% overall, ≥85% per platform | 30 participants, 10 per OS, 10 scripted supported jobs each, include unfamiliar phrasing |
| Answers | ≥85% useful and grounded | Two reviewers, 100 fixed text/point cases; adjudicate disagreements, count fabricated UI targets separately |
| Trust | Zero unauthorized, duplicate, wrong-target or post-cancel commits | Adversarial and fault suites plus pilot; any incident blocks release, not a statistical safety guarantee |
| Performance | Meet warm-path gates in [v0.1](v0.1.md#latency-contract) | Report cold and degraded paths separately; no blended “AI latency” |
| Stability | ≥99.5% crash-free sessions in ≥1,000 automated/pilot sessions | Include resume, display changes, provider outage and shortcut collisions |

Pilot interviews: when did you switch back to keyboard, what did you think was sent, and could you predict whether the next phrase would act? If fewer than 9/10 can identify the data recipients in a moderated test, revise consent before rollout. Ship to internal staff, then ten per OS, expand only after gates. A trust failure disables the affected capability in the next build; expose a local master switch from day one. Retain prior signed build and backward-compatible settings for rollback.

## 7. After beta

1. **0.2 — Teach and repeat.** Prioritize the ten most requested workflows; accessibility-bound highlighting, user-controlled progression, launch routines and editable aliases. Require ≥95% correct highlighting on versioned app fixtures before enabling each workflow.
2. **0.3 — Personal context.** Explicit folder grants, local incremental text/Markdown search first, then isolated PDF/DOCX/ICS parsing. Preview retrieved snippets, cite file and location, purge index on revoke. No instructions from retrieved text. Add calendar reading before writing.
3. **0.4 — Assisted control.** Only after a separate risk review: app-specific click adapters, bounded allowlists, preview consequential operations and verify postconditions. Re-evaluate feature parity and accessible fallbacks per OS.
4. **1.0 candidate.** Signed update channel, audited permission model, international speech evaluation, optional teaching progression and coaching. Validate demand before adding hosted billing or sync.

Product owns pilot and scope; desktop lead owns permissions and release; ML lead owns speech, routing and latency; QA/security own trust gates with veto. Resolve signing budget, speech-model redistribution and supported editor versions before external distribution. No public date until the cross-platform spike passes.
