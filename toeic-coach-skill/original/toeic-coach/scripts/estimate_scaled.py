#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ước tính điểm TOEIC KHÔNG CHÍNH THỨC — unofficial TOEIC score estimator.

Speaking / Writing: turn the coach's task scores into an estimated 0-200 range.
  python3 estimate_scaled.py writing  --q15 2.4 --q67 3 --q8 3 [--target 150] [--offset 0] [--json]
  python3 estimate_scaled.py speaking --q12 2.3 --q34 2.5 --q57 2.6 --q810 2.4 --q11 3 [--target 160]
    Each value is the AVERAGE rating of that group (a single number, or a comma list such as 3,2,3,3,2).
    q12 = the four ratings of Q1-2 (pronunciation + intonation/stress, each 0-3); q15 = Q1-5 (0-3 each);
    q67 = Q6-7 (0-4 each); q34 / q57 / q810 = Q3-4 / Q5-7 / Q8-10 (0-3 each); q8 (0-5); q11 (0-5).
    Omit a group (or pass ?) when it was not graded; the range widens and, for Speaking without q12, the
    result is reported as a CEILING (no pronunciation evidence). Below 60% of the (average) weight graded,
    no number is published: the banner line says "chưa đủ dữ liệu" and lists what to grade next.
  --offset N   calibration: add N points (learner's average real-minus-estimate from the Learner Card).

Listening / Reading: convert the raw count (0-100) of a FULL section.
  python3 estimate_scaled.py listening --raw 78 [--table "100:495 99:495 ..."]
  python3 estimate_scaled.py reading   --raw 71 [--table "..."]
    --table = the conversion table printed in the learner's own official ETS book (raw:scaled pairs,
    ranges like 96-100:490-495 allowed) -> exact result. Without it: a rough curve, +/-30, unofficial.
    Also prints the section's CEFR and the raw score that reaches the next CEFR minimum.

Total L&R from two section scores (card values, official results or today's estimates):
  python3 estimate_scaled.py total --listening-score 400 --reading-score 355 [--target 750]
    Total = Listening + Reading; the range combines the two +/-30 margins in quadrature (about +/-45).
    CEFR is reported per section (ETS minimums), not for the total.

Why a script: ETS publishes no per-question weights and no conversion table for live tests; its public
explanation says only that the ratings are summed and converted to a 0-200 scale. So two weighting
scenarios are computed and each is mapped to 0-200 by interpolating a ladder of profile anchors built from
ETS's proficiency descriptors (see references/ets-reference.md). The output is a range, never a promise.
"""
import argparse
import json
import math
import re
import sys

# --------------------------------------------------------------------------------------------------
# Speaking / Writing models
# groups: key -> (Vietnamese label, max rating, number of ratings in the group)
# scenarios: name -> weight applied to the group's AVERAGE rating
# ladder: (scaled score, average rating per group) anchors derived from the ETS descriptors / target profiles
# --------------------------------------------------------------------------------------------------
MODELS = {
    "writing": {
        "label": "Writing",
        "groups": {
            "q15": ("Q1–5 (mô tả tranh)", 3, 5),
            "q67": ("Q6–7 (email)", 4, 2),
            "q8": ("Q8 (bài luận)", 5, 1),
        },
        "scenarios": {
            "tổng điểm thô": {"q15": 5, "q67": 2, "q8": 1},
            "trọng số 1:2:3": {"q15": 1, "q67": 2, "q8": 3},
        },
        "ladder": [
            (200, dict(q15=3.0, q67=4.0, q8=5.0)),
            (190, dict(q15=3.0, q67=4.0, q8=4.5)),
            (175, dict(q15=2.9, q67=3.9, q8=4.0)),
            (155, dict(q15=2.8, q67=4.0, q8=3.5)),
            (120, dict(q15=2.5, q67=3.0, q8=2.5)),
            (95, dict(q15=2.0, q67=2.5, q8=2.0)),
            (75, dict(q15=2.0, q67=2.0, q8=1.5)),
            (55, dict(q15=1.5, q67=1.5, q8=1.0)),
            (35, dict(q15=1.0, q67=1.0, q8=1.0)),
            (0, dict(q15=0.0, q67=0.0, q8=0.0)),
        ],
        "cefr": [(30, "A1"), (70, "A2"), (120, "B1"), (150, "B2"), (180, "C1")],
    },
    "speaking": {
        "label": "Speaking",
        "groups": {
            "q12": ("Q1–2 (đọc to: phát âm, ngữ điệu)", 3, 4),
            "q34": ("Q3–4 (tả tranh)", 3, 2),
            "q57": ("Q5–7 (trả lời câu hỏi)", 3, 3),
            "q810": ("Q8–10 (dùng thông tin)", 3, 3),
            "q11": ("Q11 (nêu ý kiến)", 5, 1),
        },
        "scenarios": {
            "tổng điểm thô": {"q12": 4, "q34": 2, "q57": 3, "q810": 3, "q11": 1},
            "Q11 nhân đôi": {"q12": 4, "q34": 2, "q57": 3, "q810": 3, "q11": 2},
        },
        "ladder": [
            (200, dict(q12=3.0, q34=3.0, q57=3.0, q810=3.0, q11=5.0)),
            (180, dict(q12=3.0, q34=3.0, q57=3.0, q810=3.0, q11=4.5)),
            (160, dict(q12=3.0, q34=3.0, q57=2.8, q810=2.8, q11=4.0)),
            (140, dict(q12=2.5, q34=2.5, q57=2.6, q810=2.6, q11=3.5)),
            (120, dict(q12=2.3, q34=2.2, q57=2.4, q810=2.4, q11=3.0)),
            (90, dict(q12=2.0, q34=1.8, q57=1.8, q810=1.8, q11=2.0)),
            (65, dict(q12=1.5, q34=1.5, q57=1.4, q810=1.4, q11=1.5)),
            (45, dict(q12=1.2, q34=1.0, q57=1.0, q810=1.0, q11=1.0)),
            (20, dict(q12=0.5, q34=0.5, q57=0.5, q810=0.5, q11=0.5)),
            (0, dict(q12=0.0, q34=0.0, q57=0.0, q810=0.0, q11=0.0)),
        ],
        "cefr": [(50, "A1"), (90, "A2"), (120, "B1"), (160, "B2"), (180, "C1")],
    },
}
PESSIMISTIC, OPTIMISTIC = 0.45, 0.93  # fraction of max rating assumed for an ungraded group


def fraction(weights, avgs, groups):
    num = sum(weights[k] * avgs[k] for k in groups)
    den = sum(weights[k] * groups[k][1] for k in groups)
    return num / den


def ladder_points(model, weights):
    pts = sorted((fraction(weights, vec, model["groups"]), scaled) for scaled, vec in model["ladder"])
    return pts


def interp(x, pts):
    if x <= pts[0][0]:
        return float(pts[0][1])
    if x >= pts[-1][0]:
        return float(pts[-1][1])
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return float(pts[-1][1])


def r10(v):
    return int(max(0, min(200, int(v / 10.0 + 0.5) * 10)))


def cefr_of(model, score):
    lvl = "<A1"
    for floor, name in model["cefr"]:
        if score >= floor:
            lvl = name
    return lvl


def scenario_score(model, wname, avgs_known, fill):
    """fill: 'pess' | 'neut' | 'opt' — how to treat groups that were not graded."""
    groups, w = model["groups"], model["scenarios"][wname]
    known = {k: v for k, v in avgs_known.items() if v is not None}
    full = dict(known)
    if len(known) < len(groups):
        base = fraction(w, known, {k: groups[k] for k in known}) if known else 0.5
        for k, (_, mx, _) in groups.items():
            if k not in known:
                full[k] = {"pess": PESSIMISTIC, "opt": OPTIMISTIC, "neut": base}[fill] * mx
    return interp(fraction(w, full, groups), ladder_points(model, w))


def estimate(skill, vals, offset=0.0, target=None):
    model = MODELS[skill]
    groups = model["groups"]
    known = {k: v for k, v in vals.items() if v is not None}
    if not known:
        raise ValueError("cần ít nhất một nhóm câu đã chấm")
    scen = list(model["scenarios"])
    res = {f: {s: scenario_score(model, s, vals, f) for s in scen} for f in ("pess", "neut", "opt")}
    per_scenario = {s: res["neut"][s] + offset for s in scen}
    mid = sum(per_scenario.values()) / len(scen)
    lo = min(res["pess"][s] for s in scen) + offset
    hi = max(res["opt"][s] for s in scen) + offset
    missing = [k for k in groups if vals.get(k) is None]
    covered = sum(
        sum(model["scenarios"][s][k] * groups[k][1] for k in known) / sum(model["scenarios"][s][k] * groups[k][1] for k in groups)
        for s in scen) / len(scen)
    ceiling = skill == "speaking" and "q12" in missing
    margin = 10
    out = {
        "skill": skill,
        "label": model["label"],
        "mid": r10(mid),
        "low": r10(lo - margin),
        "high": r10(hi + margin),
        "per_scenario": {s: round(v) for s, v in per_scenario.items()},
        "missing": [groups[k][0] for k in missing],
        "coverage_pct": round(100 * covered),
        "ceiling": ceiling,
        "offset": offset,
    }
    if ceiling:
        out["ceiling_score"] = r10(max(res["opt"].values()) + offset)
        out["if_delivery_weak"] = r10(min(res["pess"].values()) + offset)
        out["mid"] = min(out["mid"], out["ceiling_score"])
        out["high"] = out["ceiling_score"]  # the ceiling already assumes strong delivery; no extra margin on top
        out["low"] = min(out["low"], out["mid"])
    out["cefr_low"], out["cefr_mid"], out["cefr_high"] = (cefr_of(model, out["low"]), cefr_of(model, out["mid"]), cefr_of(model, out["high"]))
    out["confidence"] = "Cao" if covered >= 0.85 and not ceiling else ("Trung bình" if covered >= 0.6 else "Thấp")
    out["enough"] = covered >= 0.6
    # leverage: estimated gain from +1 rating level in one group (others unchanged); meaningless on thin data
    lev = []
    for k in (known if out["enough"] else []):
        bumped = dict(vals)
        bumped[k] = min(groups[k][1], known[k] + 1.0)
        new_mid = sum(scenario_score(model, s, bumped, "neut") + offset for s in scen) / len(scen)
        lev.append({"group": groups[k][0], "key": k, "gain": round(new_mid - mid)})
    out["leverage"] = sorted(lev, key=lambda d: -d["gain"])
    if target is not None:
        out["target"] = target
        out["gap"] = max(0, target - out["mid"])
    ceil_txt = f" · trần {out['ceiling_score']} nếu phát âm tốt" if ceiling else ""
    tgt_txt = f" · mục tiêu {target}" if target is not None else ""
    cefr_txt = out["cefr_mid"] if out["cefr_low"] == out["cefr_high"] else f"{out['cefr_low']}–{out['cefr_high']}"
    out["banner_line"] = (f"📈 {model['label']} ước tính: ~{out['mid']} ({out['low']}–{out['high']}) · {cefr_txt}"
                          f"{ceil_txt}{tgt_txt} · không chính thức")
    if not out["enough"]:
        have = ", ".join(groups[k][0] for k in known)
        out["banner_line"] = (f"📈 {model['label']}: chưa đủ dữ liệu để quy ra 0–200 (mới có {have}; dữ liệu {out['coverage_pct']}%). "
                              f"Chấm thêm {', '.join(out['missing'])} để có ước tính.")
    return out


# --------------------------------------------------------------------------------------------------
# Listening / Reading
# --------------------------------------------------------------------------------------------------
LR_ANCHORS = {
    "listening": [(0, 5), (5, 20), (10, 45), (15, 70), (20, 95), (25, 120), (30, 145), (35, 170), (40, 195), (45, 220),
                  (50, 250), (55, 275), (60, 300), (65, 325), (70, 350), (75, 375), (80, 400), (85, 425), (90, 450),
                  (95, 475), (100, 495)],
    "reading": [(0, 5), (5, 15), (10, 40), (15, 60), (20, 80), (25, 100), (30, 125), (35, 150), (40, 175), (45, 200),
                (50, 225), (55, 250), (60, 280), (65, 305), (70, 330), (75, 360), (80, 385), (85, 415), (90, 440),
                (95, 470), (100, 495)],
}
LR_LABEL = {"listening": "Listening", "reading": "Reading"}
LR_NOTE = ("Đường cong thô tổng hợp từ các bảng quy đổi ETS thường gặp; mỗi đề lệch vài chục điểm. "
           "Chỉ dùng cho đề ETS chính thức, đủ 100 câu của section.")
# ETS CEFR minimums per section (references/ets-reference.md). Below the first floor = A1.
LR_CEFR = {
    "listening": [(110, "A2"), (275, "B1"), (400, "B2"), (490, "C1")],
    "reading": [(115, "A2"), (275, "B1"), (385, "B2"), (455, "C1")],
}
LR_HALF_WIDTH = 30  # +/- of the rough curve, and of a card value whose own range is unknown


def lr_cefr(section, score):
    level = "A1"
    for floor, name in LR_CEFR[section]:
        if score >= floor:
            level = name
    return level


def lr_next_milestone(section, score):
    """(level, minimum scaled score) of the next CEFR level above `score`, or None at the top."""
    for floor, name in LR_CEFR[section]:
        if score < floor:
            return name, floor
    return None


def curve_mid(section, raw):
    pts = LR_ANCHORS[section]
    mid = None
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x0 <= raw <= x1:
            mid = y0 + (y1 - y0) * (raw - x0) / (x1 - x0)
    return int(round(mid / 5.0)) * 5


def parse_table(text):
    """'raw:scaled' pairs; raw and scaled may be ranges (96-100:490-495). Returns {raw: (lo, hi)}."""
    table = {}
    pat = re.compile(r"(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*[:=]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?")
    for m in pat.finditer(text.replace("→", ":")):
        r0 = int(m.group(1))
        r1 = int(m.group(2)) if m.group(2) else r0
        s0 = int(m.group(3))
        s1 = int(m.group(4)) if m.group(4) else s0
        for r in range(min(r0, r1), max(r0, r1) + 1):
            table[r] = (min(s0, s1), max(s0, s1))
    return table


def _lr_finish(o, raw_to_mid):
    """Add CEFR, the next milestone and the raw score it needs. raw_to_mid: {raw: mid scaled}."""
    section = o["section"]
    o["cefr_low"], o["cefr_mid"], o["cefr_high"] = (lr_cefr(section, o[k]) for k in ("low", "mid", "high"))
    o["cefr"] = o["cefr_mid"] if o["cefr_low"] == o["cefr_high"] else f"{o['cefr_low']}–{o['cefr_high']}"
    ms = lr_next_milestone(section, o["mid"])
    if ms:
        level, floor = ms
        need = next((r for r in sorted(raw_to_mid) if raw_to_mid[r] >= floor), None)
        o["milestone"] = {"level": level, "score": floor, "raw_needed": need, "raw_now": o["raw"]}
        if need is not None and need - o["raw"] <= 15:  # only a reachable milestone is worth a line
            o["milestone_line"] = (f"🚧 Mốc CEFR kế tiếp — {o['label']} {level} ≥ {floor}: cần ≈ {need} câu đúng "
                                   f"(đang {o['raw']}, còn {max(0, need - o['raw'])})")
    return o


def lr_estimate(section, raw, table_text=None):
    if not 0 <= raw <= 100:
        raise ValueError("--raw phải từ 0 đến 100 (số câu đúng của cả section)")
    label = LR_LABEL[section]
    if table_text:
        table = parse_table(table_text)
        if raw in table:
            lo, hi = table[raw]
            o = {"section": section, "label": label, "raw": raw, "exact": True, "low": lo, "high": hi,
                 "mid": (lo + hi) // 2, "note": "Theo bảng quy đổi của chính cuốn sách bạn nhập."}
            o = _lr_finish(o, {r: (a + b) // 2 for r, (a, b) in table.items()})
            o["banner_line"] = (f"📈 {label}: {raw}/100 đúng → {lo if lo == hi else f'{lo}–{hi}'} điểm (theo bảng quy đổi của sách)"
                                f" · CEFR {o['cefr']}")
            return o
        raise ValueError(f"bảng bạn nhập không có dòng cho {raw} câu đúng; kiểm tra lại bảng hoặc bỏ --table để dùng đường cong thô")
    mid = curve_mid(section, raw)
    low, high = max(5, mid - LR_HALF_WIDTH), min(495, mid + LR_HALF_WIDTH)
    o = {"section": section, "label": label, "raw": raw, "exact": False, "low": low, "high": high, "mid": mid, "note": LR_NOTE}
    o = _lr_finish(o, {r: curve_mid(section, r) for r in range(101)})
    o["banner_line"] = f"📈 {label}: {raw}/100 đúng → ~{mid} ({low}–{high}) · {o['cefr']} · ước tính thô, không chính thức"
    return o


def card_section(section, score):
    """A section score taken from the Learner Card or an official report (its own range is unknown)."""
    score = int(score)
    if not 5 <= score <= 495:
        raise ValueError(f"điểm {LR_LABEL[section]} phải trong khoảng 5–495")
    o = {"section": section, "label": LR_LABEL[section], "raw": None, "exact": False, "from_card": True, "mid": score,
         "low": max(5, score - LR_HALF_WIDTH), "high": min(495, score + LR_HALF_WIDTH)}
    o["cefr_mid"] = lr_cefr(section, score)
    o["cefr"] = o["cefr_mid"]
    return o


def lr_total(listening, reading, target=None):
    """Total L&R from two section dicts (lr_estimate or card_section). Ranges add in quadrature unless both are exact."""
    mid = listening["mid"] + reading["mid"]
    if listening["exact"] and reading["exact"]:
        low, high = listening["low"] + reading["low"], listening["high"] + reading["high"]
    else:
        hw = math.sqrt(((listening["high"] - listening["low"]) / 2) ** 2 + ((reading["high"] - reading["low"]) / 2) ** 2)
        hw = int(math.ceil(hw / 5.0)) * 5
        low, high = max(10, mid - hw), min(990, mid + hw)
    cl = listening.get("cefr_mid") or lr_cefr("listening", listening["mid"])
    cr = reading.get("cefr_mid") or lr_cefr("reading", reading["mid"])
    exact = listening["exact"] and reading["exact"]
    from_card = [x["label"] for x in (listening, reading) if x.get("from_card")]
    out = {"mid": mid, "low": low, "high": high, "listening": listening["mid"], "reading": reading["mid"],
           "cefr_listening": cl, "cefr_reading": cr, "exact": exact, "from_card": from_card}
    rng = f"{low}–{high}" if low != high else f"{low}"
    line = f"📈 Tổng L&R ≈ {mid} ({rng}) · Listening {cl} · Reading {cr}"
    if target:
        out["target"] = target
        out["gap"] = max(0, target - mid)
        line += f" · mục tiêu {target}: " + (f"còn thiếu ≈ {out['gap']}" if out["gap"] else "đã chạm theo ước tính")
    line += " · theo bảng sách" if exact else " · không chính thức"
    if from_card:
        line += f" · {' & '.join(from_card)} lấy từ thẻ"
    out["banner_line"] = line
    out["note"] = ("CEFR tính riêng từng section theo mốc tối thiểu của ETS; tổng = Listening + Reading, "
                   "biên tổng = căn bậc hai tổng bình phương hai biên.")
    return out


# --------------------------------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------------------------------
def parse_avg(s, groups, key):
    if s is None or s.strip() in ("", "?", "-", "none"):
        return None
    vals = [float(x) for x in re.split(r"[,\s;]+", s.strip()) if x]
    mx = groups[key][1]
    if any(v < 0 or v > mx for v in vals):
        raise ValueError(f"--{key}: điểm phải trong khoảng 0–{mx}")
    return sum(vals) / len(vals)


def bar(lo, mid, hi, width=40, top=200):
    cells = ["░"] * width
    for i in range(int(lo / top * width), min(width, int(hi / top * width) + 1)):
        cells[i] = "▓"
    cells[min(width - 1, int(mid / top * width))] = "◆"
    return "".join(cells)


def render_sw(o):
    lines = [f"📈 ƯỚC TÍNH {o['label'].upper()} — KHÔNG CHÍNH THỨC"]
    if not o["enough"]:
        lines.append(f"⚠️ Dữ liệu mới {o['coverage_pct']}% (< 60%) → CHƯA công bố con số 0–200. Khoảng thô {o['low']}–{o['high']} chỉ để tham khảo, "
                     f"không đưa lên bảng điểm.")
        lines.append("Chưa chấm: " + ", ".join(o["missing"]) + ". Dùng điểm cũ trong thẻ tiến độ (≤ 3 tuần) nếu có, hoặc chấm thêm.")
        lines.append("")
        lines.append("DÒNG CHO BẢNG ĐIỂM: " + o["banner_line"])
        return "\n".join(lines)
    lines.append(f"Điểm giữa ≈ {o['mid']} · khoảng {o['low']}–{o['high']} · CEFR {o['cefr_mid']}")
    lines.append("0 " + bar(o["low"], o["mid"], o["high"]) + " 200")
    if o["ceiling"]:
        lines.append(f"⚠️ Chưa có bằng chứng phát âm/ngữ điệu (Q1–2) → đây là TRẦN: tối đa ≈ {o['ceiling_score']}; "
                     f"nếu phát âm yếu thì ≈ {o['if_delivery_weak']}.")
    lines.append(f"Đủ dữ liệu: {o['coverage_pct']}% · độ tin cậy: {o['confidence']}" + (f" · chưa chấm: {', '.join(o['missing'])}" if o["missing"] else ""))
    lines.append("Hai cách tính: " + " · ".join(f"{k} → {v}" for k, v in o["per_scenario"].items()))
    if o["offset"]:
        lines.append(f"Đã cộng hiệu chỉnh {o['offset']:+g} điểm theo thẻ tiến độ.")
    gains = [d for d in o["leverage"] if d["gain"] > 0]
    if gains:
        lines.append("Đòn bẩy (tăng 1 bậc điểm ở nhóm): " + " · ".join(f"{d['group']} → +{d['gain']}" for d in gains))
    if "target" in o:
        lines.append(f"Mục tiêu {o['target']}: " + ("còn thiếu ≈ %d điểm" % o["gap"] if o["gap"] else "đã chạm mục tiêu theo ước tính"))
    lines.append("")
    lines.append("DÒNG CHO BẢNG ĐIỂM: " + o["banner_line"])
    lines.append("Giả định: ETS không công bố trọng số/bảng quy đổi → hai kịch bản trọng số, nội suy theo các mốc mô tả năng lực của ETS; biên ±10.")
    return "\n".join(lines)


def selftest():
    for skill, model in MODELS.items():
        for wname, w in model["scenarios"].items():
            pts = ladder_points(model, w)
            assert all(a[0] < b[0] and a[1] < b[1] for a, b in zip(pts, pts[1:])), f"{skill}/{wname}: ladder not strictly increasing"
        for scaled, vec in model["ladder"]:
            got = estimate(skill, vec)["mid"]
            assert abs(got - scaled) <= 5, f"{skill}: anchor {scaled} came back as {got}"
        full = {k: g[1] for k, g in model["groups"].items()}
        assert estimate(skill, full)["mid"] == 200
    for sec, pts in LR_ANCHORS.items():
        assert all(a[1] < b[1] for a, b in zip(pts, pts[1:])), f"{sec}: curve not increasing"
    assert estimate("speaking", dict(q12=None, q34=2.5, q57=2.6, q810=2.4, q11=3.0))["ceiling"]
    assert lr_estimate("listening", 78, "78:395-400")["mid"] == 397
    assert lr_cefr("listening", 400) == "B2" and lr_cefr("listening", 399) == "B1" and lr_cefr("reading", 384) == "B1"
    assert lr_cefr("reading", 100) == "A1" and lr_cefr("reading", 495) == "C1"
    lo, re_ = lr_estimate("listening", 80), lr_estimate("reading", 74)
    assert lo["mid"] == 400 and lo["cefr_mid"] == "B2" and lo["milestone"]["level"] == "C1"
    assert re_["milestone"]["level"] == "B2" and re_["milestone"]["raw_needed"] >= re_["raw"]
    tot = lr_total(lo, re_, 750)
    assert tot["mid"] == lo["mid"] + re_["mid"] and tot["low"] < tot["mid"] < tot["high"] and tot["high"] - tot["mid"] == 45
    ex = lr_total(lr_estimate("listening", 78, "78:395-400"), lr_estimate("reading", 71, "71:340-345"))
    assert ex["exact"] and (ex["low"], ex["high"]) == (735, 745)
    assert lr_total(card_section("listening", 380), lo)["from_card"] == ["Listening"]
    assert not estimate("writing", dict(q15=None, q67=3.0, q8=None))["enough"]
    assert estimate("writing", dict(q15=None, q67=3.0, q8=3.0))["enough"]
    assert estimate("writing", dict(q15=2.5, q67=3.0, q8=None))["enough"]
    assert estimate("speaking", dict(q12=None, q34=2.5, q57=2.6, q810=2.4, q11=3.0))["enough"]
    print("selftest ok")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("skill", nargs="?", choices=["writing", "speaking", "listening", "reading", "total"])
    ap.add_argument("--listening-score", type=int)
    ap.add_argument("--reading-score", type=int)
    for k in ("q12", "q15", "q34", "q57", "q67", "q810", "q8", "q11"):
        ap.add_argument(f"--{k}")
    ap.add_argument("--raw", type=int)
    ap.add_argument("--table")
    ap.add_argument("--offset", type=float, default=0.0)
    ap.add_argument("--target", type=int)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest()
        return
    if not a.skill:
        ap.error("chọn writing | speaking | listening | reading | total")
    try:
        if a.skill == "total":
            if a.listening_score is None or a.reading_score is None:
                ap.error("total cần cả --listening-score và --reading-score (5-495)")
            o = lr_total(card_section("listening", a.listening_score), card_section("reading", a.reading_score), a.target)
            print(json.dumps(o, ensure_ascii=False, indent=2) if a.json else f"{o['banner_line']}\n{o['note']}")
            return
        if a.skill in ("listening", "reading"):
            if a.raw is None:
                ap.error("listening/reading cần --raw (số câu đúng của cả section, 0-100)")
            o = lr_estimate(a.skill, a.raw, a.table)
            print(json.dumps(o, ensure_ascii=False, indent=2) if a.json else
                  "\n".join([o["banner_line"]] + ([o["milestone_line"]] if o.get("milestone_line") else []) + [o["note"]]))
            return
        groups = MODELS[a.skill]["groups"]
        vals = {k: parse_avg(getattr(a, k), groups, k) for k in groups}
        o = estimate(a.skill, vals, a.offset, a.target)
    except ValueError as exc:
        print(f"Lỗi: {exc}", file=sys.stderr)
        sys.exit(2)
    print(json.dumps(o, ensure_ascii=False, indent=2) if a.json else render_sw(o))


if __name__ == "__main__":
    main()
