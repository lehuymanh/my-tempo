"""Shared validation helpers."""

from __future__ import annotations

import contextlib
import json
import os
import tempfile
import time
from dataclasses import dataclass, field
from functools import cache
from importlib import resources
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator


@dataclass
class ValidationReport:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors

    def error(self, where: str, message: str) -> None:
        self.errors.append(f"{where}: {message}")

    def warn(self, where: str, message: str) -> None:
        self.warnings.append(f"{where}: {message}")


class ExamError(Exception):
    """Raised when an exam cannot be loaded."""

    def __init__(self, message: str, report: ValidationReport | None = None) -> None:
        super().__init__(message)
        self.report = report


@cache
def load_schema(name: str) -> dict[str, Any]:
    text = (resources.files("toeic_grader") / "schemas" / name).read_text("utf-8")
    schema: dict[str, Any] = json.loads(text)
    Draft202012Validator.check_schema(schema)
    return schema


WRITING_QUESTIONS_TOTAL = 8


def _question_count_problems(instance: object) -> list[str]:
    """Plain Vietnamese about a Writing pack with too few or too many questions (else [])."""
    items = instance.get("items") if isinstance(instance, dict) else None
    if not isinstance(items, list) or len(items) == WRITING_QUESTIONS_TOTAL:
        return []
    seen: set[int] = set()
    extra: list[str] = []
    for item in items:
        q = item.get("q") if isinstance(item, dict) else None
        if isinstance(q, int) and 1 <= q <= WRITING_QUESTIONS_TOTAL and q not in seen:
            seen.add(q)
        elif isinstance(q, int) and q in seen:
            extra.append(f"câu {q} (bị lặp)")
        else:
            extra.append(f"câu {q}" if isinstance(q, int) else "một câu không có số câu")
    missing = [str(q) for q in range(1, WRITING_QUESTIONS_TOTAL + 1) if q not in seen]
    out: list[str] = []
    if missing:
        out.append(
            f"Đề mới có {len(seen)} trên {WRITING_QUESTIONS_TOTAL} câu, còn thiếu câu "
            + ", ".join(missing)
        )
    if len(items) > WRITING_QUESTIONS_TOTAL and not missing:
        out.append(
            f"Đề có {len(items)} câu, nhiều hơn {WRITING_QUESTIONS_TOTAL}. "
            f"Câu thừa: {', '.join(extra)}"
        )
    elif extra:
        out.append(f"Câu thừa: {', '.join(extra)}")
    return out


def _plain_schema_error(err: Any, instance: object) -> tuple[str, str]:
    """(where, message) of a schema error in words the learner can read."""
    path = list(err.absolute_path)
    where = "/".join(str(p) for p in path) or "(gốc)"
    if err.validator == "minLength" and err.validator_value == 1:
        return where, "đang để trống"
    if err.validator in ("oneOf", "anyOf") and len(path) == 2 and path[0] == "items":
        items = instance.get("items") if isinstance(instance, dict) else None
        item = items[path[1]] if isinstance(items, list) and path[1] < len(items) else None
        q = item.get("q") if isinstance(item, dict) else None
        return where, f"câu {q}: dữ liệu chưa đúng dạng" if q else "dữ liệu chưa đúng dạng"
    return where, err.message


def schema_errors(instance: object, schema_name: str, report: ValidationReport) -> None:
    validator = Draft202012Validator(load_schema(schema_name))
    count_problems = (
        _question_count_problems(instance) if schema_name == "writing.schema.json" else []
    )
    report.errors.extend(count_problems)
    for err in sorted(validator.iter_errors(instance), key=lambda e: list(e.absolute_path)):
        if count_problems and list(err.absolute_path)[:1] == ["items"]:
            continue  # said once, plainly, above
        where, message = _plain_schema_error(err, instance)
        if where == "title":
            report.errors.append(f"Tên đề {message}")
        else:
            report.error(where, message)


def read_json(path: Path, report: ValidationReport) -> Any | None:
    try:
        return json.loads(path.read_text("utf-8"))
    except FileNotFoundError:
        report.error(str(path.name), "không tìm thấy file")
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        report.error(str(path.name), f"JSON không hợp lệ: {exc}")
    return None


REPLACE_RETRIES = 3  # Windows refuses os.replace while another handle has the target open


def write_json_atomic(path: Path, data: Any, *, indent: int = 2) -> None:
    """Write `data` as UTF-8 JSON so readers see the old file or the new one, never a torn mix.

    A temporary file in the same folder (unique per call, so overlapping writers do not share
    one) replaces `path`; on failure the temporary file is removed and `path` is untouched.
    """
    fd, name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    tmp = Path(name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, ensure_ascii=False, indent=indent))
        for attempt in range(REPLACE_RETRIES):
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if attempt == REPLACE_RETRIES - 1:
                    raise
                time.sleep(0.05 * (attempt + 1))
    except BaseException:
        with contextlib.suppress(OSError):
            tmp.unlink()
        raise


def safe_child(base: Path, name: str) -> Path | None:
    """Resolve `name` inside `base`; None if it escapes `base` (e.g. '../x')."""
    base_resolved = base.resolve()
    candidate = (base_resolved / name).resolve()
    if candidate == base_resolved or not candidate.is_relative_to(base_resolved):
        return None
    return candidate
