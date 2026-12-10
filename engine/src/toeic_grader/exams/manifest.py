"""Load and validate test packs: <dir>/manifest.json plus media (SPEC 6.1)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from toeic_grader.exams.common import (
    ExamError,
    ValidationReport,
    read_json,
    safe_child,
    schema_errors,
)
from toeic_grader.exams.timings import QUESTIONS, STANDARD

MANIFEST_NAME = "manifest.json"
MEDIA_FIELDS = ("intro_media", "image", "question_audio", "document_image")


@dataclass(frozen=True)
class TestPack:
    directory: Path
    data: dict[str, Any]

    @property
    def test_id(self) -> str:
        return str(self.data["test_id"])

    @property
    def title(self) -> str:
        return str(self.data["title"])

    def item(self, q: int) -> dict[str, Any]:
        for item in self.data["items"]:
            if item["q"] == q:
                return dict(item)
        raise KeyError(q)

    def media_path(self, name: str) -> Path | None:
        """Path of a media file referenced by this manifest, or None if not referenced/unsafe."""
        referenced = {item[f] for item in self.data["items"] for f in MEDIA_FIELDS if f in item}
        if name not in referenced:
            return None
        return safe_child(self.directory, name)


def validate_pack(directory: Path) -> tuple[ValidationReport, dict[str, Any] | None]:
    report = ValidationReport()
    data = read_json(directory / MANIFEST_NAME, report)
    if data is None:
        return report, None
    schema_errors(data, "manifest.schema.json", report)
    if not report.ok:
        return report, None
    _check_semantics(directory, data, report)
    return report, data


def _check_semantics(directory: Path, data: dict[str, Any], report: ValidationReport) -> None:
    items: list[dict[str, Any]] = data["items"]
    seen = [item["q"] for item in items]
    if sorted(seen) != list(QUESTIONS):
        report.error("items", f"phải có đúng các câu 1–11, mỗi câu một lần (đang có {seen})")
    custom = bool(data.get("custom_timing", False))

    for idx, item in enumerate(items):
        q = item["q"]
        where = f"items/{idx} (câu {q})"
        spec = STANDARD[q]
        if item["task"] != spec.task:
            report.error(where, f"task phải là '{spec.task}', đang là '{item['task']}'")
        for key, expected in (("prep_s", spec.prep_s), ("resp_s", spec.resp_s)):
            if item[key] != expected:
                message = f"{key} = {item[key]} khác chuẩn TOEIC ({expected} s)"
                if custom:
                    report.warn(where, message + " (đề đánh dấu custom_timing)")
                else:
                    report.error(where, message + '; đặt "custom_timing": true nếu cố ý')
        for media_field in MEDIA_FIELDS:
            if media_field not in item:
                continue
            path = safe_child(directory, item[media_field])
            if path is None:
                report.error(where, f"{media_field} trỏ ra ngoài thư mục đề: {item[media_field]}")
            elif not path.is_file():
                report.error(where, f"{media_field}: không tìm thấy file {item[media_field]}")
        if spec.task == "describe_picture" and "scene_notes" not in item:
            report.warn(where, "thiếu scene_notes (Giai đoạn 2 sẽ cần để đối chiếu nội dung)")
        if spec.task == "respond_info" and "expected_facts" not in item:
            report.warn(where, "thiếu expected_facts (Giai đoạn 2 sẽ cần để đối chiếu thông tin)")

    info_items = [i for i in items if i.get("task") == "respond_info"]
    if info_items and not any("document_image" in i or "document_data" in i for i in info_items):
        report.error("items", "câu 8–10 cần document_image hoặc document_data ở ít nhất một câu")
    context_items = [i for i in items if i.get("task") == "respond_questions"]
    if context_items and not any("context" in i for i in context_items):
        report.warn("items", "câu 5–7 chưa có context (đoạn giới thiệu tình huống)")


def load_pack(directory: Path) -> TestPack:
    report, data = validate_pack(directory)
    if data is None or not report.ok:
        raise ExamError(f"Gói đề {directory.name} không hợp lệ", report)
    data["items"] = sorted(data["items"], key=lambda i: i["q"])
    return TestPack(directory=directory, data=data)
