"""Markdown report of a graded session (resource `toeic://sessions/{id}/report`)."""

from __future__ import annotations

from typing import Any

from toeic_grader.exams.timings import QUESTIONS, STANDARD
from toeic_grader.grading import scale

TASK_LABELS_VI = {
    "read_aloud": "Đọc to đoạn văn",
    "describe_picture": "Mô tả tranh",
    "respond_questions": "Trả lời câu hỏi",
    "respond_info": "Trả lời dựa trên thông tin",
    "express_opinion": "Nêu quan điểm",
}
CRITERION_VI = {
    "pronunciation": "Phát âm",
    "intonation_stress": "Ngữ điệu và trọng âm",
    "holistic": "Điểm câu",
}
CONFIDENCE_VI = {"low": "thấp", "medium": "trung bình", "high": "cao"}


def _scores(grade: dict[str, Any]) -> str:
    tops = {"read_aloud": 3, "express_opinion": 5}
    top = tops.get(grade["task"], 3)
    return ", ".join(
        f"{CRITERION_VI.get(s['criterion'], s['criterion'])} {s['score']}/{top}"
        for s in grade["scores"]
    )


def render_report(
    session: dict[str, Any],
    grades: dict[int, dict[str, Any]],
    summary: dict[str, Any] | None,
) -> str:
    title = session.get("exam_title") or session.get("test_id") or session["id"]
    lines = [
        f"# Kết quả chấm: {title}",
        "",
        f"Mã bài {session['id']}, làm ngày {session['created_at']}.",
    ]
    qs = session.get("questions") or list(QUESTIONS)
    if summary:
        lines += ["", f"**Ước tính:** {summary['score_text']}"]
        score = summary["score"]
        lines.append(f"Tổng điểm thô {score['raw_total']}/{score['raw_max']}.")
    else:
        lines += ["", f"Chưa có tổng kết ({len(grades)}/{len(qs)} câu đã chấm)."]
    for q in qs:
        task = STANDARD[q].task
        lines += ["", f"## Câu {q}: {TASK_LABELS_VI[task]}"]
        entry = grades.get(q)
        if entry is None:
            lines.append("Chưa chấm.")
            continue
        grade = entry["grade"]
        conf = CONFIDENCE_VI.get(grade["confidence"], grade["confidence"])
        review = " Cần giáo viên xem lại." if entry.get("needs_review") else ""
        lines.append(f"{_scores(grade)}. Độ tin cậy: {conf}.{review}")
        fb = grade["feedback_vi"]
        if fb["strengths"]:
            lines += ["", "Điểm tốt:"] + [f"- {s}" for s in fb["strengths"]]
        if fb["issues"]:
            lines += ["", "Cần sửa:"]
            for issue in fb["issues"]:
                at = f" ({issue['timestamp_s']:.1f} s)" if issue["timestamp_s"] is not None else ""
                quote = f" “{issue['quote']}”" if issue["quote"] else ""
                lines.append(f"- {issue['problem']}{at}{quote}. Cách sửa: {issue['fix']}")
        if fb["practice"]:
            lines += ["", "Luyện tập:"] + [f"- {p}" for p in fb["practice"]]
        if grade.get("improved_answer_en"):
            lines += ["", "Bài mẫu gợi ý:", "", f"> {grade['improved_answer_en']}"]
        if grade["limitations"]:
            lines += ["", "Giới hạn của bằng chứng: " + "; ".join(grade["limitations"])]
    if summary:
        s = summary["summary"]
        lines += ["", "## Tổng kết"]
        if s["overall_strengths"]:
            lines += ["", "Điểm mạnh:"] + [f"- {x}" for x in s["overall_strengths"]]
        if s["top_priorities"]:
            lines += ["", "Ưu tiên luyện tập:"] + [f"- {x}" for x in s["top_priorities"]]
        if s["study_plan_7_days"]:
            lines += ["", "Kế hoạch 7 ngày:"] + [f"- {x}" for x in s["study_plan_7_days"]]
        if s["items_needing_human_review"]:
            qs = ", ".join(str(q) for q in s["items_needing_human_review"])
            lines += ["", f"Câu cần giáo viên xem lại: {qs}."]
        if s["confidence_note"]:
            lines += ["", s["confidence_note"]]
    lines += ["", f"_{scale.LABEL}_", ""]
    return "\n".join(lines)
