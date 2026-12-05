#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Render the visual grading report ("báo cáo hình") as ONE self-contained HTML file (printable to PDF).

The coach writes a compact JSON (the result of a grading it has already done) and this script does ALL the layout:
header band, score ring, estimated-score track, the question (with pictures), the learner's own submission with the
errors marked inline, rubric bars, a colour-annotated model answer, and an interactive grammar workout whose answers
stay hidden until the learner tries each item. Images are embedded from files by the script (downscaled, base64) —
the coach never pastes base64.

Usage:
  python3 build_report.py report.json -o report.html            render (JSON path, or - / /dev/stdin to read a pipe)
  python3 build_report.py report.json -o r.html --pdf r.pdf     also make an A4 PDF if a headless Chromium is found
                                                                (print/PDF: the workout shows questions and options only;
                                                                its answers + explanations go on a last "Đáp án bài tập" page)
  python3 build_report.py --sample > sample.json                print a complete example JSON (also the schema)
Flags: --image-max N  (longest image side in px, default 1400)   --no-embed  (keep image paths; debugging)

Schema (only title is required; every other key is optional and a section is skipped when its key is missing —
  a page with just title + workout is a stand-alone interactive grammar workout). Sections are numbered at render time.
  title, date, who
  score:    {value, max, light: g|y|r (default from value/max: >=80% g, 60-79% y, <60% r), lean, confidence, ceiling: bool,
             label (default by light: g "Mức tốt" · y "Mức khá" · r "Cần cải thiện")}
  gate:     one sentence — what separates this score from the next one
  estimate: {skill: writing|speaking|listening|reading, low, mid, high, target, cefr, ceiling_score, exact, note}
  prompt:   {task, directions, text, images: [{src, caption}], collapsed}       — the question (01 Đề bài)
            task = short label ("Writing Q6 — Respond to an e-mail"); directions = the official instruction line;
            text = prompt body (e-mail, essay question, picture key words; blank line = paragraph);
            collapsed (bool; default true only when text > 600 chars and there are no images) -> <details>, always open in print;
            a prompt with no images and text < 900 chars is a "short" card: it is never split across printed pages
  submission: {text, meta, marks}                                                 — the learner's own answer (02)
            text = string, or a list [{label, text, image}] for a set (Q1-5) — image = src shown beside the entry;
            [[n|chunk]] in text marks a chunk with fixes[n] (n = 1-based row of `fixes`): underline + superscript n,
            colour/line by that fix's kind (ERROR red wavy · UNNATURAL amber dashed · UPGRADE blue dotted);
            meta = "9 phút · 47 từ · gõ máy"; marks = false prints the chunks without marks (default true)
  image src (prompt.images[].src and submission item image): file path (absolute, or relative to the JSON file's
            folder) | data: URI | http(s) URL. File paths are embedded as data URIs (PIL: longest side <= --image-max,
            JPEG q82, PNG kept when transparent, EXIF rotation applied). http(s) is left as-is and needs the network.
  tasks:    [{text, status: ok|partial|miss, evidence}]               — what the prompt required
  criteria: [{name, value, max, note}]                                 — guide-only sub-indicators (not official scores)
  parts:    [{name, value, max, note}]                                 — L&R results per Part (value/max rendered as %)
            criteria / parts may also be {title, items: [...], note} to rename the heading (default "Theo tiêu chí" /
            "Theo Part"; e.g. title "Theo từng câu" for a Q1-5 set) and replace its subtitle with `note`
  priorities: [{text, gain}]
  fixes:    [{you, fix, kind: ERROR|UNNATURAL|UPGRADE, code, why}]     — at most ~6; row n is the target of [[n|...]] marks
  model:    {label, text}  text uses [[n|highlighted words]] markers that point to notes[n]
  notes:    [{n, type: vocab|structure|natural|watch, chunk, vi, why, you}]
  workout:  {focus: [codes], why: "Chọn vì: G-SVA ×1 hôm nay (+6 trước) · G-NUM ×1 (+5)" (optional),
             items: [{kind: mcq|fix|write, q, options, answer, why, review: bool}]}
            on screen the answers stay hidden until the learner tries each item; printed/PDF copies keep them hidden too
            and end with a print-only "Đáp án bài tập" page (number, answer, explanation for every item)
  sections: [{title, items: [text]}]                                   — extra bullet blocks (e.g. delivery map); icon is ignored
  retry, log, footer
"""
import argparse
import base64
import glob
import html
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote

try:  # optional: downscaling. Without PIL the raw bytes are embedded.
    from PIL import Image, ImageOps
except Exception:  # pragma: no cover
    Image = ImageOps = None

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "..", "assets", "report_template.html")
CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫"
NOTE_GROUPS = [("vocab", "Từ vựng & cụm hay"), ("structure", "Cấu trúc hay"),
               ("natural", "Nghe tự nhiên"), ("watch", "Cần chú ý")]
ZONES = {
    "writing": (200, [(0, "<A1"), (30, "A1"), (70, "A2"), (120, "B1"), (150, "B2"), (180, "C1")]),
    "speaking": (200, [(0, "<A1"), (50, "A1"), (90, "A2"), (120, "B1"), (160, "B2"), (180, "C1")]),
    "listening": (495, [(5, "<A2"), (110, "A2"), (275, "B1"), (400, "B2"), (490, "C1")]),
    "reading": (495, [(5, "<A2"), (115, "A2"), (275, "B1"), (385, "B2"), (455, "C1")]),
}
STATUS_GLYPH = {"ok": "✓", "partial": "", "miss": "✗"}
STATUS_CLS = {"ok": "g", "partial": "y", "miss": "r"}
STATUS_WORD = {"ok": "đủ", "partial": "một phần", "miss": "thiếu"}
KINDS = ("ERROR", "UNNATURAL", "UPGRADE")
KIND_GLOSS = {"ERROR": "lỗi sai", "UNNATURAL": "chưa tự nhiên", "UPGRADE": "nên nâng cấp"}
LIGHT_WORD = {"g": "g", "green": "g", "🟢": "g", "y": "y", "yellow": "y", "🟡": "y", "r": "r", "red": "r", "🔴": "r"}
LIGHT_TEXT = {"g": "Mức tốt", "y": "Mức khá", "r": "Cần cải thiện"}  # default score.label; the light is value/max: >=80% g, 60-79% y, <60% r
SHORT_PROMPT = 900  # a text-only prompt shorter than this (chars) gets class "short" -> break-inside: avoid when printed
VI_COUNT = {1: "Một", 2: "Hai", 3: "Ba", 4: "Bốn", 5: "Năm", 6: "Sáu"}
CODE_RE = re.compile(r"\b[A-Z]{1,2}-[A-Z]{2,6}\b")  # error codes: G-NUM, V-COLL, D-TASK, R-XREF …
MARK_RE = re.compile(r"\[\[(\d+)\|(.+?)\]\]")
WARNINGS = []
WARN_BYTES = 6 * 1024 * 1024
_IMG_CACHE = {}


def attr(x) -> str:
    """HTML-escape only: for attribute values and <title>, where markup must not be added."""
    return html.escape("" if x is None else str(x), quote=True)


def esc(x) -> str:
    """HTML-escape element text, then wrap each error code (G-NUM, V-COLL …) in <span class="cd"> so it never
    wraps at the hyphen. Escape first, wrap second: the span itself must not be escaped."""
    return CODE_RE.sub(r'<span class="cd">\g<0></span>', attr(x))


def num(x):
    return int(x) if float(x).is_integer() else round(float(x), 1)


def circled(n: int) -> str:
    return CIRCLED[n - 1] if 1 <= n <= len(CIRCLED) else "(%d)" % n


def warn(msg: str) -> None:
    WARNINGS.append(msg)


def norm_kind(k) -> str:
    k = str(k or "ERROR").strip().upper()
    return k if k in KINDS else "ERROR"


def pick_light(score: dict) -> str:
    raw = str(score.get("light", "")).strip().lower()
    if raw in LIGHT_WORD:
        return LIGHT_WORD[raw]
    ratio = float(score["value"]) / float(score["max"]) if float(score["max"]) else 0
    return "g" if ratio >= 0.8 else ("y" if ratio >= 0.6 else "r")


def paragraphs(text, fmt=attr, mark=None) -> str:
    """Blank line = paragraph, single newline = <br>. `fmt` escapes; `mark` (optional) rewrites [[n|chunk]]."""
    out = []
    for p in re.split(r"\n\s*\n", str(text).replace("\r\n", "\n").strip()):
        e = fmt(p).replace("\n", "<br>")
        if mark:
            e = MARK_RE.sub(mark, e)
        out.append("<p>" + e + "</p>")
    return "".join(out)


# ---------------------------------------------------------------- images
class Ctx:
    def __init__(self, base_dir=".", image_max=1400, embed=True):
        self.base_dir, self.image_max, self.embed = base_dir, int(image_max), embed


def _sniff(raw: bytes):
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:4] == b"GIF8":
        return "image/gif"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    if raw[:2] == b"BM":
        return "image/bmp"
    head = raw[:2048].lstrip().lower()
    if head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in head):
        return "image/svg+xml"
    return None


def image_data(src, ctx: Ctx, maxside: int):
    """Resolve an image `src` -> (uri, width, height). width/height are 0 when unknown."""
    src = ("" if src is None else str(src)).strip()
    if not src:
        raise ValueError("ảnh thiếu 'src'")
    if src.startswith("data:"):
        return src, 0, 0
    if re.match(r"https?://", src, re.I):
        warn("ảnh dùng URL http(s), trang cần có mạng mới hiện ảnh: " + src)
        return src, 0, 0
    path = src[7:] if src.startswith("file://") else src
    full = os.path.normpath(path if os.path.isabs(path) else os.path.join(ctx.base_dir, path))
    if not os.path.isfile(full):
        raise ValueError("không tìm thấy file ảnh: %s (đã tìm ở %s)" % (src, full))
    if not ctx.embed:
        return src, 0, 0
    key = (full, maxside)
    if key in _IMG_CACHE:
        return _IMG_CACHE[key]
    with open(full, "rb") as fh:
        raw = fh.read()
    mime = _sniff(raw)
    if not mime:
        raise ValueError("file không phải ảnh được hỗ trợ (jpg/png/gif/webp/bmp/svg): %s" % full)
    w = h = 0
    data = raw
    if Image is not None and mime not in ("image/svg+xml", "image/gif"):
        try:
            im = Image.open(io.BytesIO(raw))
            im.load()
        except Exception as exc:
            raise ValueError("không đọc được ảnh %s (%s)" % (full, exc))
        orient = im.getexif().get(0x0112, 1) or 1
        im = ImageOps.exif_transpose(im)
        w, h = im.size
        resized = max(w, h) > maxside
        if resized:
            im.thumbnail((maxside, maxside), Image.LANCZOS)
            w, h = im.size
        has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
        buf = io.BytesIO()
        if has_alpha:
            im.convert("RGBA").save(buf, "PNG", optimize=True)
            out_mime = "image/png"
        else:
            im.convert("RGB").save(buf, "JPEG", quality=82, optimize=True, progressive=True)
            out_mime = "image/jpeg"
        data, mime = buf.getvalue(), out_mime
        if not resized and orient == 1 and mime == _sniff(raw) and len(raw) <= len(data):
            data = raw  # already smaller than our re-encode: keep the original bytes
    uri = "data:%s;base64,%s" % (mime, base64.b64encode(data).decode("ascii"))
    _IMG_CACHE[key] = (uri, w, h)
    return _IMG_CACHE[key]


def figure(src, caption, alt, ctx: Ctx, maxside=None) -> str:
    uri, w, h = image_data(src, ctx, maxside or ctx.image_max)
    dims = ' width="%d" height="%d"' % (w, h) if w and h else ""
    cap = "<figcaption>%s</figcaption>" % attr(caption) if caption else ""
    return '<figure><img src="%s" alt="%s"%s>%s</figure>' % (attr(uri), attr(caption or alt), dims, cap)


# ---------------------------------------------------------------- header / score / estimate
def header(d: dict, has_hero: bool) -> str:
    task = (d.get("prompt") or {}).get("task") if isinstance(d.get("prompt"), dict) else None
    task_h = '<p class="task">%s</p>' % attr(task) if task and task != d["title"] else ""
    pairs = [("Người học", d.get("who")), ("Ngày", d.get("date"))]
    meta = "".join("<div><dt>%s</dt><dd>%s</dd></div>" % (k, attr(v)) for k, v in pairs if v)
    meta = '<dl class="meta">%s</dl>' % meta if meta else ""
    return '<header class="band%s">%s<h1>%s</h1>%s</header>' % ("" if has_hero else " slim", task_h, attr(d["title"]), meta)


def score_html(d: dict) -> str:
    s = d.get("score")
    if not s:
        return ""
    light = pick_light(s)
    value, mx = float(s["value"]), float(s["max"])
    pct = max(0.0, min(1.0, value / mx if mx else 0))
    circ = 2 * 3.14159265 * 52
    aria = "%s%s / %s" % ("Tối đa " if s.get("ceiling") else "", num(value), num(mx))
    word = s.get("label") or (LIGHT_TEXT[light][:1].upper() + LIGHT_TEXT[light][1:])
    chips = []
    if s.get("lean"):
        chips.append('<span class="chip %s">%s</span>' % (light, esc(s["lean"])))
    if s.get("confidence"):
        chips.append('<span class="chip">Độ tin cậy: %s</span>' % esc(s["confidence"]))
    if s.get("ceiling"):
        chips.append('<span class="chip y">Mức trần: chưa tính phát âm</span>')
    return ('<div class="score"><svg class="ring" viewBox="0 0 120 120" role="img" aria-label="%s">'
            '<circle class="ring-bg" cx="60" cy="60" r="52"/>'
            '<circle class="ring-fg %s" cx="60" cy="60" r="52" stroke-dasharray="%.1f %.1f" transform="rotate(-90 60 60)"/>'
            '<text class="rn" x="60" y="66">%s</text><text class="rm" x="60" y="86">/ %s</text></svg>'
            '<div><div class="lt %s">%s</div><div class="chips">%s</div></div></div>'
            % (attr(aria), light, pct * circ, circ, esc(num(value)), esc(num(mx)), light, esc(word), "".join(chips)))


def estimate_html(d: dict) -> str:
    e = d.get("estimate")
    if not e:
        return ""
    skill = str(e.get("skill", "")).lower()
    top, zones = ZONES.get(skill, (200, []))
    low, mid, high = float(e["low"]), float(e["mid"]), float(e["high"])

    def pc(v):
        return max(0.0, min(100.0, 100.0 * v / top))
    zhtml = ""
    for i, (start, name) in enumerate(zones):
        end = zones[i + 1][0] if i + 1 < len(zones) else top
        w = pc(end) - pc(start)
        zhtml += ('<div class="zone%s" style="left:%.1f%%;width:%.1f%%"><span>%s</span></div>'
                  % (" nw" if w < 6 else "", pc(start), w, esc(name)))
    tgt, side, tx = "", "", ""
    if e.get("target") is not None:
        t = float(e["target"])
        tcls = ""
        if abs(pc(t) - pc(mid)) < 12:  # labels would touch: push the two apart (mid one way, target the other)
            side, tcls = (" ml", " tr") if t > mid else (" mr", " tl")
        tgt = '<div class="tgt%s" style="left:%.1f%%"><i>%s</i></div>' % (tcls, pc(t), esc(num(t)))
        tx = '<span class="tx">mục tiêu %s</span>' % esc(num(t))
    ceil = ""
    if e.get("ceiling_score") is not None:
        ceil = ('<p class="estn">Chưa có bằng chứng phát âm/ngữ điệu → đây là <b>trần</b>: tối đa ≈ %s.</p>'
                % esc(num(e["ceiling_score"])))
    kind = "Theo bảng quy đổi của sách" if e.get("exact") else "Ước tính không chính thức"
    cefr = "<span>CEFR %s</span>" % esc(e["cefr"]) if e.get("cefr") else ""
    note = '<p class="estn">%s</p>' % esc(e["note"]) if e.get("note") else ""
    return ('<div class="est"><h2>Điểm %s<small>%s</small></h2>'
            '<p class="es"><b>≈ %s</b><span>khoảng %s–%s</span>%s%s</p>'
            '<div class="track" role="img" aria-label="Khoảng điểm %s đến %s">%s'
            '<div class="rng" style="left:%.1f%%;width:%.1f%%"></div>'
            '<div class="mid%s" style="left:%.1f%%"><b>%s</b></div>%s</div>%s%s</div>'
            % (esc(skill.capitalize() or "ước tính"), esc(kind), esc(num(mid)), esc(num(low)), esc(num(high)), cefr, tx,
               attr(num(low)), attr(num(high)), zhtml, pc(low), max(pc(high) - pc(low), 1), side, pc(mid), esc(num(mid)),
               tgt, ceil, note))


def hero(d: dict) -> str:
    sc, est = score_html(d), estimate_html(d)
    if not (sc or est):
        return ""
    return '<section class="hero%s">%s%s</section>' % (" two" if sc and est else "", sc, est)


def gate(d: dict) -> str:
    return '<div class="gate">%s</div>' % esc(d["gate"]) if d.get("gate") else ""


# ---------------------------------------------------------------- numbered sections: each returns (key, title, inner, sub)
def prompt_sec(d: dict, ctx: Ctx):
    p = d.get("prompt")
    if isinstance(p, str):
        p = {"text": p}
    if not p:
        return None
    task, dirs, text = p.get("task"), p.get("directions"), p.get("text")
    imgs = [({"src": i} if isinstance(i, str) else i) for i in (p.get("images") or [])]
    if not (task or dirs or text or imgs):
        return None
    collapsed = p.get("collapsed")
    if collapsed is None:
        collapsed = bool(text) and len(str(text)) > 600 and not imgs
    body = ""
    if dirs:
        body += '<p class="dir">%s</p>' % attr(dirs)
    if text:
        body += '<div class="ptxt">%s</div>' % paragraphs(text)
    if imgs:
        figs = "".join(figure(i.get("src"), i.get("caption"), "Ảnh đề %d" % n, ctx) for n, i in enumerate(imgs, 1))
        body += '<div class="figs%s">%s</div>' % (" one" if len(imgs) == 1 else (" many" if len(imgs) > 2 else ""), figs)
    cls = "pbox short" if not imgs and len(str(text or "")) < SHORT_PROMPT else "pbox"
    if collapsed:
        inner = '<details class="%s"><summary><span class="pt">%s</span><i></i></summary>%s</details>' % (cls, attr(task or "Đề bài"), body)
    else:
        head = '<p class="pt">%s</p>' % attr(task) if task else ""
        inner = '<div class="%s">%s%s</div>' % (cls, head, body)
    return ("prompt", "Đề bài", inner, "")


def submission_sec(d: dict, ctx: Ctx):
    s = d.get("submission")
    if isinstance(s, str):
        s = {"text": s}
    if not s or not s.get("text"):
        return None
    kinds = {i: norm_kind(f.get("kind")) for i, f in enumerate(d.get("fixes") or [], 1)}
    marks_on = s.get("marks", True) is not False
    seen = {"count": 0, "kinds": set()}

    def mark(mo):
        n = int(mo.group(1))
        if not marks_on:
            return mo.group(2)
        if n not in kinds:
            warn("submission: [[%d|…]] không có hàng fixes[%d] tương ứng, vẫn tô như ERROR" % (n, n))
        k = kinds.get(n, "ERROR")
        seen["count"] += 1
        seen["kinds"].add(k)
        return ('<mark class="em k-%s">%s<a href="#fix-%d" aria-label="Chú thích %d">%s</a></mark>'
                % (k, mo.group(2), n, n, circled(n)))

    def render(t):
        return paragraphs(t, attr, mark)

    text = s["text"]
    if isinstance(text, list):
        items = ""
        for n, it in enumerate(text, 1):
            it = {"text": it} if isinstance(it, str) else it
            fig = ""
            if it.get("image"):
                fig = figure(it["image"], None, it.get("label") or "Ảnh %d" % n, ctx, min(ctx.image_max, 640))
            label = '<div class="sl">%s</div>' % attr(it.get("label") or n)
            right = '<div>%s<div class="rd">%s</div></div>' % (label, render(it.get("text", "")))
            items += '<li class="si%s">%s%s</li>' % ("" if fig else " ni", fig, right)
        body = '<ol class="subs">%s</ol>' % items
    else:
        body = '<div class="rd">%s</div>' % render(text)
    meta = '<p class="smeta">%s</p>' % attr(s["meta"]) if s.get("meta") else ""
    legend = ""
    if seen["count"]:
        legend = '<p class="lg">%s</p>' % "".join(
            '<span><b class="em lgm k-%s">%s</b> %s</span>' % (k, k, KIND_GLOSS[k]) for k in KINDS if k in seen["kinds"])
    return ("submission", "Bài làm của bạn", '<div class="subm">%s%s%s</div>' % (meta, body, legend), "")


def tasks_sec(d: dict):
    items = d.get("tasks")
    if not items:
        return None
    rows = ""
    for t in items:
        st = t.get("status", "ok")
        st = st if st in STATUS_GLYPH else "ok"
        ev = '<div class="ev">%s</div>' % esc(t["evidence"]) if t.get("evidence") else ""
        cls = STATUS_CLS[st]
        rows += ('<li class="tk"><span class="st %s" aria-hidden="true">%s</span><div><div class="th"><span>%s</span>'
                 '<span class="sw %s">%s</span></div>%s</div></li>' % (cls, STATUS_GLYPH[st], esc(t["text"]), cls, STATUS_WORD[st], ev))
    return ("tasks", "Đề yêu cầu gì", '<ul class="tks">%s</ul>' % rows, "")


def bars_sec(spec, key, title, sub=""):
    """`spec` is a list of bars, or {title, items, note}: title replaces the default heading, note the default subtitle."""
    if isinstance(spec, dict):
        items, title, sub = spec.get("items"), spec.get("title") or title, spec.get("note") or sub
    else:
        items = spec
    if not items:
        return None
    rows = ""
    for it in items:
        mx = float(it["max"])
        pct = max(0.0, min(100.0, 100.0 * float(it["value"]) / mx if mx else 0))
        cls = "g" if pct >= 80 else ("y" if pct >= 60 else "r")
        val = "%s/%s" % (num(it["value"]), num(mx)) if mx != 100 else "%s%%" % num(it["value"])
        n = '<div class="n">%s</div>' % esc(it["note"]) if it.get("note") else ""
        rows += ('<div class="bar"><span>%s</span><div class="t"><i class="%s" style="width:%.0f%%"></i></div>'
                 '<span class="v">%s</span>%s</div>' % (esc(it["name"]), cls, pct, esc(val), n))
    return (key, title, '<div class="bars">%s</div>' % rows, sub)


def priorities_sec(d: dict):
    items = d.get("priorities")
    if not items:
        return None
    lis = ""
    for p in items:
        gain = '<span class="gain">%s</span>' % esc(p["gain"]) if p.get("gain") else ""
        lis += "<li><div>%s%s</div></li>" % (esc(p["text"]), gain)
    word = VI_COUNT.get(len(items))
    return ("priorities", "%s ưu tiên" % word if word else "Ưu tiên", '<ol class="pr">%s</ol>' % lis, "")


def fixes_sec(d: dict):
    items = d.get("fixes")
    if not items:
        return None
    rows = ""
    for i, f in enumerate(items, 1):
        kind = norm_kind(f.get("kind"))
        code = '<span class="code">%s</span>' % esc(f["code"]) if f.get("code") else ""
        why = '<p class="why">%s</p>' % esc(f["why"]) if f.get("why") else ""
        rows += ('<div class="fx" id="fix-%d"><span class="nb k-%s">%s</span><div>'
                 '<div class="hd"><span class="kd k-%s">%s</span>%s</div>'
                 '<div class="cmp"><div><div class="lab">Bạn viết/nói</div><del>%s</del></div>'
                 '<div><div class="lab">Sửa</div><ins>%s</ins></div></div>%s</div></div>'
                 % (i, kind, circled(i), kind, kind, code, esc(f.get("you", "")), esc(f.get("fix", "")), why))
    return ("fixes", "Sửa đúng chỗ sai", '<div class="fxs">%s</div>' % rows, "")


def model_sec(d: dict):
    m = d.get("model")
    if not m:
        return None
    notes = d.get("notes", [])
    types = {int(n["n"]): n.get("type", "vocab") for n in notes if n.get("n") is not None}

    def sub(mo):
        n = int(mo.group(1))
        return '<mark class="mk t-%s">%s<sup>%s</sup></mark>' % (types.get(n, "vocab"), mo.group(2), circled(n))
    body = paragraphs(m["text"], esc, sub)
    groups = ""
    for t, title in NOTE_GROUPS:
        ns = [n for n in notes if n.get("type", "vocab") == t]
        if not ns:
            continue
        inner = ""
        for n in ns:
            no = circled(int(n["n"])) if n.get("n") is not None else "•"
            head = "<b>%s</b>" % esc(n["chunk"]) if n.get("chunk") else ""
            vi = ' <span class="vi">— %s</span>' % esc(n["vi"]) if n.get("vi") else ""
            why = "<div>%s</div>" % esc(n["why"]) if n.get("why") else ""
            you = '<div class="you">%s</div>' % esc(n["you"]) if n.get("you") else ""
            inner += '<div class="note"><span class="no2">%s</span><div>%s%s%s%s</div></div>' % (no, head, vi, why, you)
        groups += '<div class="ng t-%s"><h3>%s</h3>%s</div>' % (t, esc(title), inner)
    label = re.sub(r"^\s*Bài mẫu\s*[·\-–—:]?\s*", "", str(m.get("label", "")))
    return ("model", "Bài mẫu", '<div class="model">%s</div><div class="ngs">%s</div>' % (body, groups), label)


def resolve_answer(it: dict, idx: int) -> int:
    opts = it["options"]
    ans = it["answer"]
    if isinstance(ans, str) and len(ans.strip()) == 1 and ans.strip().upper() in "ABCD"[:len(opts)]:
        return "ABCD".index(ans.strip().upper())
    if isinstance(ans, str) and ans in opts:
        return opts.index(ans)
    raise ValueError("workout item %d: 'answer' must be a letter A–D that exists in options (got %r)" % (idx, ans))


def workout_sec(d: dict):
    w = d.get("workout")
    if not w or not w.get("items"):
        return None
    qs = ""
    for i, it in enumerate(w["items"], 1):
        kind = it.get("kind", "mcq")
        tag = {"mcq": "Trắc nghiệm", "fix": "Sửa lỗi", "write": "Tự viết"}.get(kind, "Bài tập")
        rev = '<span class="tg rev">ôn lại</span>' if it.get("review") else ""
        head = '<div class="qh"><span class="tg">%s</span>%s<b>%d.</b> %s</div>' % (tag, rev, i, esc(it["q"]))
        why = '<div class="why2" hidden>%s</div>' % esc(it.get("why", ""))
        if kind == "mcq":
            ok = resolve_answer(it, i)
            buttons = "".join('<button class="opt" type="button" data-ok="%d"><span class="l">%s</span><span>%s</span></button>'
                              % (1 if j == ok else 0, "ABCD"[j], esc(o)) for j, o in enumerate(it["options"]))
            qs += '<div class="q mcq">%s<div class="opts">%s</div>%s</div>' % (head, buttons, why)
        else:
            tid = "ans%d" % i
            qs += ('<div class="q">%s<button class="btn reveal" type="button" data-t="%s">Xem đáp án</button>'
                   '<div class="why2" id="%s" hidden><b>%s</b><br>%s</div></div>' % (head, tid, tid, esc(it["answer"]), esc(it.get("why", ""))))
    pick = '<p class="wfy">%s</p>' % esc(w["why"]) if w.get("why") else ""
    inner = (pick + '<p class="score-line" id="wscore" aria-live="polite"></p>' + qs +
             '<button class="btn" id="wreset" type="button">Làm lại từ đầu</button>')
    sub = "Trọng tâm: " + " · ".join(w["focus"]) if w.get("focus") else ""
    return ("workout", "Bài tập", inner, sub)


def workout_key(d: dict) -> str:
    """Print-only answer key (last page of the PDF): the workout body prints questions and options only, so every
    item's number, answer and explanation are listed here. display:none on screen (see .print-only in the template)."""
    w = d.get("workout")
    if not w or not w.get("items"):
        return ""
    rows = ""
    for i, it in enumerate(w["items"], 1):
        kind = it.get("kind", "mcq")
        tag = {"mcq": "Trắc nghiệm", "fix": "Sửa lỗi", "write": "Tự viết"}.get(kind, "Bài tập")
        if kind == "mcq":
            k = resolve_answer(it, i)
            ans = "<b>%s.</b> %s" % ("ABCD"[k], esc(it["options"][k]))
        else:
            ans = esc(it["answer"])
        why = '<p class="kw">%s</p>' % esc(it["why"]) if it.get("why") else ""
        rows += '<li class="ki"><span class="kn">%d</span><div><p class="ka"><span class="tg">%s</span>%s</p>%s</div></li>' % (i, tag, ans, why)
    focus = "Trọng tâm: " + " · ".join(esc(c) for c in w["focus"]) + ". " if w.get("focus") else ""
    return ('<section class="print-only key" aria-label="Đáp án bài tập"><p class="eb">Phụ lục</p><h2>Đáp án bài tập</h2>'
            '<p class="ks">%sLàm xong các câu ở mục Bài tập rồi mới đối chiếu.</p><div class="kc"><ol>%s</ol></div></section>' % (focus, rows))


def extra_secs(d: dict):
    out = []
    for s in d.get("sections", []):
        lis = "".join("<li>%s</li>" % esc(x) for x in s.get("items", []))
        out.append(("extra", s["title"], '<ul class="bl">%s</ul>' % lis, ""))
    return out


def tail_secs(d: dict):
    out = []
    if d.get("retry"):
        out.append(("retry", "Làm lại", '<p class="retry">%s</p>' % esc(d["retry"]), ""))
    if d.get("log"):
        out.append(("log", "Error log", '<p class="logp">%s</p>' % esc(d["log"]), ""))
    return out


def footer(d: dict) -> str:
    foot = d.get("footer") or ("Điểm trong báo cáo là ước tính KHÔNG CHÍNH THỨC của người chấm AI theo tiêu chí ETS công bố, "
                               "không phải điểm thi thật. Đề luyện do AI tạo là “ETS-style practice (AI-generated)”.")
    return '<p class="foot">%s</p>' % esc(foot)


def build(d: dict, base_dir=".", image_max=1400, embed=True) -> str:
    if "title" not in d:
        raise ValueError("missing required key: title")
    if "score" in d:
        for key in ("value", "max"):
            if key not in d["score"]:
                raise ValueError("score.%s is required" % key)
    ctx = Ctx(base_dir, image_max, embed)
    secs = [prompt_sec(d, ctx), submission_sec(d, ctx), tasks_sec(d),
            bars_sec(d.get("criteria"), "criteria", "Theo tiêu chí", "chỉ để tham khảo; ETS chỉ cho một điểm cho cả câu"),
            bars_sec(d.get("parts"), "parts", "Theo Part"),
            priorities_sec(d), fixes_sec(d), model_sec(d), workout_sec(d)] + extra_secs(d) + tail_secs(d)
    html_secs = ""
    for n, (key, title, inner, sub) in enumerate((s for s in secs if s), 1):
        subh = '<p class="sub">%s</p>' % esc(sub) if sub else ""
        html_secs += ('<section class="sec sec-%s"><h2><span class="no">%02d</span><span class="tt">%s</span></h2>%s%s</section>'
                      % (key, n, esc(title), subh, inner))
    hero_h = hero(d)
    body = header(d, bool(hero_h)) + '<div class="bd">' + hero_h + gate(d) + html_secs + footer(d) + workout_key(d) + "</div>"
    with open(TEMPLATE, encoding="utf-8") as fh:
        tpl = fh.read()
    return tpl.replace("<!--TITLE-->", attr(d["title"])).replace("<!--BODY-->", body)


# ---------------------------------------------------------------- PDF
def find_chromium():
    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"):
        p = shutil.which(name)
        if p:
            return p
    inner = ("chrome-linux/chrome", "chrome-linux/headless_shell", "chrome-win/chrome.exe",
             "chrome-mac/Chromium.app/Contents/MacOS/Chromium")
    for root in (os.environ.get("PLAYWRIGHT_BROWSERS_PATH"), "/opt/pw-browsers"):
        if not root or not os.path.isdir(root):
            continue
        for p in sorted(glob.glob(os.path.join(root, "chromium*"))):
            if os.path.isfile(p) and os.access(p, os.X_OK):
                return p
            if os.path.isdir(p):
                for rel in inner:
                    q = os.path.join(p, rel)
                    if os.path.isfile(q) and os.access(q, os.X_OK):
                        return q
    return None


def _pdf_ok(path):
    try:
        with open(path, "rb") as fh:
            return fh.read(5) == b"%PDF-"
    except OSError:
        return False


def render_pdf(html_path: str, pdf_path: str):
    """-> (ok, how). A4, backgrounds on, no header/footer. ok is None when no Chromium could be found."""
    url = "file://" + os.path.abspath(html_path)
    exe = find_chromium()
    if exe:
        with tempfile.TemporaryDirectory(prefix="toeic-pdf-") as prof:  # throw-away browser profile, removed on exit
            try:
                cmd = [exe, "--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--no-pdf-header-footer",
                       "--print-to-pdf-no-header", "--user-data-dir=" + prof, "--print-to-pdf=" + os.path.abspath(pdf_path), url]
                subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
            except (OSError, subprocess.SubprocessError):
                pass
        if _pdf_ok(pdf_path):
            return True, exe
    try:  # last resort: the python playwright package (its own browser, or the executable found above)
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path=exe) if exe else pw.chromium.launch()
            pg = br.new_page()
            pg.goto(url)
            pg.pdf(path=pdf_path, format="A4", print_background=True, display_header_footer=False, prefer_css_page_size=True)
            br.close()
        if _pdf_ok(pdf_path):
            return True, "playwright"
    except Exception:
        pass
    return (False if exe else None), exe


def pdf_pages(path):
    try:
        with open(path, "rb") as fh:
            return len(re.findall(rb"/Type\s*/Page[^s]", fh.read()))
    except OSError:
        return 0


# ---------------------------------------------------------------- sample
def _sample_svg() -> str:
    seats = "".join('<circle cx="%d" cy="%d" r="6"/>' % (70 + c * 36, 92 + r * 30) for r in range(3) for c in range(6))
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#eef2f7"/>'
           '<rect x="14" y="14" width="292" height="172" fill="#fff" stroke="#1b3355" stroke-width="3"/>'
           '<rect x="100" y="28" width="120" height="14" fill="#1b3355"/>'
           '<text x="160" y="62" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#1b3355">projector screen</text>'
           '<g fill="#9fb4d0">%s</g>'
           '<text x="160" y="178" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#566275">Room B · 18 seats</text></svg>' % seats)
    return "data:image/svg+xml;utf8," + quote(svg, safe="/:=;,")


SAMPLE = {
    "title": "Writing Q6 — E-mail",
    "who": "Minh Tran",
    "date": "2026-10-06",
    "score": {"value": 3, "max": 4, "light": "y", "lean": "chắc 3", "confidence": "Cao"},
    "gate": "Chặn ở 4, còn 2 việc: thiếu câu hỏi thứ hai · lỗi ngữ pháp nằm ở 3 câu, chưa phải lỗi lẻ.",
    "estimate": {"skill": "writing", "low": 120, "mid": 130, "high": 140, "cefr": "B1", "target": 150,
                 "note": "Ước tính từ bài này cùng điểm các câu khác trong thẻ tiến độ; sai số ±10."},
    "prompt": {
        "task": "Writing Q6 — Respond to an e-mail",
        "directions": "Directions: Read the e-mail. Respond as if you are a department manager. In your e-mail, ask TWO questions and make ONE request.",
        "text": ("From: Karen Moore, Event Coordinator\nTo: All department managers\nSubject: Annual training day — room requests\n\n"
                 "Our annual training day will be held on October 24. Please let me know which room your team would like to use "
                 "and how many people will attend. I will confirm the room assignments by the end of this week."),
        "images": [{"src": _sample_svg(), "caption": "Room B: sơ đồ phòng (hình minh họa; đề có ảnh thì thêm vào đây)"}],
    },
    "submission": {
        "meta": "9 phút · ~45 từ · gõ máy",
        "text": ("Dear Ms. Moore,\n\nWe want to use Room B for [[1|15 peoples]]. [[2|Could you tell me the room have a projector?]] "
                 "Please send me the schedule before Friday.\n\n[[4|Because we have 15 people, so we need a projector]] "
                 "and [[3|my team need]] time to prepare.\n\nBest regards,\nMinh Tran"),
    },
    "tasks": [
        {"text": "Ask TWO questions", "status": "partial", "evidence": "Mới có một câu hỏi, và câu đó sai ngữ pháp: “Could you tell me the room have a projector?”"},
        {"text": "Make ONE request", "status": "ok", "evidence": "“Please send me the schedule before Friday.”"},
        {"text": "Giọng điệu lịch sự, hợp người đọc", "status": "ok", "evidence": "Có lời cảm ơn mở đầu và “Best regards”."},
    ],
    "criteria": [
        {"name": "Đủ việc đề yêu cầu", "value": 2.5, "max": 4},
        {"name": "Mạch lạc & giọng điệu", "value": 3, "max": 4},
        {"name": "Ngữ pháp", "value": 2, "max": 4, "note": "Lỗi lặp: số ít/số nhiều, hòa hợp chủ–vị"},
        {"name": "Từ vựng & cụm từ", "value": 3, "max": 4},
    ],
    "priorities": [
        {"text": "Thêm câu hỏi thứ hai, viết thành một câu riêng để giám khảo dễ thấy.", "gain": "3 → 4"},
        {"text": "Sửa hai lỗi lặp lại: people không thêm -s, và chủ ngữ số ít (the room, my team) thì động từ thêm -s (has, needs)."},
        {"text": "Câu hỏi gián tiếp giữ trật tự câu khẳng định: Could you tell me whether the room has …?"},
    ],
    "fixes": [
        {"you": "15 peoples", "fix": "15 people (hoặc 15 attendees)", "kind": "ERROR", "code": "G-NUM", "why": "people đã là số nhiều, không thêm -s."},
        {"you": "Could you tell me the room have a projector?", "fix": "Could you tell me whether the room has a projector?",
         "kind": "ERROR", "code": "G-SENT · G-SVA", "why": "Câu hỏi gián tiếp cần whether/if; chủ ngữ số ít → has."},
        {"you": "my team need", "fix": "my team needs", "kind": "UNNATURAL", "code": "G-SVA", "why": "Tiếng Anh-Anh chấp nhận team need, nhưng đề TOEIC theo kiểu Mỹ dùng số ít. Chọn một kiểu và giữ nguyên cả bài."},
        {"you": "Because we have 15 people, so we need a projector", "fix": "We expect 15 attendees, so we will need a projector", "kind": "ERROR", "code": "G-CONN", "why": "Tiếng Anh không dùng cả because lẫn so trong một câu, chỉ giữ một từ."},
    ],
    "model": {
        "label": "Bài mẫu · mức B2 · dựa trên ý của bạn (≈ 75 từ)",
        "text": ("Dear Ms. Moore,\n\n[[1|Thank you for your e-mail.]] [[2|We expect about 15 attendees]], [[3|so]] we will need a projector and a microphone.\n\n"
                 "[[4|Could you let me know whether]] Room B [[5|is equipped with]] a projector? Also, could you tell me how early we can enter the room to set up?\n\n"
                 "[[6|I would appreciate it if you could]] send me the final schedule by Friday, as my team needs time to prepare.\n\nBest regards,\nMinh Tran"),
    },
    "notes": [
        {"n": 1, "type": "natural", "chunk": "Thank you for your e-mail.", "why": "Khi trả lời thư: cảm ơn một câu rồi vào việc. “I am writing to…” chỉ dùng khi mở thư mới."},
        {"n": 2, "type": "vocab", "chunk": "attendees", "vi": "người tham dự", "why": "Gọn hơn “people who attend”. Báo số người: expect + số + attendees."},
        {"n": 3, "type": "natural", "chunk": "…, so we will need…", "why": "Nối nguyên nhân với kết quả bằng một chữ so. Tránh “Because…, so…” (dịch từ “Bởi vì… nên…”)."},
        {"n": 4, "type": "structure", "chunk": "Could you let me know whether + S + V?", "vi": "câu hỏi gián tiếp lịch sự",
         "why": "Sau whether giữ trật tự câu khẳng định (whether Room B has…). Dùng cho yêu cầu “ask TWO questions”."},
        {"n": 5, "type": "vocab", "chunk": "be equipped with", "vi": "được trang bị", "why": "Hỏi về thiết bị của phòng: Room B is equipped with a projector."},
        {"n": 6, "type": "structure", "chunk": "I would appreciate it if you could + V", "vi": "lời nhờ lịch sự",
         "why": "Khớp “make ONE request”. Dùng if + could, không dùng will."},
        {"type": "watch", "why": "Hai câu hỏi và một lời nhờ, mỗi việc nằm trong một câu riêng, vì giám khảo đọc rất nhanh."},
        {"type": "watch", "why": "Đừng học thuộc cả bài, vì ETS có thể xem xét những bài giống nhau. Chỉ cần nhớ thứ tự: cảm ơn, báo thông tin, hai câu hỏi, một lời nhờ, rồi chào."},
        {"type": "watch", "why": "Khoảng 75 từ là đủ cho Q6–7. Dành 2 phút cuối để soát số ít, số nhiều và đuôi -s."},
    ],
    "workout": {
        "focus": ["G-NUM", "G-SVA"],
        "why": "Chọn vì: G-SVA ×1 hôm nay (+6 trước) · G-NUM ×1 (+5)",
        "items": [
            {"kind": "mcq", "q": "The HR department received several ___ about the new policy.",
             "options": ["informations", "information", "inquiries", "inquiry"], "answer": "C",
             "why": "several + danh từ đếm được số nhiều → inquiries. information không đếm được: không thêm -s, không dùng với several."},
            {"kind": "mcq", "q": "Everyone on the sales team ___ invited to the workshop.",
             "options": ["are", "is", "were", "have been"], "answer": "B", "why": "everyone / each / every + động từ số ít."},
            {"kind": "fix", "q": "We need three more equipments for the new office.", "answer": "We need three more pieces of equipment for the new office.",
             "why": "equipment không đếm được: không -s; muốn đếm dùng pieces of equipment."},
            {"kind": "fix", "q": "The manager of the two branches are traveling this week.", "answer": "The manager of the two branches is traveling this week.",
             "why": "Chủ ngữ chính là manager (số ít), không phải branches."},
            {"kind": "write", "q": "Viết 1 câu hiện tại đơn dùng “each manager” và “need”.", "answer": "Each manager needs a laptop for the training.",
             "why": "each + danh từ số ít → needs."},
            {"kind": "mcq", "review": True, "q": "Ms. Park works as ___ accountant at a logistics firm.", "options": ["a", "an", "the", "(không mạo từ)"],
             "answer": "B", "why": "accountant bắt đầu bằng âm nguyên âm → an."},
        ],
    },
    "retry": "Viết lại email từ đầu, không nhìn bản mẫu: đủ 2 câu hỏi + 1 lời nhờ. Gửi mình để chấm lại.",
    "log": "G-NUM ×1 · G-SVA ×2 · G-SENT ×1 · V-COLL ×1",
}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("json_file", nargs="?", help="report JSON; '-' or /dev/stdin reads a pipe")
    ap.add_argument("-o", "--output")
    ap.add_argument("--sample", action="store_true", help="print an example JSON and exit")
    ap.add_argument("--pdf", metavar="OUT.pdf", help="also render an A4 PDF with a headless Chromium (exit 2 if none is found)")
    ap.add_argument("--image-max", type=int, default=1400, metavar="N", help="longest side of embedded images in px (default 1400)")
    ap.add_argument("--no-embed", action="store_true", help="keep image paths instead of embedding them (debugging)")
    a = ap.parse_args()
    if a.sample:
        print(json.dumps(SAMPLE, ensure_ascii=False, indent=2))
        return
    if not a.json_file:
        ap.error("need a JSON file (or --sample)")
    stdin = a.json_file in ("-", "/dev/stdin")
    base_dir = os.getcwd() if stdin else os.path.dirname(os.path.abspath(a.json_file))
    try:
        if stdin:
            data = json.load(sys.stdin)
        else:
            with open(a.json_file, encoding="utf-8") as fh:
                data = json.load(fh)
        page = build(data, base_dir=base_dir, image_max=a.image_max, embed=not a.no_embed)
    except KeyError as exc:
        print("Lỗi dữ liệu báo cáo: thiếu khóa %s" % exc, file=sys.stderr)
        sys.exit(2)
    except (ValueError, TypeError, OSError, json.JSONDecodeError) as exc:
        print("Lỗi dữ liệu báo cáo: %s" % exc, file=sys.stderr)
        sys.exit(2)
    out = a.output or ("report.html" if stdin else os.path.splitext(a.json_file)[0] + ".html")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write(page)
    size = os.path.getsize(out)
    print(out)
    print("  %.0f KB" % (size / 1024) if size < 1024 * 1024 else "  %.1f MB" % (size / 1024 / 1024), file=sys.stderr)
    if size > WARN_BYTES:
        warn("file HTML %.1f MB (> 6 MB): hạ --image-max (vd 1000) hoặc bớt ảnh để gửi qua chat/email dễ hơn" % (size / 1024 / 1024))
    for w in WARNINGS:
        print("Cảnh báo: " + w, file=sys.stderr)
    if a.pdf:
        ok, how = render_pdf(out, a.pdf)
        if ok:
            pages = pdf_pages(a.pdf)
            print("%s  (%d trang A4, %.0f KB)" % (a.pdf, pages, os.path.getsize(a.pdf) / 1024) if pages
                  else "%s  (%.0f KB)" % (a.pdf, os.path.getsize(a.pdf) / 1024))
        else:
            print("Không xuất được PDF tự động. Hãy mở file HTML bằng Chrome hoặc Safari, chọn In (Print) rồi Lưu dưới dạng PDF.", file=sys.stderr)
            sys.exit(2)


if __name__ == "__main__":
    main()
