"""Raw total (0-41) -> provisional 0-200 range (SPEC 12, decision A of PLAN_PHASE_3 §7).

ETS publishes no conversion table, so this is a placeholder: linear, shown as a range at least
+-15 wide (wider than the ETS test's own ~11-point standard error), widened by 10 more when the
grader was unsure about several questions. Replace `estimate` once real scores allow isotonic
calibration (SPEC 12). The model never computes this (SPEC 14.3).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

RAW_MAX = 41  # 4 x 3 (Q1-2, two criteria each) + 8 x 3 (Q3-10) + 5 (Q11)
HALF_WIDTH = 15
UNSURE_EXTRA = 10
UNSURE_ITEMS = 3  # low-confidence or needs-review items before the range is widened
LABEL = "Ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS."

# TOEIC Speaking proficiency levels and their scale-score ranges, from "TOEIC Speaking and
# Writing Score Descriptors" (ETS, 2024-10-01):
# https://www.ets.org/pdfs/toeic/toeic-speaking-writing-score-descriptors.pdf
ETS_LEVELS: tuple[tuple[int, int, int], ...] = (
    (1, 0, 30),
    (2, 40, 50),
    (3, 60, 70),
    (4, 80, 100),
    (5, 110, 120),
    (6, 130, 150),
    (7, 160, 180),
    (8, 190, 200),
)


@dataclass(frozen=True)
class ScaledEstimate:
    raw_total: int
    midpoint: int  # rounded to 10, like real TOEIC scores
    low: int
    high: int
    level_low: int
    level_high: int
    widened: bool

    def as_dict(self) -> dict[str, object]:
        return {
            "raw_total": self.raw_total,
            "raw_max": RAW_MAX,
            "scaled_midpoint": self.midpoint,
            "scaled_range": [self.low, self.high],
            "ets_levels": [self.level_low, self.level_high],
            "widened_for_uncertainty": self.widened,
            "label": LABEL,
        }

    def text(self) -> str:
        levels = (
            f"cấp {self.level_low}"
            if self.level_low == self.level_high
            else f"cấp {self.level_low}–{self.level_high}"
        )
        return f"{self.low}–{self.high} ({levels} ETS). {LABEL}"


def ets_level(score: int) -> int:
    """ETS level of a scale score; scores between two printed ranges go to the lower level."""
    level = 1
    for lvl, low, _high in ETS_LEVELS:
        if score >= low:
            level = lvl
    return level


def estimate(raw_total: int, unsure_items: int = 0) -> ScaledEstimate:
    if not 0 <= raw_total <= RAW_MAX:
        raise ValueError(f"raw total {raw_total} outside 0-{RAW_MAX}")
    exact = raw_total / RAW_MAX * 200
    widened = unsure_items >= UNSURE_ITEMS
    half = HALF_WIDTH + (UNSURE_EXTRA if widened else 0)
    low = max(0, math.floor((exact - half) / 10) * 10)
    high = min(200, math.ceil((exact + half) / 10) * 10)
    midpoint = int(round(exact / 10) * 10)
    return ScaledEstimate(
        raw_total=raw_total,
        midpoint=midpoint,
        low=low,
        high=high,
        level_low=ets_level(low),
        level_high=ets_level(high),
        widened=widened,
    )
