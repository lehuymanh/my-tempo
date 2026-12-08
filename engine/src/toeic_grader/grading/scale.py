"""Raw total (0-41) -> provisional 0-200 range (SPEC 12, decision A of PLAN_PHASE_3 §7).

What ETS publishes (checked 2026-12-08 against the TOEIC Speaking and Writing Score User Guide,
ETS 2025, https://www.ets.org/content/dam/ets-org/pdfs/toeic/toeic-speaking-writing-score-user-guide.pdf):
- Speaking Q1-10 are rated 0-3 and Q11 0-5; Writing Q1-5 0-3, Q6-7 0-4, Q8 0-5 (p. 8). Q1-2 are
  rated on pronunciation and on intonation and stress, counted here as two criteria each (the
  guide lists both; whether ETS sums them is not published).
- Each test is reported 0-200 in steps of 10, with no combined score (p. 9).
- No conversion table, formula or task weights are published. The guide says "weighted raw
  score totals" are converted to scale scores (p. 7) and that higher-level tasks "contribute
  more to the overall score" (p. 9), so this unweighted linear sum is only a rough guide.
- Standard error of measurement: about 11 points for Speaking and 15 for Writing (p. 17).

The learner chose to keep this placeholder (2026-12-08): linear, shown as a range 20 points wide
around the midpoint (about the Speaking SEM; narrower than the Writing SEM). Replace `estimate`
once real scores allow isotonic calibration (SPEC 12). The model never computes this (SPEC 14.3).
"""

from __future__ import annotations

from dataclasses import dataclass

RAW_MAX = 41  # 4 x 3 (Q1-2, two criteria each) + 8 x 3 (Q3-10) + 5 (Q11)
WIDTH = 20
LABEL = (
    "Ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS "
    "(ETS quy đổi có trọng số, câu khó tính nhiều hơn, và không công bố bảng quy đổi)."
)
PRACTICE_LABEL = "Bài luyện một phần đề: chỉ có điểm từng câu, không quy đổi sang thang 0–200."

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
    raw_max: int = RAW_MAX

    def as_dict(self) -> dict[str, object]:
        return {
            "raw_total": self.raw_total,
            "raw_max": self.raw_max,
            "scaled_midpoint": self.midpoint,
            "scaled_range": [self.low, self.high],
            "ets_levels": [self.level_low, self.level_high],
            "label": LABEL,
        }

    def text(self) -> str:
        levels = (
            f"cấp {self.level_low}"
            if self.level_low == self.level_high
            else f"cấp {self.level_low}–{self.level_high}"
        )
        return f"{self.low}–{self.high} ({levels} ETS). {LABEL}"


def practice(raw_total: int, raw_max: int) -> dict[str, object]:
    """Score of a practice session that is not a whole test: a 0-200 range only means something
    for a whole test (PLAN_0_7_PRACTICE §5.4), so there is none."""
    return {
        "raw_total": raw_total,
        "raw_max": raw_max,
        "scaled_midpoint": None,
        "scaled_range": None,
        "ets_levels": None,
        "label": PRACTICE_LABEL,
    }


def practice_text(raw_total: int, raw_max: int) -> str:
    return f"{raw_total}/{raw_max} điểm thô. {PRACTICE_LABEL}"


def ets_level(score: int) -> int:
    """ETS level of a scale score; scores between two printed ranges go to the lower level."""
    level = 1
    for lvl, low, _high in ETS_LEVELS:
        if score >= low:
            level = lvl
    return level


def estimate(raw_total: int, raw_max: int = RAW_MAX) -> ScaledEstimate:
    """`raw_max` 28 gives the Writing range (decision C of PLAN_WRITING: same placeholder)."""
    if not 0 <= raw_total <= raw_max:
        raise ValueError(f"raw total {raw_total} outside 0-{raw_max}")
    exact = raw_total / raw_max * 200
    midpoint = int(round(exact / 10) * 10)
    low = max(0, min(midpoint - WIDTH // 2, 200 - WIDTH))  # stays 20 wide at both ends
    high = low + WIDTH
    return ScaledEstimate(
        raw_total=raw_total,
        midpoint=midpoint,
        low=low,
        high=high,
        level_low=ets_level(low),
        level_high=ets_level(high),
        raw_max=raw_max,
    )
