import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
import analyze_lesson as analyzer  # noqa: E402


class TestLocalLessonAnalyzer(unittest.TestCase):
    def test_explicit_markers_split_turns_precisely(self) -> None:
        students = [
            {"id": "student-1", "label": "Student 1"},
            {"id": "student-2", "label": "Student 2"},
        ]
        markers = [
            {"timestampSec": 0, "type": "student-turn", "studentId": "student-1", "text": "Start"},
            {"timestampSec": 600, "type": "student-turn", "studentId": "student-2", "text": "Switch"},
        ]
        segments = [
            {"start": 10.0, "end": 18.0, "text": "Practice bars 1 to 4 with left hand slowly."},
            {"start": 612.0, "end": 620.0, "text": "Now let's work on curved fingers in C position."},
        ]
        grouped = analyzer.detect_student_turns(segments, students=students, markers=markers)
        self.assertEqual(len(grouped["student-1"]), 1)
        self.assertEqual(len(grouped["student-2"]), 1)
        self.assertIn("bars 1 to 4", grouped["student-1"][0]["text"])
        self.assertIn("curved fingers", grouped["student-2"][0]["text"])

    def test_automatic_handoff_detects_spoken_cue_and_gap(self) -> None:
        students = [
            {"id": "student-1", "label": "Alex"},
            {"id": "student-2", "label": "Sam"},
        ]
        segments = [
            {"start": 0.0, "end": 12.0, "text": "Let's practice measure 5 tempo slowly."},
            {"start": 300.0, "end": 310.0, "text": "Great job today, Sam your turn at the bench!"},
            {"start": 320.0, "end": 330.0, "text": "Keep your right hand thumb relaxed on middle C."},
        ]
        grouped = analyzer.detect_student_turns(
            segments,
            students=students,
            markers=[],
            min_turn_seconds=240.0,
        )
        self.assertEqual(len(grouped["student-1"]), 1)
        self.assertEqual(len(grouped["student-2"]), 2)

    def test_single_start_marker_is_respected(self) -> None:
        students = [
            {"id": "student-1", "label": "Student 1"},
            {"id": "student-2", "label": "Student 2"},
        ]
        markers = [
            {"timestampSec": 0, "type": "student-turn", "studentId": "student-2", "text": "Start on Student 2"},
        ]
        segments = [
            {"start": 10.0, "end": 18.0, "text": "Practice bars 1 to 4 slowly."},
            {"start": 400.0, "end": 410.0, "text": "Keep steady tempo on measure 8."},
        ]
        grouped = analyzer.detect_student_turns(segments, students=students, markers=markers)
        self.assertEqual(len(grouped["student-1"]), 0)
        self.assertEqual(len(grouped["student-2"]), 2)

    def test_fallback_extractor_emits_valid_assignment(self) -> None:
        student = {"id": "student-1", "label": "Student 1"}
        segments = [
            {"start": 15.0, "end": 22.0, "text": "Keep left hand steady on measure 4 and count slowly."}
        ]
        markers = [
            {"timestampSec": 20, "type": "section-note", "studentId": "student-1", "text": "Bars 4-8 LH"}
        ]
        assignments = analyzer.fallback_extract_assignments(student, segments, markers)
        self.assertEqual(len(assignments), 1)
        self.assertEqual(assignments[0]["studentId"], "student-1")
        self.assertIn("Bars 4-8 LH", assignments[0]["coachingNotes"])


if __name__ == "__main__":
    unittest.main()
