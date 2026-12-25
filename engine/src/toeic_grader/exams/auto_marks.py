"""Draft timing marks for a sample-exam video from its beeps (PLAN_NEXT_PHASES §1.2, step 5).

Sample-exam videos signal the start of each answer (and often the start of preparation) with a
short pure tone. This module finds those tones in the video's audio, keeps the most frequent tone
frequency, and fits the official 11-question schedule to them with a small dynamic programme:

- one "response" beep per question (required, may be missing),
- an optional "preparation" beep before it for the 45-second-preparation questions (Q1-4, Q11),
- an optional "document reading" beep before Q8.

Some videos (e.g. the ones recorded from a test simulator) mark both ends of every timed period
with two slightly different tones: one when a countdown starts (preparation, reading or answer)
and another when it runs out. When the beeps split into two alternating tones, the module pairs
them into periods and aligns the full schedule (with the 3-second preparations of Q5-10) to the
periods by their measured lengths instead (`fit_periods`).

The beeps fix where each countdown starts, but not where the next prompt starts: after its own
answer window a video may still show a "stop talking" notice or the teacher's sample answer in a
small frame, with her voice. `steady_start` finds the first steady exam screen from thumbnails of
the picture (read by `auto_apply.trim_prompt_starts`).

The result is a *draft* in the timing-file format; nothing is saved until the user reviews it on
the marker page. Every number here is a heuristic and is reported with a per-question note.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

import numpy as np

from toeic_grader.exams.timings import INFO_READING_S, QUESTIONS, STANDARD

SAMPLE_RATE = 16000
FRAME = 512  # 32 ms analysis window
HOP = 160  # 10 ms
TONE_BAND_HZ = (300.0, 3500.0)
MIN_TONALITY = 0.7  # share of frame energy within +-1 bin of the peak (pure tone ~0.95)
MIN_LEVEL_DBFS = -50.0
MIN_BEEP_S = 0.1
MAX_BEEP_S = 2.0
FREQ_CLUSTER_HZ = 50.0
MIN_CLUSTER_EVENTS = 4
LONG_PREP_S = 30  # questions with at least this much preparation may have a preparation beep
EDGE_S = 0.05  # cut prompts this far before a beep / start countdowns this far after one

# Dynamic-programme scores (unitless; only their relative size matters).
RESP_MATCH = 2.0
CUE_MATCH = 1.0
SKIP_EVENT = -0.3
MISSING_RESPONSE = -2.5
BAD_GAP = -3.0
PERIOD_MATCH = 1.0
SPEECH_HINT = 0.3  # answers often hold a sample answer, countdowns are quiet

# Two-tone videos: the second tone must be common and must alternate with the first.
TWO_TONE_MIN_SHARE = 0.25
TWO_TONE_MIN_ALTERNATION = 0.8

# Prompt starts from the picture (grey thumbnails, 0-255). Measured on two sample-exam videos:
# cuts between screens change the mean level by 7-64, a "stop talking" notice lasts 0.6-1.8 s,
# and a sample answer shown in a small frame differs from the exam screen's top band by ~105
# (the exam's own screens by less than 5).
SCENE_CUT = 6.0
LAYOUT_TOL = 20.0
LAYOUT_BAND = 0.14  # top share of the picture: the exam's title bar
STEADY_S = 2.5


@dataclass(frozen=True)
class ToneEvent:
    start: float
    end: float
    freq_hz: float
    tonality: float

    @property
    def duration(self) -> float:
        return self.end - self.start


@dataclass
class MarkSuggestion:
    """Draft items (timing-file shape, only for questions that were found) plus a report."""

    items: list[dict[str, Any]] = field(default_factory=list)
    beep_hz: float | None = None
    end_beep_hz: float | None = None  # set when the video also beeps when a countdown ends
    beeps_found: int = 0
    notes: dict[int, list[str]] = field(default_factory=dict)
    missing: list[int] = field(default_factory=list)
    message: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "items": self.items,
            "beep_hz": self.beep_hz,
            "end_beep_hz": self.end_beep_hz,
            "beeps_found": self.beeps_found,
            "notes": {str(q): n for q, n in sorted(self.notes.items())},
            "missing": self.missing,
            "message": self.message,
        }


def _frame_features(x: np.ndarray, sr: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per 10 ms frame: level (dBFS), peak frequency (Hz) and tonality (0-1), computed in chunks."""
    n_frames = max(0, 1 + (len(x) - FRAME) // HOP)
    level = np.full(n_frames, -120.0, dtype=np.float32)
    peak = np.zeros(n_frames, dtype=np.float32)
    tonal = np.zeros(n_frames, dtype=np.float32)
    if n_frames == 0:
        return level, peak, tonal
    window = np.hanning(FRAME).astype(np.float32)
    freqs = np.fft.rfftfreq(FRAME, 1.0 / sr)
    band = np.flatnonzero((freqs >= TONE_BAND_HZ[0]) & (freqs <= TONE_BAND_HZ[1]))
    low_cut = int(np.searchsorted(freqs, 60.0))
    chunk = 8192
    for c0 in range(0, n_frames, chunk):
        idx = np.arange(c0, min(n_frames, c0 + chunk))
        frames = np.lib.stride_tricks.sliding_window_view(x, FRAME)[idx * HOP]
        rms = np.sqrt(np.mean(frames.astype(np.float64) ** 2, axis=1))
        level[idx] = 20 * np.log10(np.maximum(rms, 1e-9))
        power = np.abs(np.fft.rfft(frames * window, axis=1)) ** 2
        k = band[np.argmax(power[:, band], axis=1)]
        rows = np.arange(len(idx))
        near = (
            power[rows, k] + power[rows, k - 1] + power[rows, np.minimum(k + 1, power.shape[1] - 1)]
        )
        total = power[:, low_cut:].sum(axis=1) + 1e-12
        peak[idx] = freqs[k]
        tonal[idx] = near / total
    return level, peak, tonal


def detect_tones(
    x: np.ndarray,
    sr: int = SAMPLE_RATE,
    features: tuple[np.ndarray, np.ndarray, np.ndarray] | None = None,
) -> list[ToneEvent]:
    """Short steady pure tones (0.1-2 s, 300-3500 Hz) in a mono signal."""
    level, peak, tonal = features if features is not None else _frame_features(x, sr)
    is_tone = (tonal >= MIN_TONALITY) & (level >= MIN_LEVEL_DBFS)
    events: list[ToneEvent] = []
    bin_hz = sr / FRAME
    i, n = 0, len(is_tone)
    while i < n:
        if not is_tone[i]:
            i += 1
            continue
        members = [i]
        gap = 0
        j = i + 1
        while j < n and gap <= 2:
            if is_tone[j] and abs(peak[j] - np.median(peak[members])) <= 1.5 * bin_hz:
                members.append(j)
                gap = 0
            else:
                gap += 1
            j += 1
        start = members[0] * HOP / sr
        end = (members[-1] * HOP + FRAME) / sr
        if MIN_BEEP_S <= end - start <= MAX_BEEP_S:
            events.append(
                ToneEvent(
                    round(start, 3),
                    round(end, 3),
                    float(np.median(peak[members])),
                    float(np.mean(tonal[members])),
                )
            )
        i = members[-1] + 1
    return events


def dominant_beeps(events: list[ToneEvent]) -> tuple[float | None, list[ToneEvent]]:
    """The tone frequency used most often (the exam beep) and its events in time order."""
    best: list[ToneEvent] = []
    best_hz: float | None = None
    for ev in events:
        group = [e for e in events if abs(e.freq_hz - ev.freq_hz) <= FREQ_CLUSTER_HZ]
        better = len(group) > len(best) or (
            len(group) == len(best)
            and best
            and np.mean([e.tonality for e in group]) > np.mean([e.tonality for e in best])
        )
        if better:
            best = group
            best_hz = float(np.median([e.freq_hz for e in group]))
    return best_hz, sorted(best, key=lambda e: e.start)


@dataclass(frozen=True)
class _Label:
    kind: str  # "resp" | "prep" | "read"
    q: int

    @property
    def optional(self) -> bool:
        return self.kind != "resp"


def _labels() -> list[_Label]:
    out: list[_Label] = []
    for q in QUESTIONS:
        if q == 8:
            out.append(_Label("read", q))
        if STANDARD[q].prep_s >= LONG_PREP_S:
            out.append(_Label("prep", q))
        out.append(_Label("resp", q))
    return out


def _activity_run_after(ev: ToneEvent, active: np.ndarray) -> float:
    """Seconds after a beep during which the soundtrack keeps the same state (talking or quiet).

    A video's own answer window is either a sample answer or quiet, and it lasts about the
    question's response time; this length helps tell which question a beep belongs to.
    """
    f0 = int((ev.end + 0.2) * 100)
    if f0 >= len(active):
        return 0.0
    state = active[f0]
    changes = np.flatnonzero(active[f0:] != state)
    run = changes[0] if len(changes) else len(active) - f0
    return min(120.0, run / 100.0)


def _window_fit(run_s: float, resp_s: float) -> float:
    """1.0 when the run after the beep matches the response time, falling to 0 at +-50 %."""
    return max(0.0, 1.0 - abs(run_s - resp_s) / (0.5 * resp_s))


def _strength(ev: ToneEvent, typical_s: float) -> float:
    tone = min(1.0, max(0.0, (ev.tonality - MIN_TONALITY) / (1.0 - MIN_TONALITY)))
    close = abs(ev.duration - typical_s) <= 0.5 * typical_s
    return tone * (1.0 if close else 0.5)


def _gap_score(prev: _Label, prev_ev: ToneEvent, cur: _Label, cur_ev: ToneEvent) -> float:
    """Score of placing `cur` on `cur_ev` right after `prev` on `prev_ev`."""
    gap = cur_ev.start - prev_ev.end
    if prev.kind == "resp":
        resp_s = float(STANDARD[prev.q].resp_s)
        min_gap = max(5.0, 0.3 * resp_s)
        if gap < min_gap:
            return BAD_GAP
        if gap >= resp_s - 1.5:
            return 0.0
        # Smooth preference toward the standard response window for short sample answers.
        span = max(1.0, (resp_s - 1.5) - min_gap)
        return -0.5 * (1.0 - min(1.0, (gap - min_gap) / span))
    if prev.kind == "prep":
        if cur.kind != "resp" or cur.q != prev.q:
            return BAD_GAP
        target = STANDARD[prev.q].prep_s
        if not 1.5 <= gap <= target + 3.0:
            return BAD_GAP
        return 1.0 + 0.5 * (1.0 - min(1.0, abs(gap - target) / target))
    # prev.kind == "read" (Q8): the question and its 3 s preparation follow the reading time.
    if cur.kind != "resp" or cur.q != 8:
        return BAD_GAP
    return 0.5 if INFO_READING_S - 15 <= gap <= INFO_READING_S + 90 else -1.0


def fit_schedule(
    beeps: list[ToneEvent], runs: list[float] | None = None
) -> dict[_Label, ToneEvent]:
    """Assign beeps to schedule labels, maximising the total score (Viterbi-style DP).

    State = (index of the last label decided, index of the last beep used or -1). Labels are
    decided in order; an optional label may be skipped for free, a missing response costs
    MISSING_RESPONSE, and every beep left unassigned costs SKIP_EVENT.
    """
    labels = _labels()
    n = len(beeps)
    if n == 0:
        return {}
    typical = float(np.median([b.duration for b in beeps]))
    neg = -1e18
    # best[j][i+1]: best score after deciding labels[:j+1] with last used beep i (i = -1 -> 0).
    best = [[neg] * (n + 1) for _ in labels]
    back: list[list[tuple[int, int, bool] | None]] = [[None] * (n + 1) for _ in labels]
    # last_label[j][i+1]: index of the last *assigned* label on that path (for gap scoring).
    last_label = [[-1] * (n + 1) for _ in labels]

    def match_score(label: _Label, k: int) -> float:
        ev = beeps[k]
        if label.kind != "resp":
            return CUE_MATCH + _strength(ev, typical)
        fit = _window_fit(runs[k], STANDARD[label.q].resp_s) if runs is not None else 0.0
        return RESP_MATCH + _strength(ev, typical) + fit

    for j, label in enumerate(labels):
        prev_states = (
            [(0.0, -1, -1)]
            if j == 0
            else [
                (best[j - 1][i + 1], i, last_label[j - 1][i + 1])
                for i in range(-1, n)
                if best[j - 1][i + 1] > neg
            ]
        )
        for prev_score, i, li in prev_states:
            # Skip this label.
            skip = prev_score + (MISSING_RESPONSE if not label.optional else 0.0)
            if skip > best[j][i + 1]:
                best[j][i + 1] = skip
                back[j][i + 1] = (i, i, False)
                last_label[j][i + 1] = li
            # Assign it to a later beep.
            for k in range(i + 1, n):
                score = prev_score + match_score(label, k) + SKIP_EVENT * (k - i - 1)
                if li >= 0:
                    score += _gap_score(labels[li], beeps[i], label, beeps[k])
                if score > best[j][k + 1]:
                    best[j][k + 1] = score
                    back[j][k + 1] = (i, k, True)
                    last_label[j][k + 1] = j
    last = len(labels) - 1
    end_i = max(range(-1, n), key=lambda i: best[last][i + 1] + SKIP_EVENT * (n - 1 - i))
    out: dict[_Label, ToneEvent] = {}
    i = end_i
    for j in range(last, -1, -1):
        step = back[j][i + 1]
        if step is None:
            break
        prev_i, used, assigned = step
        if assigned:
            out[labels[j]] = beeps[used]
        i = prev_i
    return out


def split_start_end(
    beeps: list[ToneEvent], sr: int = SAMPLE_RATE
) -> tuple[list[ToneEvent], list[ToneEvent]] | None:
    """(start tones, end tones) when the beeps are two alternating tones, else None.

    The two most common FFT bins among the beeps are the candidates. The second must be common
    (a quarter of the beeps) and the two must alternate in time (start, end, start, end ...), so
    a single tone that flickers between two bins (about 50 % alternation) is not split. The tone
    heard first is taken as the start tone. Beeps on any other bin are dropped as noise.
    """
    bin_hz = sr / FRAME
    groups: dict[int, list[ToneEvent]] = {}
    for b in beeps:
        groups.setdefault(round(b.freq_hz / bin_hz), []).append(b)
    if len(groups) < 2:
        return None
    first, second = sorted(groups.values(), key=len, reverse=True)[:2]
    if len(second) < max(MIN_CLUSTER_EVENTS, TWO_TONE_MIN_SHARE * len(beeps)):
        return None
    seq = sorted(first + second, key=lambda e: e.start)
    in_first = {id(e) for e in first}
    switches = sum((id(a) in in_first) != (id(b) in in_first) for a, b in pairwise(seq))
    if switches < TWO_TONE_MIN_ALTERNATION * (len(seq) - 1):
        return None
    starts, ends = (first, second) if id(seq[0]) in in_first else (second, first)
    return sorted(starts, key=lambda e: e.start), sorted(ends, key=lambda e: e.start)


@dataclass(frozen=True)
class Period:
    """A countdown in the video: its start tone and, when heard, its end tone."""

    start: ToneEvent
    end: ToneEvent | None

    @property
    def length(self) -> float | None:
        return None if self.end is None else self.end.start - self.start.end


def make_periods(starts: list[ToneEvent], ends: list[ToneEvent]) -> list[Period]:
    """Pair each start tone with the first end tone before the next start tone."""
    out: list[Period] = []
    for k, s in enumerate(starts):
        limit = starts[k + 1].start if k + 1 < len(starts) else float("inf")
        end = next((e for e in ends if s.end < e.start < limit), None)
        out.append(Period(s, end))
    return out


def _period_labels() -> list[_Label]:
    """Every countdown of the test in order, including the 3 s preparations of Q5-10."""
    out: list[_Label] = []
    for q in QUESTIONS:
        if q == 8:
            out.append(_Label("read", q))
        if STANDARD[q].prep_s > 0:
            out.append(_Label("prep", q))
        out.append(_Label("resp", q))
    return out


def _expected_s(label: _Label) -> float:
    if label.kind == "read":
        return float(INFO_READING_S)
    spec = STANDARD[label.q]
    return float(spec.prep_s if label.kind == "prep" else spec.resp_s)


def _length_fit(length: float | None, expected: float) -> float:
    """1.0 for the expected length, falling to 0 at +-50 % (at least +-3 s); 0 if unknown."""
    if length is None:
        return 0.0
    return max(0.0, 1.0 - abs(length - expected) / max(3.0, 0.5 * expected))


def fit_periods(periods: list[Period], speech: list[float] | None = None) -> dict[_Label, Period]:
    """Align the ordered countdown labels to the ordered periods (edit-distance DP).

    Matching scores PERIOD_MATCH plus how well the period's length fits the label (and a small
    hint from speech: answer windows often hold a sample answer, countdowns are quiet). Skipping
    a period costs SKIP_EVENT, skipping a response costs MISSING_RESPONSE, and skipping a
    preparation or reading label is free (many videos have no tone for them).
    """
    labels = _period_labels()
    n_l, n_p = len(labels), len(periods)
    neg = -1e18
    best = [[neg] * (n_p + 1) for _ in range(n_l + 1)]
    back: list[list[str | None]] = [[None] * (n_p + 1) for _ in range(n_l + 1)]
    best[0][0] = 0.0

    def match(j: int, i: int) -> float:
        label = labels[j]
        score = PERIOD_MATCH + _length_fit(periods[i].length, _expected_s(label))
        if speech is not None:
            share = speech[i]
            score += SPEECH_HINT * (share if label.kind == "resp" else 1.0 - share)
        return score

    for j in range(n_l + 1):
        for i in range(n_p + 1):
            cur = best[j][i]
            if cur <= neg:
                continue
            if j < n_l:
                cost = MISSING_RESPONSE if labels[j].kind == "resp" else 0.0
                if cur + cost > best[j + 1][i]:
                    best[j + 1][i], back[j + 1][i] = cur + cost, "skip_label"
            if i < n_p and cur + SKIP_EVENT > best[j][i + 1]:
                best[j][i + 1], back[j][i + 1] = cur + SKIP_EVENT, "skip_period"
            if j < n_l and i < n_p:
                score = cur + match(j, i)
                if score > best[j + 1][i + 1]:
                    best[j + 1][i + 1], back[j + 1][i + 1] = score, "match"
    out: dict[_Label, Period] = {}
    j, i = n_l, n_p
    while j > 0 or i > 0:
        step = back[j][i]
        if step == "match":
            out[labels[j - 1]] = periods[i - 1]
            j, i = j - 1, i - 1
        elif step == "skip_label":
            j -= 1
        else:
            i -= 1
    return out


def steady_start(samples: list[tuple[float, np.ndarray]], ref: np.ndarray) -> float | None:
    """When the prompt really starts: the first scene that has the exam's layout and lasts at
    least STEADY_S, or the last scene (it runs into the countdown screen `ref`).

    `samples` are (time, grey thumbnail) pairs in time order, from the draft start to the
    countdown. A scene ends where the picture changes by more than SCENE_CUT; it has the exam's
    layout when its top band matches `ref` in every sample. None when there are no samples.
    """
    band = max(1, round(LAYOUT_BAND * ref.shape[0]))
    scenes: list[list[Any]] = []  # [start, same_layout]
    prev: np.ndarray | None = None
    for t, g in samples:
        same = float(np.abs(g[:band] - ref[:band]).mean()) <= LAYOUT_TOL
        if prev is None or float(np.abs(g - prev).mean()) > SCENE_CUT:
            scenes.append([t, same])
        else:
            scenes[-1][1] = scenes[-1][1] and same
        prev = g
    for k, (start, same) in enumerate(scenes):
        last = k == len(scenes) - 1
        if same and (last or scenes[k + 1][0] - start >= STEADY_S):
            return float(start)
    return None


def _sample_answer_bounds(
    level: np.ndarray,
    start: float,
    upper_bound: float,
    speech_db: float,
    *,
    has_next: bool,
) -> tuple[float, float]:
    """Find (answer_end, next_start) in [start, upper_bound] when resp.end is None.

    When a sustained silence (>= 0.8 s) separates earlier speech from the next prompt's speech
    (>= 1.0 s), cut the sample answer at the silence start and begin the next prompt after it.
    Otherwise trim trailing silence back from upper_bound.
    """
    if upper_bound <= start:
        return start, start
    a, b = round(start * 100), round(upper_bound * 100)
    seg = level[a:b]
    if len(seg) == 0:
        return upper_bound, upper_bound
    active = seg > speech_db
    if has_next and float(np.mean(active)) > 0.3:
        min_gap = 80
        min_prompt = 100
        min_answer = 300
        best_gap: tuple[int, int] | None = None
        i = min(min_answer, len(active))
        n = len(active)
        while i < n:
            if active[i]:
                i += 1
                continue
            j = i
            while j < n and not active[j]:
                j += 1
            if j - i >= min_gap and int(np.sum(active[j:])) >= min_prompt:
                best_gap = (i, j)
            i = j
        if best_gap is not None:
            g_start, g_end = best_gap
            return round(start + g_start / 100.0, 2), round(start + g_end / 100.0, 2)
    voiced = np.flatnonzero(active)
    if len(voiced) == 0:
        return upper_bound, upper_bound
    end = min(upper_bound, start + (int(voiced[-1]) + 1) / 100.0 + 0.1)
    return round(max(start, end), 2), round(upper_bound, 2)


def _speech_share(level: np.ndarray, start: float, end: float, threshold_db: float) -> float:
    a, b = int(start * 100), int(end * 100)
    seg = level[a:b]
    return float(np.mean(seg > threshold_db)) if len(seg) else 0.0


def suggest_marks(audio: np.ndarray, sr: int = SAMPLE_RATE) -> MarkSuggestion:
    """Draft timing items for the 11 questions from a whole video's 16 kHz mono audio."""
    result = MarkSuggestion()
    features = _frame_features(audio, sr)
    level = features[0]
    # "Something is said here": 15 dB above the quietest tenth of the soundtrack.
    speech_db = max(-55.0, float(np.percentile(level, 10)) + 15.0) if len(level) else -40.0
    talking = level > speech_db
    smooth = np.convolve(talking.astype(np.float32), np.ones(100) / 100, mode="same") > 0.5
    events = detect_tones(audio, sr, features)
    beep_hz, beeps = dominant_beeps(events)
    result.beep_hz = round(beep_hz) if beep_hz else None
    result.beeps_found = len(beeps)
    if len(beeps) < MIN_CLUSTER_EVENTS:
        result.message = (
            "Không tìm thấy tiếng bíp đủ rõ trong video, nên không gợi ý được chỗ bắt đầu câu. "
            "Bạn đánh dấu tay như bình thường."
        )
        result.missing = list(QUESTIONS)
        return result

    duration = len(audio) / sr
    by_q: dict[int, dict[str, Period]] = {}
    # A second tone close to the main one (within 12 %) may be the "time is up" tone.
    near = [e for e in events if abs(e.freq_hz - beep_hz) <= 0.12 * beep_hz]
    two_tone = split_start_end(near, sr)
    if two_tone is not None:
        starts, ends = two_tone
        result.beep_hz = round(float(np.median([e.freq_hz for e in starts])))
        result.end_beep_hz = round(float(np.median([e.freq_hz for e in ends])))
        periods = make_periods(starts, ends)
        speech = [
            _speech_share(
                level,
                p.start.end,
                p.end.start if p.end is not None else p.start.end + 3.0,
                speech_db,
            )
            for p in periods
        ]
        for label, period in fit_periods(periods, speech).items():
            by_q.setdefault(label.q, {})[label.kind] = period
    else:
        assigned = fit_schedule(beeps, [_activity_run_after(b, smooth) for b in beeps])
        for label, ev in assigned.items():
            by_q.setdefault(label.q, {})[label.kind] = Period(ev, None)

    prompt_start = 0.0
    for q in QUESTIONS:
        spec = STANDARD[q]
        found = by_q.get(q, {})
        resp = found.get("resp")
        notes = result.notes.setdefault(q, [])
        if resp is None:
            result.missing.append(q)
            notes.append("không thấy tiếng bíp bắt đầu trả lời; đánh dấu tay")
            continue
        cut_before_beep = round(resp.start.start - EDGE_S, 2)
        play_end = (
            cut_before_beep if cut_before_beep > prompt_start else round(prompt_start + 0.5, 2)
        )
        item: dict[str, Any] = {
            "q": q,
            "task": spec.task,
            "play": [[round(prompt_start, 2), play_end]],
            "prep_s": spec.prep_s,
            "resp_s": spec.resp_s,
        }
        prep = found.get("prep")
        if prep is not None:
            item["prep_video_start"] = round(prep.start.end + EDGE_S, 2)
            if prep.end is not None:
                # Stop the prompt at the "time is up" tone: the few quiet seconds before the
                # answer beep are not preparation (the app plays its own beep there).
                play_end = round(min(play_end, max(prompt_start + 0.5, prep.end.end + EDGE_S)), 2)
                item["play"] = [[round(prompt_start, 2), play_end]]
            shown = prep.length if prep.length is not None else resp.start.start - prep.start.end
            notes.append(f"đồng hồ chuẩn bị trong video: {shown:.0f} s")
        elif spec.prep_s >= LONG_PREP_S:
            notes.append(
                "không thấy tiếng bíp bắt đầu chuẩn bị; nếu video có đồng hồ chuẩn bị, bấm P"
            )
        read = found.get("read")
        if read is not None:
            mark = round(read.start.end + EDGE_S, 2)
            read_end = round(read.end.start, 2) if read.end is not None else mark + INFO_READING_S
            # The reading countdown and the preparation countdown must be in different segments.
            item["play"] = [
                [round(prompt_start, 2), read_end],
                [read_end, play_end],
            ]
            if item["play"][0][1] >= play_end - 0.5:
                item["play"] = [[round(prompt_start, 2), play_end]]
            item["reading_video_start"] = mark
            notes.append("đã thấy tiếng bíp bắt đầu đọc tài liệu")
        if resp.end is not None:
            # The video says when its answer window ends: the next prompt starts after that tone.
            answer_end, next_start = resp.end.start, resp.end.end
            if abs(resp.length - spec.resp_s) > 2.0:
                notes.append(
                    f"cửa sổ trả lời trong video dài {resp.length:.0f} s (chuẩn {spec.resp_s} s)"
                )
            answer_end, next_start = min(duration, answer_end), min(duration, next_start)
        else:
            upper_bound = min(duration, resp.start.end + spec.resp_s)
            next_starts = [
                p.start.start
                for q_next in QUESTIONS
                if q_next > q
                for p in by_q.get(q_next, {}).values()
            ]
            if next_starts:
                upper_bound = min(upper_bound, max(resp.start.end, min(next_starts) - EDGE_S))
            answer_end, next_start = _sample_answer_bounds(
                level,
                resp.start.end,
                upper_bound,
                speech_db,
                has_next=bool(next_starts),
            )
            if answer_end < resp.start.end + spec.resp_s - 2.0:
                notes.append(
                    f"cửa sổ trả lời ngắn hơn chuẩn: {answer_end - resp.start.end:.0f} s "
                    f"(chuẩn {spec.resp_s} s)"
                )
        if (
            answer_end > resp.start.end
            and _speech_share(level, resp.start.end, answer_end, speech_db) > 0.3
        ):
            sa_start = round(max(resp.start.end, play_end), 2)
            sa_end = round(min(answer_end, next_start), 2)
            if sa_end > sa_start:
                item["sample_answer"] = [[sa_start, sa_end]]
                notes.append("cửa sổ trả lời trong video có tiếng nói, đánh dấu là trả lời mẫu")
        result.items.append(item)
        prompt_start = max(next_start, answer_end)
    for q in result.missing:
        # With a beep missing, a neighbour may have taken its place (e.g. Q5 and Q6 both answer
        # for 15 s, so their beeps look alike).
        for nb in (q - 1, q + 1):
            if nb in result.notes and nb not in result.missing:
                result.notes[nb].append(
                    f"câu {q} thiếu tiếng bíp; kiểm tra chỗ bắt đầu câu này có lệch sang câu {q} không"
                )
    if result.missing:
        result.message = (
            f"Gợi ý được {len(result.items)}/11 câu. Câu "
            + ", ".join(str(q) for q in result.missing)
            + " cần đánh dấu tay."
        )
    return result
