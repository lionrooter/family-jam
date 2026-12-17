# Family Jam — Repository Rules

- **Public repository:** Never commit personal names, family records, private URLs, Tailscale domains, IP addresses, credentials, or secrets anywhere in this repository. Keep player labels generic/configurable at runtime.
- **Architecture & UX:** Prioritize iPad Safari (including Add-to-Home-Screen PWA and HTTPS microphone UX), desktop landscape monitors (`1440x900` / `1920x1080`), Web MIDI on Linux/macOS Chromium, and lightweight mobile controller views (`390x844`).
- **Audio & pitch quality:** Use real DSP pitch detection (YIN/MPM on raw PCM via AudioWorklet or equivalent deterministic DSP) tested with synthetic reference tones across piano, guitar, and ukulele ranges. Include explicit latency calibration and clear HTTPS/microphone recovery messaging.
- **Verification:** Run headless E2E tests (Playwright across iPad, desktop, and mobile viewports) and unit tests for DSP/tuner/song-chart logic before merging. Require independent different-provider code review on every PR.
- **Git hygiene:** Use feature branches + PRs, never force-push `main` or bypass hooks.
