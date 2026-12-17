# Local-Only Lesson Analyzer

Processes recorded music lessons **100% locally on your own hardware** (using `faster-whisper` + any local OpenAI-compatible LLM such as Ollama or llama.cpp) and outputs a **Family Jam Practice Plan v1** JSON file ready to import in **Family Jam → Lessons**.

No audio or transcript data is ever sent to external cloud APIs.

## Setup (Local Machine)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install faster-whisper
```

## CLI Usage (Analyze Any Recorded Lesson File)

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

Run the analyzer as a local HTTP endpoint (`127.0.0.1:8791`) so Family Jam's optional runtime-configured **Local Analyzer** panel can analyze a recorded clip in one tap:

```bash
python3 analyze_lesson.py --serve \
  --host 127.0.0.1 \
  --port 8791 \
  --allow-origin "https://your-local-family-jam-host" \
  --llm-base-url http://127.0.0.1:11434/v1 \
  --llm-model qwen2.5:14b
```
