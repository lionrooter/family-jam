#!/usr/bin/env python3
"""
Local-only Music Lesson Analyzer for Family Jam.

Runs 100% on user-owned hardware (local faster-whisper + local OpenAI-compatible LLM).
Never sends audio or transcripts to external cloud services.

Features:
  - Transcribes back-to-back music lessons locally with timestamps.
  - Splits sessions per student using either explicit Family Jam marker timestamps
    or automatic handoff detection (spoken transition cues + bench-swap silence gaps).
  - Extracts structured Practice Plan v1 JSON ready to import into Family Jam -> Lessons.
  - Optional local HTTP server (--serve) for direct browser-to-local-host analysis.
"""

from __future__ import annotations

import argparse
import datetime as dt
import email.parser
import http.server
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

HANDOFF_PHRASES = (
    "your turn",
    "next student",
    "switch seats",
    "let's switch",
    "lets switch",
    "swap places",
    "trade places",
    "all done for today",
    "great job today",
    "who is next",
    "who's next",
)


def slugify_student(label: str, index: int) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", label.strip().lower()).strip("-")
    return slug or f"student-{index + 1}"


def transcribe_audio_local(
    audio_path: Path,
    whisper_model: str = "small",
    device: str = "auto",
    compute_type: str = "default",
) -> list[dict[str, Any]]:
    """Transcribe audio locally using faster-whisper."""
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "faster-whisper is not installed. Install locally with: pip install faster-whisper"
        ) from exc

    model = WhisperModel(whisper_model, device=device, compute_type=compute_type)
    segments_iter, _info = model.transcribe(str(audio_path), vad_filter=True)
    segments: list[dict[str, Any]] = []
    for seg in segments_iter:
        text = (seg.text or "").strip()
        if text:
            segments.append(
                {
                    "start": round(float(seg.start), 2),
                    "end": round(float(seg.end), 2),
                    "text": text,
                }
            )
    return segments


def detect_student_turns(
    segments: list[dict[str, Any]],
    students: list[dict[str, str]],
    markers: list[dict[str, Any]] | None = None,
    min_turn_seconds: float = 240.0,
    silence_gap_seconds: float = 14.0,
) -> dict[str, list[dict[str, Any]]]:
    """
    Assign each transcript segment to a student ID.
    Uses explicit student-turn markers if supplied; otherwise detects handoffs from
    spoken transition phrases, student name mentions, and bench-swap silence gaps.
    """
    if not students:
        students = [{"id": "student-1", "label": "Student 1"}]

    grouped: dict[str, list[dict[str, Any]]] = {s["id"]: [] for s in students}
    if not segments:
        return grouped

    # 1. Explicit markers exported from Family Jam take highest precedence.
    turn_markers = sorted(
        [m for m in (markers or []) if m.get("type") == "student-turn"],
        key=lambda m: float(m.get("timestampSec", 0)),
    )
    if len(turn_markers) >= 2:
        for seg in segments:
            t = float(seg["start"])
            chosen_id = students[0]["id"]
            for m in turn_markers:
                if float(m.get("timestampSec", 0)) <= t and m.get("studentId") in grouped:
                    chosen_id = str(m["studentId"])
            grouped[chosen_id].append(seg)
        return grouped

    # 2. Automatic handoff detection for continuous recordings (e.g., Voice Memos).
    if len(students) == 1:
        grouped[students[0]["id"]] = list(segments)
        return grouped

    current_idx = 0
    turn_started_at = float(segments[0]["start"])
    prev_end = float(segments[0]["end"])

    for seg in segments:
        start = float(seg["start"])
        end = float(seg["end"])
        text_lower = seg["text"].lower()
        elapsed_in_turn = start - turn_started_at
        gap = start - prev_end

        if current_idx + 1 < len(students) and elapsed_in_turn >= min_turn_seconds:
            next_student = students[current_idx + 1]
            next_name = next_student["label"].strip().lower()
            explicit_next_name = (
                len(next_name) >= 2
                and not next_name.startswith("student ")
                and re.search(rf"\b{re.escape(next_name)}\b", text_lower) is not None
            )
            has_handoff_phrase = any(phrase in text_lower for phrase in HANDOFF_PHRASES)

            if explicit_next_name and (has_handoff_phrase or gap >= 4.0):
                current_idx += 1
                turn_started_at = start
            elif has_handoff_phrase and gap >= 6.0:
                current_idx += 1
                turn_started_at = start
            elif gap >= silence_gap_seconds and elapsed_in_turn >= min_turn_seconds * 1.5:
                current_idx += 1
                turn_started_at = start

        grouped[students[current_idx]["id"]].append(seg)
        prev_end = max(prev_end, end)

    return grouped


def fallback_extract_assignments(
    student: dict[str, str],
    segments: list[dict[str, Any]],
    markers: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Deterministic fallback extractor when no local LLM is configured."""
    student_markers = [
        m
        for m in markers
        if m.get("type") == "section-note" and m.get("studentId") == student["id"]
    ]
    coaching_notes: list[str] = []
    for m in student_markers:
        text = str(m.get("text", "")).strip()
        if text:
            coaching_notes.append(text)

    practice_keywords = (
        "measure",
        "bar",
        "tempo",
        "slow",
        "left hand",
        "right hand",
        "finger",
        "practice",
        "rhythm",
        "count",
        "chord",
        "scale",
    )
    for seg in segments:
        line = seg["text"].strip()
        if any(kw in line.lower() for kw in practice_keywords):
            coaching_notes.append(line[:200])
        if len(coaching_notes) >= 6:
            break

    if not coaching_notes and segments:
        coaching_notes = [s["text"].strip()[:200] for s in segments[:4]]

    if not coaching_notes:
        return []

    return [
        {
            "id": f"lesson-{student['id']}-1",
            "studentId": student["id"],
            "pieceTitle": f"{student['label']} Lesson Focus",
            "sectionLabel": "Teacher Highlighted Sections",
            "coachingNotes": coaching_notes[:6],
            "targetTempoPct": 80,
            "checklist": [
                {"id": f"chk-{student['id']}-1", "text": "Practice hands separately slowly first", "done": False},
                {"id": f"chk-{student['id']}-2", "text": "Review teacher notes above before full run-through", "done": False},
            ],
        }
    ]


def call_local_llm_for_plan(
    students: list[dict[str, str]],
    grouped_segments: dict[str, list[dict[str, Any]]],
    markers: list[dict[str, Any]],
    base_url: str,
    model: str,
    api_key: str = "local",
) -> dict[str, Any]:
    """Call a local OpenAI-compatible endpoint (Ollama / llama.cpp / vLLM) to extract structured assignments."""
    transcript_blocks: list[str] = []
    for student in students:
        segs = grouped_segments.get(student["id"], [])
        lines = [f"[{s['start']:.0f}s] {s['text']}" for s in segs]
        note_markers = [
            f"[{m.get('timestampSec', 0)}s MARKER] {m.get('text', '')}"
            for m in markers
            if m.get("type") == "section-note" and m.get("studentId") == student["id"]
        ]
        block = f"=== {student['label']} (id={student['id']}) ===\n"
        if note_markers:
            block += "Parent/Teacher Markers:\n" + "\n".join(note_markers) + "\n"
        block += "Transcript:\n" + ("\n".join(lines) if lines else "(no speech captured)")
        transcript_blocks.append(block)

    system_prompt = (
        "You are a concise music-lesson assistant running locally. "
        "Given timestamped lesson transcripts split by student, return ONLY valid JSON matching:\n"
        '{"version":1,"sessionDate":"YYYY-MM-DD","summary":"1-2 sentence overview",'
        '"students":[{"id":"...","label":"..."}],'
        '"assignments":[{"id":"...","studentId":"...","pieceTitle":"...","sectionLabel":"...",'
        '"coachingNotes":["..."],"targetTempoPct":80,'
        '"checklist":[{"id":"...","text":"...","done":false}]}]}\n'
        "Rules: Create 1-3 concrete section assignments per student who has transcript content. "
        "Keep coachingNotes specific to what the teacher asked them to work on (measures, hands, fingers, tempo, dynamics). "
        "targetTempoPct must be an integer between 50 and 125. Output raw JSON only, no markdown fences."
    )

    payload = {
        "model": model,
        "temperature": 0.2,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": "\n\n".join(transcript_blocks)},
        ],
    }

    url = base_url.rstrip("/") + "/chat/completions"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        body = json.loads(resp.read().decode("utf-8"))

    content = body["choices"][0]["message"]["content"].strip()
    # Strip optional markdown code fences if emitted
    content = re.sub(r"^```(?:json)?\s*", "", content)
    content = re.sub(r"\s*```$", "", content)
    parsed = json.loads(content)
    parsed.setdefault("version", 1)
    parsed.setdefault("sessionDate", dt.date.today().isoformat())
    parsed.setdefault("students", students)
    return parsed


def analyze_file(
    audio_path: Path,
    students: list[dict[str, str]],
    markers: list[dict[str, Any]],
    whisper_model: str,
    llm_base_url: str | None,
    llm_model: str | None,
    llm_api_key: str,
) -> dict[str, Any]:
    segments = transcribe_audio_local(audio_path, whisper_model=whisper_model)
    grouped = detect_student_turns(segments, students=students, markers=markers)

    if llm_base_url and llm_model:
        try:
            return call_local_llm_for_plan(
                students=students,
                grouped_segments=grouped,
                markers=markers,
                base_url=llm_base_url,
                model=llm_model,
                api_key=llm_api_key,
            )
        except (urllib.error.URLError, KeyError, ValueError, TimeoutError) as exc:
            print(f"[warn] Local LLM call failed ({exc}); using deterministic extractor.", file=sys.stderr)

    assignments: list[dict[str, Any]] = []
    for student in students:
        assignments.extend(
            fallback_extract_assignments(student, grouped.get(student["id"], []), markers)
        )

    return {
        "version": 1,
        "sessionDate": dt.date.today().isoformat(),
        "summary": f"Locally transcribed {len(segments)} speech segments across {len(students)} student slot(s).",
        "students": students,
        "assignments": assignments,
    }


def run_local_server(
    host: str,
    port: int,
    whisper_model: str,
    llm_base_url: str | None,
    llm_model: str | None,
    llm_api_key: str,
    allowed_origin: str,
) -> None:
    class Handler(http.server.BaseHTTPRequestHandler):
        def _send_cors(self) -> None:
            self.send_header("Access-Control-Allow-Origin", allowed_origin)
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS, GET")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._send_cors()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/healthz":
                body = json.dumps({"ok": True, "service": "family-jam-local-analyzer"}).encode()
                self.send_response(200)
                self._send_cors()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self) -> None:  # noqa: N802
            if self.path != "/analyze":
                self.send_response(404)
                self.end_headers()
                return

            content_type = self.headers.get("Content-Type", "")
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length <= 0 or content_length > 250 * 1024 * 1024:
                self.send_response(400)
                self._send_cors()
                self.end_headers()
                self.wfile.write(b'{"error":"Invalid upload size"}')
                return

            raw_body = self.rfile.read(content_length)
            header_bytes = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8")
            msg = email.parser.BytesParser().parsebytes(header_bytes + raw_body)

            audio_bytes: bytes | None = None
            audio_ext = ".webm"
            markers_payload: dict[str, Any] = {}

            for part in msg.walk():
                disp = part.get("Content-Disposition", "")
                if 'name="audio"' in disp:
                    audio_bytes = part.get_payload(decode=True)
                    filename = part.get_filename() or "lesson.webm"
                    audio_ext = Path(filename).suffix or ".webm"
                elif 'name="markers"' in disp:
                    raw_markers = part.get_payload(decode=True)
                    if raw_markers:
                        try:
                            markers_payload = json.loads(raw_markers.decode("utf-8"))
                        except ValueError:
                            markers_payload = {}

            if not audio_bytes:
                self.send_response(400)
                self._send_cors()
                self.end_headers()
                self.wfile.write(b'{"error":"Missing audio field"}')
                return

            students = markers_payload.get("students") or [
                {"id": "student-1", "label": "Student 1"},
                {"id": "student-2", "label": "Student 2"},
            ]
            markers = markers_payload.get("markers") or []

            with tempfile.NamedTemporaryFile(suffix=audio_ext, delete=False) as tmp:
                tmp.write(audio_bytes)
                tmp_path = Path(tmp.name)

            try:
                plan = analyze_file(
                    audio_path=tmp_path,
                    students=students,
                    markers=markers,
                    whisper_model=whisper_model,
                    llm_base_url=llm_base_url,
                    llm_model=llm_model,
                    llm_api_key=llm_api_key,
                )
                body = json.dumps(plan, indent=2).encode("utf-8")
                self.send_response(200)
                self._send_cors()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:  # noqa: BLE001
                err_body = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(500)
                self._send_cors()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(err_body)
            finally:
                tmp_path.unlink(missing_ok=True)

    httpd = http.server.ThreadingHTTPServer((host, port), Handler)
    print(f"Family Jam local lesson analyzer listening on http://{host}:{port}/analyze")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Analyze recorded music lessons 100% locally and emit Family Jam Practice Plan JSON."
    )
    parser.add_argument("audio", nargs="?", help="Path to recorded audio file (.m4a, .webm, .wav, .mp3)")
    parser.add_argument("--markers", help="Optional markers JSON exported from Family Jam")
    parser.add_argument(
        "--students",
        default="Student 1,Student 2",
        help="Comma-separated student labels in lesson order (default: 'Student 1,Student 2')",
    )
    parser.add_argument(
        "--whisper-model",
        default=os.environ.get("WHISPER_MODEL", "small"),
        help="faster-whisper model size (default: small)",
    )
    parser.add_argument(
        "--llm-base-url",
        default=os.environ.get("LOCAL_LLM_BASE_URL", ""),
        help="Optional local OpenAI-compatible API base URL (e.g. http://127.0.0.1:11434/v1)",
    )
    parser.add_argument(
        "--llm-model",
        default=os.environ.get("LOCAL_LLM_MODEL", ""),
        help="Local LLM model name for structured coaching extraction",
    )
    parser.add_argument(
        "--llm-api-key",
        default=os.environ.get("LOCAL_LLM_API_KEY", "local"),
        help="Optional API key for local LLM endpoint",
    )
    parser.add_argument("--out", help="Output JSON file path (default: stdout)")
    parser.add_argument("--serve", action="store_true", help="Run local HTTP server for Family Jam upload")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host for --serve (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8791, help="Bind port for --serve (default: 8791)")
    parser.add_argument(
        "--allow-origin",
        default="*",
        help="Access-Control-Allow-Origin header for --serve (recommend your local Family Jam origin)",
    )
    args = parser.parse_args()

    if args.serve:
        run_local_server(
            host=args.host,
            port=args.port,
            whisper_model=args.whisper_model,
            llm_base_url=args.llm_base_url or None,
            llm_model=args.llm_model or None,
            llm_api_key=args.llm_api_key,
            allowed_origin=args.allow_origin,
        )
        return 0

    if not args.audio:
        parser.error("Provide an audio file path or pass --serve.")

    audio_path = Path(args.audio).expanduser().resolve()
    if not audio_path.is_file():
        print(f"Audio file not found: {audio_path}", file=sys.stderr)
        return 1

    markers_data: dict[str, Any] = {}
    if args.markers:
        markers_data = json.loads(Path(args.markers).expanduser().read_text(encoding="utf-8"))

    if markers_data.get("students"):
        students = markers_data["students"]
    else:
        labels = [s.strip() for s in args.students.split(",") if s.strip()]
        students = [{"id": slugify_student(lbl, i), "label": lbl} for i, lbl in enumerate(labels)]

    plan = analyze_file(
        audio_path=audio_path,
        students=students,
        markers=markers_data.get("markers", []),
        whisper_model=args.whisper_model,
        llm_base_url=args.llm_base_url or None,
        llm_model=args.llm_model or None,
        llm_api_key=args.llm_api_key,
    )

    output_json = json.dumps(plan, indent=2)
    if args.out:
        Path(args.out).expanduser().write_text(output_json + "\n", encoding="utf-8")
        print(f"Wrote Practice Plan JSON to {args.out}")
    else:
        print(output_json)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
