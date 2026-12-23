# Family Jam

A zero-sign-in, standalone cooperative family music, piano learning, rhythm practice, and chromatic tuner web app designed for iPad Safari (PWA), 27–32" piano-station monitors, USB Web MIDI keyboards, and phone remote controllers.

## Core Modes

- **Family Jam (Centerpiece)** — Cooperative multi-instrument play where everyone plays the same song at their own difficulty level (`Easy`, `Standard`, `Full`):
  - **Piano:** Falling notes waterfall aligned pixel-for-pixel with a multi-touch keyboard, hand color-coding (Right Hand amber, Left Hand sky), note labels, and finger numbers (`1`–`5`).
  - **Guitar & Ukulele:** Live 6-string guitar and 4-string ukulele fretboard diagrams, upcoming chord preview, animated strum patterns (`↓ · ↓ ↑`), and instant chord audio preview.
  - **Vocals & Backing Track:** Synchronized lyrics, Web Audio backing chord strums + upright bass, and encouraging cooperative no-fail harmony scoring.
  - **Configurable Band Roster:** Player labels are generic and editable at runtime (`Piano`, `Guitar`, `Ukulele`, `Vocals`).
- **Chime In** — Tap the room code on the lead screen, choose an instrument and open the second-screen link (`/chime-in?room=CODE&instrument=ukulele`). Follow the beat, chord changes or lyrics at your own level. Try *Starlight Orbit*, an original 3/4 duet. In Live Fit-In, tap a chord to hear it and highlight it in the room. Open `/chime-in` alone to practice with a manual key.
- **Learn** — Guided piano lessons with left/right hand isolation, finger-number cues, interactive **Wait-for-Note** mode (pauses until you play the highlighted key via touch, USB MIDI, or microphone), and instant encouraging feedback.
- **Practice** — Adjustable tempo (`50%`–`125%`), seamless loopable song sections, audio/visual latency calibration (`-150ms` to `+150ms` combined with `AudioContext.outputLatency` / `baseLatency`), local progress tracking, and an optional local-only overhead camera preview (disabled by default, never recorded or uploaded).
- **Chromatic Tuner & Piano Health Check** — Real-time McLeod Pitch Method (MPM) DSP pitch detection on raw Float32 PCM frames (`AudioWorkletNode` with fallback) with string-by-string presets for **Guitar** (`E2–A2–D3–G3–B3–E4`), **Ukulele** (`G4–C4–E4–A4`), **Chromatic / Piano**, and a guided **Acoustic Piano Tuning Health Check** (Railsback octave-stretch reference, uniform pitch-sag detection, unison beat/wobble detection, and copyable technician report).
- **Lessons Studio (Auto-Record, Melody Finder & Practice Plans)** — Opt-in **Auto-Record When Piano Plays** (triggers after 3 musical notes across distinct pitches while ignoring speech/TV, auto-stops after 20s of silence, and saves recordings + coaching tips to an on-device IndexedDB archive), **Live Melody Finder & Practice Coach** (key- and octave-invariant melody recognition across 23 curated songs with next-note hints in the player's key, trouble-spot detection, and 1-tap lesson/plan creation), manual `MediaRecorder` capture with **Student Turn Switch** and **Section Note** markers (never uploaded to cloud), structured per-student weekly practice plans, and an optional local-only analyzer script (`tools/local-lesson-analyzer/`) for Whisper + local LLM transcription on owned hardware.
  - **Export Practice Log JSON** downloads session dates, durations, student labels, song and key estimates, note counts and coaching tips. Audio and markers stay on the device.
- **Piano Screen (`/kiosk`)** — High-contrast, arm's-length layout for a touchscreen beside the music books, with one row of large buttons that stays at the bottom:
  - **Book** (opens first) — For playing from a paper book. Playing never starts a song, and the app makes no sound of its own. Tap **Record my practice** once to let it listen; recordings start when you play and save on the device after 20 seconds of quiet.
  - **Song** — Falling notes, chords and lyrics, with **Songbook**, restart and start/pause. **Start on first note** applies only here.
  - **Jam** — Free play. Shows the detected key and four chords that fit, and **Add a player** pairs another screen.
  - **Loop** — Repeats one part of the current song.
- **Remote Controller (`/controller?room=CODE`)** — Lightweight touchscreen view optimized for phones to select songs, change tempo, start/pause, toggle backing/click, and switch display modes over WebSocket room sync (with automatic `BroadcastChannel` fallback).

## Hardware & Browser Notes

- **iPad Safari & PWA:** Multi-touch pointer tracking (`touch-action: none`) supports simultaneous chords without scrolling or zoom interference, paired with one-tap `AudioContext` unlock and Add-to-Home-Screen PWA manifest/service worker. Microphone access on iPad Safari requires serving over **HTTPS**.
- **USB MIDI Keyboards:** Plug-and-play Web MIDI support on Chromium (Linux / macOS / Windows), with automatic graceful fallback to the multi-touch piano and acoustic microphone on browsers without Web MIDI (such as iPad Safari).

## Local Development & Verification

```bash
pnpm install
pnpm dev            # Vite dev server (http://localhost:5173)
pnpm build          # Type-check and build production bundle
pnpm start          # Run production static + WebSocket relay server (PORT=4173)
```

### Tests

```bash
pnpm test:unit      # Deterministic MPM DSP accuracy (±5 cents across C3–C6, E2–E4, G4–A4), songbook & scoring tests
pnpm test:e2e       # Headless Playwright E2E across iPad (1180x820), desktop (1440x900), and mobile (390x844)
```

## Docker Deployment

```bash
docker build -t family-jam .
docker run -d --name family-jam -p 127.0.0.1:3026:3000 --restart unless-stopped family-jam
```

Health check endpoint: `GET /healthz`.
