"""What Claude sees for one answer: compact evidence plus the prompt materials (PLAN_PHASE_3 §3).

The stored evidence keeps everything for reproducibility (tool versions, config, timings of each
stage). Claude does not need those, and SPEC 8 asks for well under ~8,000 tokens per question, so:
- `tools`, `config`, `stage_seconds` and per-segment ASR statistics are dropped;
- `metric_definitions` is sent once with the session overview instead of with every answer;
- word lists become compact [word, start_s, probability] triples (every word is kept);
- pauses become [start_s, duration_s] pairs.
Measurements, flags and `measurement_limits` are kept unchanged.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from toeic_grader.exams.common import safe_child
from toeic_grader.exams.writing import SPEC as WRITING_SPEC
from toeic_grader.pipeline.content import PROMPT_TEXT_FIELDS
from toeic_grader.sessions import SessionNotFound, SessionStore
from toeic_grader.writing_sessions import WritingStore

DROP_TOP = {"tools", "config", "stage_seconds", "metric_definitions", "session_id"}
DOCUMENT_QUESTIONS = (8, 9, 10)  # share the document shown with Q8


def _pairs(rows: Any, a: str, b: str) -> Any:
    if not isinstance(rows, list):
        return rows
    return [[r.get(a), r.get(b)] for r in rows if isinstance(r, dict)]


def compact_evidence(ev: dict[str, Any], low_conf_p: float | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {k: v for k, v in ev.items() if k not in DROP_TOP}
    asr = dict(out.get("asr") or {})
    if "words" in asr:
        asr["words"] = [
            [w.get("w"), w.get("start"), w.get("p")] for w in asr["words"] if isinstance(w, dict)
        ]
        asr["words_format"] = "[word, start_s, probability]"
    asr.pop("segments", None)
    if low_conf_p is not None:
        asr["low_confidence_threshold"] = low_conf_p
    if asr:
        out["asr"] = asr
    fluency = dict(out.get("fluency") or {})
    if "pauses" in fluency:
        fluency["pauses"] = _pairs(fluency["pauses"], "start", "dur")
        fluency["pauses_format"] = "[start_s, duration_s]"
    if fluency:
        out["fluency"] = fluency
    timing = dict(out.get("timing") or {})
    timing.pop("silences", None)  # the same gaps are in fluency.pauses
    if timing:
        out["timing"] = timing
    return out


def _item(snapshot: dict[str, Any], q: int) -> dict[str, Any]:
    for item in snapshot["data"]["items"]:
        if int(item["q"]) == q:
            return dict(item)
    raise KeyError(q)


def prompt_materials(snapshot: dict[str, Any], q: int) -> dict[str, Any]:
    """The task text for question q, from a pack manifest or a video timing file."""
    item = _item(snapshot, q)
    source = dict(item.get("text") or {}) if snapshot.get("kind") == "video" else item
    out: dict[str, Any] = {
        "q": q,
        "task": item["task"],
        "prep_s": item.get("prep_s"),
        "resp_s": item.get("resp_s"),
    }
    for key in PROMPT_TEXT_FIELDS:
        if key in source and source[key] not in (None, "", [], {}):
            out[key] = source[key]
    if q in DOCUMENT_QUESTIONS and q != 8:
        doc = _item(snapshot, 8)
        doc_src = dict(doc.get("text") or {}) if snapshot.get("kind") == "video" else doc
        for key in ("document_text", "document_data"):
            if key in doc_src and key not in out:
                out[key] = doc_src[key]
    if snapshot.get("kind") == "video":
        out["mode_note"] = (
            "Video exam: prompt text was typed or transcribed from the video and may be incomplete."
        )
    return out


def image_files(
    snapshot: dict[str, Any],
    q: int,
    exam_folder: Path | None,
    *,
    sessions: SessionStore | None = None,
    session_id: str | None = None,
) -> list[tuple[str, Path]]:
    """(label, path) of the images to show with question q; missing files are skipped.

    The copy kept with the session comes first (it stays after the exam leaves the library); the
    exam in the library is the second choice."""
    kept = sessions is not None and session_id is not None
    if exam_folder is None and not kept:
        return []
    kind = snapshot.get("kind")
    wanted: list[tuple[str, str]] = []
    item = _item(snapshot, q)
    if item["task"] == "describe_picture" and item.get("image"):
        wanted.append(("picture", item["image"]))
    if q in DOCUMENT_QUESTIONS:
        doc = _item(snapshot, 8)
        name = doc.get("document_image") if kind == "pack" else doc.get("image")
        if name:
            wanted.append(("document", name))
    out = []
    for label, name in wanted:
        path: Path | None = None
        if sessions is not None and session_id is not None:
            try:
                path = sessions.media_path(session_id, str(name))
            except SessionNotFound:
                path = None
        if (path is None or not path.is_file()) and exam_folder is not None:
            path = safe_child(exam_folder, str(name))
        if path is not None and path.is_file():
            out.append((label, path))
    return out


def writing_items(
    store: WritingStore, session_id: str
) -> tuple[dict[str, Any], list[dict[str, Any]], dict[int, Path]]:
    """A Writing test as Claude grades it (MCP and API mode alike): the session, one row per
    answer (prompt, answer, measured facts) and the Q1-5 picture paths by question."""
    w = store.get(session_id)
    items = {i["q"]: i for i in w["exam"]["items"]}
    rows: list[dict[str, Any]] = []
    pics: dict[int, Path] = {}
    for a in w["answers"]:
        item = items[a["q"]]
        prompt = {k: v for k, v in item.items() if k not in ("q", "task", "image")}
        if "image" in item:
            try:
                pics[a["q"]] = store.media_path(session_id, item["image"].split("/")[-1])
            except SessionNotFound:
                prompt["image_note"] = "Picture missing: judge relevance with low confidence."
        rows.append(
            {
                "q": a["q"],
                "task": a["task"],
                "max_score": WRITING_SPEC[a["q"]].max_score,
                "prompt": prompt,
                "answer": a["answer"],
                "measured": a["evidence"],
                "seconds_on_question": round(a["active_s"]),
                "graded": a["q"] in w["grades"],
            }
        )
    return w, rows, pics
