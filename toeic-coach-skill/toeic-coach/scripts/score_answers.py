#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Score TOEIC Listening & Reading answer strings against a key — with a visual report.

Usage:
  python3 score_answers.py --answers "P5: CDBAD ABCDa ..." --key "P5: CDBAD ABCDB ..."
  python3 score_answers.py --answers-file my.txt --key-file key.txt
  add --estimate to also print a rough scaled-score range for any FULL 100-question section
  (--table-listening / --table-reading "raw:scaled ..." = the learner's own book table -> exact),
  each section's CEFR, the raw score that reaches the next CEFR minimum, and - when both sections are
  known - the total L&R (--target 750 adds the gap). A section that was not scored today can be supplied
  from the Learner Card or an official report: --card-listening 380 / --card-reading 360.
  add --json for machine-readable output (feeds build_report.py)

Answer-string format (both for the learner's answers and the key):
  - Letters A–D in question order. Spaces, commas, dots and line breaks are ignored.
  - Lowercase letter = the learner GUESSED that item (e.g. "ABcD" → item 3 guessed).
  - "-" or "_" = left blank.
  - Label each block so the script knows where it starts:
        "P1: ABCDAB"           → questions 1–6 (standard TOEIC numbering)
        "101-130: ..."         → explicit range
        "Listening: ..."       → questions 1–100       "Reading: ..." → 101–200
        "1-200: ..." or an unlabeled 200-letter string → whole test
    One item per line also works:  "105 B"  /  "105. b"  /  "105: -"
The key may contain lowercase letters; they are treated as uppercase.
"""
import argparse
import json
import os
import re
import sys

PARTS = [
    ("Part 1", 1, 6), ("Part 2", 7, 31), ("Part 3", 32, 70), ("Part 4", 71, 100),
    ("Part 5", 101, 130), ("Part 6", 131, 146), ("Part 7", 147, 200),
]
SECTIONS = (("Listening", "listening", 1, 100), ("Reading", "reading", 101, 200))
LABEL_RANGES = {
    "p1": (1, 6), "part1": (1, 6), "p2": (7, 31), "part2": (7, 31), "p3": (32, 70), "part3": (32, 70),
    "p4": (71, 100), "part4": (71, 100), "p5": (101, 130), "part5": (101, 130),
    "p6": (131, 146), "part6": (131, 146), "p7": (147, 200), "part7": (147, 200),
    "listening": (1, 100), "l": (1, 100), "lc": (1, 100), "nghe": (1, 100),
    "reading": (101, 200), "r": (101, 200), "rc": (101, 200), "doc": (101, 200), "đọc": (101, 200),
    "test": (1, 200), "all": (1, 200), "full": (1, 200),
}
TOKEN_RE = re.compile(r"[A-Da-d_\-]")


def parse(text: str) -> dict:
    """Return {question_number: letter}. Lowercase = guessed, '-' = blank."""
    answers = {}
    # Normalise separators so "P5 :" / "Part 5:" / "101 - 130:" all work.
    text = text.replace("–", "-").replace("—", "-")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    pending_label = None
    for ln in lines:
        # Single item per line: "105 B", "105. b", "105: -"
        m = re.fullmatch(r"(\d{1,3})\s*[.:)]?\s*([A-Da-d_\-])", ln)
        if m:
            answers[int(m.group(1))] = norm(m.group(2))
            continue
        # Labeled block: "P5: letters", "Part 5: letters", "101-130: letters", "Listening: letters"
        m = re.match(r"^\s*(part\s*)?([A-Za-zđĐọỌ]+\d{0,3}|\d{1,3})\s*(?:-\s*(\d{1,3}))?\s*[:：]\s*(.*)$", ln, re.I)
        if m:
            label, end, rest = m.group(2).lower(), m.group(3), m.group(4)
            if label.isdigit() and end:
                rng = (int(label), int(end))
            elif label.isdigit():  # "Part 5:" or "5:" → Part 5
                rng = LABEL_RANGES.get("p" + label)
            else:
                rng = LABEL_RANGES.get(label)
            if rng is None:
                print(f"Unknown label '{m.group(0).split(':')[0].strip()}'. Use P1–P7, Part 1–7, Listening, Reading, or a range like 101-130.",
                      file=sys.stderr)
                sys.exit(2)
            start, stop = rng
            pending_label = (start, stop)
            letters = TOKEN_RE.findall(rest)
            if letters:
                fill(answers, letters, start, stop)
                pending_label = None
            continue
        letters = TOKEN_RE.findall(ln)
        if not letters:
            continue
        if pending_label:
            fill(answers, letters, *pending_label)
            pending_label = None
        elif len(letters) == 200:
            fill(answers, letters, 1, 200)
        elif len(letters) == 100 and not answers:
            print("Ambiguous 100-letter block: label it 'Listening:' or 'Reading:'.", file=sys.stderr)
            sys.exit(2)
        else:
            print(f"Unlabeled block of {len(letters)} letters: add a label such as 'P5:' or '101-130:'.",
                  file=sys.stderr)
            sys.exit(2)
    return answers


def norm(ch: str) -> str:
    return "-" if ch in "-_" else ch


def fill(answers: dict, letters: list, start: int, stop: int) -> None:
    expected = stop - start + 1
    if len(letters) != expected:
        print(f"Block {start}-{stop} expects {expected} letters but got {len(letters)}. "
              f"Check for a missing or extra letter before scoring.", file=sys.stderr)
        sys.exit(2)
    for i, ch in enumerate(letters):
        answers[start + i] = norm(ch)


def analyze(answers: dict, key: dict) -> dict:
    missing_key = sorted(q for q in answers if q not in key)
    qs = sorted(q for q in answers if q in key)
    if not qs:
        print("Nothing to score: answers and key cover different questions.", file=sys.stderr)
        sys.exit(2)
    wrong, guessed_right, blank = [], [], []
    for q in qs:
        a_, k_ = answers[q], key[q]
        if a_ == "-":
            blank.append(q)
            wrong.append({"q": q, "you": "-", "key": k_, "guessed": False})
            continue
        guessed = a_.islower()
        if a_.upper() == k_:
            if guessed:
                guessed_right.append(q)
        else:
            wrong.append({"q": q, "you": a_.upper(), "key": k_, "guessed": guessed})
    ok = lambda q: answers[q] != "-" and answers[q].upper() == key[q]  # noqa: E731

    parts = []
    for name, s, e in PARTS:
        pq = [q for q in qs if s <= q <= e]
        if not pq:
            continue
        correct = sum(1 for q in pq if ok(q))
        sure = sum(1 for q in pq if ok(q) and not answers[q].islower())
        parts.append({"name": name, "range": [s, e], "answered": len(pq), "correct": correct, "pct": round(100 * correct / len(pq)),
                      "sure": sure, "lucky": correct - sure})
    sections = []
    for label, skey, s, e in SECTIONS:
        sq = [q for q in qs if s <= q <= e]
        if sq:
            correct = sum(1 for q in sq if ok(q))
            sections.append({"name": label, "key": skey, "answered": len(sq), "correct": correct, "pct": round(100 * correct / len(sq)),
                             "full": len(sq) == 100})
    guesses = [q for q in qs if answers[q] != "-" and answers[q].islower()]
    g_right = sum(1 for q in guesses if ok(q))
    retake = {}
    for w in wrong:
        retake.setdefault(w["q"], w["guessed"])
    for q in guessed_right:
        retake.setdefault(q, True)
    by_part = {}
    for q in sorted(retake):
        for name, s, e in PARTS:
            if s <= q <= e:
                by_part.setdefault(name.replace("Part ", "P"), []).append(q)
    return {"parts": parts, "sections": sections, "wrong": wrong, "guessed_right": guessed_right, "blank": blank,
            "guess_stats": {"guessed": len(guesses), "right": g_right}, "retake_by_part": by_part, "missing_key": missing_key}


def bar(pct: int, width: int = 10) -> str:
    n = round(pct / 100 * width)
    return "█" * n + "░" * (width - n)


def light(pct: int) -> str:
    return "🟢" if pct >= 80 else ("🟡" if pct >= 60 else "🔴")


def render(r: dict, estimates: list, total: dict = None) -> str:
    out = ["📊 KẾT QUẢ THEO PART"]
    for p in r["parts"]:
        out.append(f"{p['name'].replace('Part ', 'P')}  {bar(p['pct'])}  {p['correct']:>2}/{p['answered']:<3} {p['pct']:>3}%  {light(p['pct'])}"
                   f"   chắc {p['sure']} · đoán trúng {p['lucky']}")
    for s in r["sections"]:
        lo, hi = (1, 100) if s["key"] == "listening" else (101, 200)
        if sum(1 for p in r["parts"] if lo <= p["range"][0] and p["range"][1] <= hi) < 2:
            continue  # a single Part already shows the same line
        tag = "" if s["full"] else "  (chưa đủ 100 câu nên chưa quy đổi)"
        out.append(f"{s['name'][:4].upper():<4} {bar(s['pct'])}  {s['correct']:>2}/{s['answered']:<3} {s['pct']:>3}%  {light(s['pct'])}{tag}")
    gs = r["guess_stats"]
    if gs["guessed"]:
        gp = round(100 * gs["right"] / gs["guessed"])
        read = "gần mức ngẫu nhiên (25%), chủ yếu là may" if gp <= 35 else ("có kiến thức một phần" if gp < 60 else "đoán có cơ sở tốt")
        out.append(f"🎲 Đoán: trúng {gs['right']}/{gs['guessed']} ({gp}%): {read}")
    out.append("")
    out.append("❌ CÂU SAI / BỎ TRỐNG (câu: bạn → đáp án):")
    out.append(", ".join(f"{w['q']}: {w['you']}→{w['key']}{' (đoán)' if w['guessed'] else ''}" for w in r["wrong"]) or "không có")
    out.append("")
    out.append("🎯 ĐOÁN TRÚNG (chữa như câu sai): " + (", ".join(map(str, r["guessed_right"])) or "không có"))
    if r["blank"]:
        out.append("")
        out.append("⬜ BỎ TRỐNG: " + ", ".join(map(str, r["blank"])) + ". TOEIC không trừ điểm câu sai, nên câu nào cũng chọn một đáp án.")
    if r["retake_by_part"]:
        out.append("")
        out.append("📸 NÊN CHỤP (sai + đoán trúng): " + " · ".join(f"{p}: {', '.join(map(str, qs))}" for p, qs in r["retake_by_part"].items()))
    if estimates:
        out.append("")
        for e in estimates:
            out.append(e["banner_line"])
        if total:
            out.append(total["banner_line"])
        for e in estimates:
            if e.get("milestone_line"):
                out.append(e["milestone_line"])
        notes = []
        for e in estimates:
            if e["note"] not in notes:
                notes.append(e["note"])
        if total and total["note"] not in notes:
            notes.append(total["note"])
        out.append("ℹ️ " + " ".join(notes))
    if r["missing_key"]:
        head = r["missing_key"][:10]
        out.append(f"\n⚠️ Không có đáp án cho câu: {head}{'…' if len(r['missing_key']) > 10 else ''}")
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--answers")
    ap.add_argument("--key")
    ap.add_argument("--answers-file")
    ap.add_argument("--key-file")
    ap.add_argument("--estimate", action="store_true", help="rough scaled range for full 100-question sections")
    ap.add_argument("--table-listening")
    ap.add_argument("--table-reading")
    ap.add_argument("--card-listening", type=int, help="Listening scaled score (5-495) from the card/official report, if not scored today")
    ap.add_argument("--card-reading", type=int, help="Reading scaled score (5-495) from the card/official report, if not scored today")
    ap.add_argument("--target", type=int, help="target total L&R, e.g. 750")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    ans_text = a.answers or (open(a.answers_file, encoding="utf-8").read() if a.answers_file else "")
    key_text = a.key or (open(a.key_file, encoding="utf-8").read() if a.key_file else "")
    if not ans_text or not key_text:
        ap.error("need both answers and key")
    answers, key = parse(ans_text), {q: v.upper() for q, v in parse(key_text).items()}
    r = analyze(answers, key)

    estimates, total = [], None
    if a.estimate:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from estimate_scaled import card_section, lr_estimate, lr_total  # noqa: E402
        tables = {"listening": a.table_listening, "reading": a.table_reading}
        for s in r["sections"]:
            if s["full"]:
                try:
                    estimates.append(lr_estimate(s["key"], s["correct"], tables[s["key"]]))
                except ValueError as exc:
                    print(f"Quy đổi {s['name']}: {exc}", file=sys.stderr)
        by = {e["section"]: e for e in estimates}
        try:
            if "listening" not in by and a.card_listening is not None:
                by["listening"] = card_section("listening", a.card_listening)
            if "reading" not in by and a.card_reading is not None:
                by["reading"] = card_section("reading", a.card_reading)
        except ValueError as exc:
            print(f"Điểm từ thẻ: {exc}", file=sys.stderr)
        if "listening" in by and "reading" in by:
            total = lr_total(by["listening"], by["reading"], a.target)
    r["estimates"] = estimates
    r["total"] = total
    print(json.dumps(r, ensure_ascii=False, indent=2) if a.json else render(r, estimates, total))


if __name__ == "__main__":
    main()
