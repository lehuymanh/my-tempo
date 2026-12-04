"""Design tokens (docs/PLAN_UI_REDESIGN.md §3): text contrast, no stray colours, known icons."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

STATIC = Path(__file__).resolve().parents[1] / "src" / "toeic_grader" / "web" / "static"
CSS = (STATIC / "css" / "app.css").read_text("utf-8")


def _tokens() -> dict[str, str]:
    root = CSS[CSS.index(":root {") : CSS.index("}", CSS.index(":root {"))]
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;", root))


TOKENS = _tokens()


def _luminance(hex_colour: str) -> float:
    channels = [int(hex_colour[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast(fg: str, bg: str) -> float:
    a, b = sorted((_luminance(TOKENS[fg]), _luminance(TOKENS[bg])), reverse=True)
    return (a + 0.05) / (b + 0.05)


# Every text colour the stylesheet puts on a background, as (text token, background token).
TEXT_PAIRS = [
    ("color-text", "color-bg"),
    ("color-text", "color-surface"),
    ("color-text", "color-surface-muted"),
    ("color-text", "color-warning-soft"),
    ("color-text", "color-warning-soft-strong"),
    ("color-text", "color-primary-soft"),
    ("color-text-muted", "color-bg"),
    ("color-text-muted", "color-surface"),
    ("color-text-muted", "color-surface-muted"),
    ("color-text-muted", "color-primary-soft"),  # mark rows in segment blocks
    ("color-text-muted", "color-danger-soft"),
    ("color-text-muted", "color-success-soft"),
    ("color-primary", "color-surface"),
    ("color-primary", "color-bg"),
    ("color-primary", "color-primary-soft"),
    ("color-primary-hover", "color-surface"),
    ("color-on-primary", "color-primary"),
    ("color-on-primary", "color-primary-hover"),
    ("color-on-primary", "color-danger"),
    ("color-on-primary", "color-danger-fill"),
    ("color-success", "color-surface"),
    ("color-success", "color-success-soft"),
    ("color-warning", "color-surface"),
    ("color-warning", "color-warning-soft"),
    ("color-danger", "color-surface"),
    ("color-danger", "color-danger-soft"),
    ("color-on-toast", "color-toast"),
    ("color-on-toast-action", "color-toast"),
    ("color-on-exam-bar", "color-exam-bar"),
    ("color-on-exam-surround", "color-exam-surround"),  # "Thoát" and the mic pill around the frame
    ("color-on-primary", "color-text"),  # exam clock label
    # GOV.UK-based tokens (DESIGN.md)
    ("color-link", "color-surface"),
    ("color-link", "color-bg"),
    ("color-link-hover", "color-surface"),
    ("color-on-brand", "color-brand"),
    ("color-on-focus", "color-focus"),
    ("color-info", "color-info-soft"),  # blue tag
    ("color-text", "color-surface-pressed"),  # grey tag, secondary button hover
    ("color-on-primary", "color-primary-shadow"),
    # what exam screens keep (body.exam-page restores these)
    ("exam-color-text-muted", "exam-color-surface-muted"),
    ("color-on-primary", "exam-color-danger-fill"),
]


@pytest.mark.parametrize(("fg", "bg"), TEXT_PAIRS)
def test_text_contrast_at_least_4_5(fg: str, bg: str):
    assert contrast(fg, bg) >= 4.5, f"{fg} on {bg}: {contrast(fg, bg):.2f}:1"


def test_components_use_tokens_not_raw_colours():
    body = CSS[CSS.index("}", CSS.index(":root {")) + 1 :]
    raw = set(re.findall(r"#[0-9a-fA-F]{3,6}\b", body))
    # Black behind videos, the dark clock that covers a video's own clock, the mask-drawing outline.
    assert raw <= {"#000", "#111", "#ffcc00"}, raw


def test_every_icon_used_is_bundled():
    bundled = set(
        re.findall(r'^  "([\w-]+)":', (STATIC / "js" / "icons.js").read_text("utf-8"), re.M)
    )
    used: set[str] = set()
    for path in [*STATIC.glob("*.html"), *(STATIC / "js").glob("*.js")]:
        if path.name == "icons.js":
            continue
        text = path.read_text("utf-8")
        used |= set(re.findall(r'data-icon="([\w-]+)"', text))
        used |= set(re.findall(r'\bicon\("([\w-]+)"', text))
        used |= set(re.findall(r'iconName:\s*"([\w-]+)"', text))
    assert used, "no icons found: the patterns above are out of date"
    assert used <= bundled, used - bundled


def test_pages_share_the_main_navigation():
    for name in (
        "index.html",
        "marker.html",
        "review.html",
        "mic-check.html",
        "stability.html",
        "settings.html",
        "practice.html",
    ):
        html = (STATIC / name).read_text("utf-8")
        nav = re.search(r'<nav class="main-nav".*?</nav>', html, re.S)
        assert nav, name
        assert [m for m in re.findall(r">([^<>]+)</a>", nav.group(0))] == [
            "Luyện thi",
            "Luyện câu",
            "Đề thi",
            "Bài đã làm",
            "Cài đặt",
        ], name
        assert nav.group(0).count('aria-current="page"') == 1, name
