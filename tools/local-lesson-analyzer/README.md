# Local-Only Lesson Analyzer

Processes recorded music lessons **100% locally on your own hardware** (using `faster-whisper` + any local OpenAI-compatible LLM such as Ollama or llama.cpp) and outputs a **Family Jam Practice Plan v1** JSON file ready to import in **Family Jam → Lessons**.

No audio or transcript data is ever sent to external cloud APIs.

## Setup (Local Machine)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install faster-whisper
```

## CLI Usage (Works with Recordings from iPad, Phone, or Desktop)

Works with `.m4a` (iPad Voice Memos / Safari), `.webm` (Chromium / Family Jam Recorder), `.wav`, or `.mp3`:

```bash
python3 analyze_lesson.py /path/to/lesson.m4a \
  --students "Student 1,Student 2" \
  --whisper-model small \
  --llm-base-url http://127.0.0.1:11434/v1 \
  --llm-model qwen2.5:14b \
  --out practice-plan.json
```

If you recorded in **Family Jam → Lessons** and downloaded `lesson-markers-*.json`, pass `--markers` so student turn switches and section notes use exact timestamps:

```bash
python3 analyze_lesson.py lesson.m4a --markers lesson-markers.json --out practice-plan.json
```

Then open **Family Jam → Lessons → Import Plan JSON** and select `practice-plan.json`.

## Optional Local Server Mode

Run the analyzer as a local HTTP endpoint (`127.0.0.1:8791`) with an explicit `--allow-origin` matching your Family Jam URL (CORS is disabled by default so unrelated websites cannot access it):

```bash
python3 analyze_lesson.py --serve \
  --host 127.0.0.1 \
  --port 8791 \
  --allow-origin "http://localhost:4173" \
  --llm-base-url http://127.0.0.1:11434/v1 \
  --llm-model qwen2.5:14b
```

> **iPad Safari note:** `http://127.0.0.1:8791` only reaches the same computer running the browser. To analyze directly from an iPad over your private LAN/tailnet, place the local analyzer behind a private HTTPS reverse proxy (e.g., Tailscale Serve or Caddy) and pass that exact `https://` origin to `--allow-origin`, or simply download the `.m4a` + markers JSON and run the CLI above.
