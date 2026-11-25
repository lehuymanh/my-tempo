"""Word-level Levenshtein alignment (read-aloud matching and WER). No extra libraries."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Op = Literal["correct", "substituted", "deleted", "inserted"]


@dataclass(frozen=True)
class Step:
    op: Op
    ref_index: int | None
    hyp_index: int | None


def align(ref: list[str], hyp: list[str]) -> list[Step]:
    n, m = len(ref), len(hyp)
    # dp[i][j] = edit distance between ref[:i] and hyp[:j]
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        dp[i][0] = i
    for j in range(m + 1):
        dp[0][j] = j
    for i in range(1, n + 1):
        ri = ref[i - 1]
        row, prev = dp[i], dp[i - 1]
        for j in range(1, m + 1):
            cost = 0 if ri == hyp[j - 1] else 1
            row[j] = min(prev[j - 1] + cost, prev[j] + 1, row[j - 1] + 1)
    steps: list[Step] = []
    i, j = n, m
    while i > 0 or j > 0:
        if (
            i > 0
            and j > 0
            and dp[i][j] == dp[i - 1][j - 1] + (0 if ref[i - 1] == hyp[j - 1] else 1)
        ):
            op: Op = "correct" if ref[i - 1] == hyp[j - 1] else "substituted"
            steps.append(Step(op, i - 1, j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            steps.append(Step("deleted", i - 1, None))
            i -= 1
        else:
            steps.append(Step("inserted", None, j - 1))
            j -= 1
    steps.reverse()
    return steps


def error_counts(steps: list[Step]) -> dict[str, int]:
    out = {"correct": 0, "substituted": 0, "deleted": 0, "inserted": 0}
    for s in steps:
        out[s.op] += 1
    return out


def wer(ref: list[str], hyp: list[str]) -> float:
    if not ref:
        return 0.0 if not hyp else 1.0
    c = error_counts(align(ref, hyp))
    return (c["substituted"] + c["deleted"] + c["inserted"]) / len(ref)
