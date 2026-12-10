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


def schema_errors(instance: object, schema_name: str, report: ValidationReport) -> None:
    validator = Draft202012Validator(load_schema(schema_name))
    for err in sorted(validator.iter_errors(instance), key=lambda e: list(e.absolute_path)):
        where = "/".join(str(p) for p in err.absolute_path) or "(gốc)"
        report.error(where, err.message)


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
