"""Draw the images for the bundled sample exam (mock-001).

Original simple illustrations, not photos. Run: uv run python scripts/make_sample_assets.py
Requires the dev dependency Pillow; the generated PNGs are committed so the app does not need it.
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[1] / "src" / "toeic_grader" / "sample_exams" / "mock-001"
W, H = 960, 640


def font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for name in ("DejaVuSans.ttf", "arial.ttf", "Arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def person(d: ImageDraw.ImageDraw, x: int, y: int, shirt: str, scale: float = 1.0) -> None:
    r = int(22 * scale)
    d.ellipse([x - r, y - r, x + r, y + r], fill="#f1c27d", outline="#333")
    d.rectangle(
        [x - int(30 * scale), y + r, x + int(30 * scale), y + r + int(90 * scale)],
        fill=shirt,
        outline="#333",
    )
    d.rectangle(
        [x - int(26 * scale), y + r + int(90 * scale), x - 4, y + r + int(170 * scale)],
        fill="#3b3b58",
    )
    d.rectangle(
        [x + 4, y + r + int(90 * scale), x + int(26 * scale), y + r + int(170 * scale)],
        fill="#3b3b58",
    )


def market() -> Image.Image:
    img = Image.new("RGB", (W, H), "#bfe3ff")
    d = ImageDraw.Draw(img)
    d.ellipse([820, 40, 900, 120], fill="#ffd54f")  # sun
    d.rectangle([0, 430, W, H], fill="#c9b79c")  # pavement
    d.rectangle([60, 180, 110, 430], fill="#7b5a3c")  # tree trunk
    d.ellipse([10, 80, 170, 240], fill="#4caf50")
    # stall and striped awning
    for i in range(10):
        d.rectangle(
            [260 + i * 46, 150, 306 + i * 46, 200], fill="#e53935" if i % 2 == 0 else "#ffffff"
        )
    d.rectangle([270, 200, 280, 430], fill="#6d4c41")
    d.rectangle([710, 200, 720, 430], fill="#6d4c41")
    d.rectangle([250, 330, 740, 360], fill="#8d6e63")
    person(d, 500, 230, "#43a047")  # vendor behind stall
    d.rectangle([250, 360, 740, 430], fill="#a1887f")  # stall front
    colours = ["#ff7043", "#fdd835", "#8bc34a", "#e53935", "#ab47bc"]
    for i, c in enumerate(colours):
        bx = 270 + i * 92
        d.rectangle([bx, 300, bx + 80, 335], fill="#d7ccc8", outline="#5d4037")
        for j in range(4):
            d.ellipse([bx + 4 + j * 19, 288, bx + 22 + j * 19, 306], fill=c)
    d.rectangle([600, 250, 690, 290], fill="#ffffff", outline="#333")
    d.text((610, 258), "$2 / kg", fill="#333", font=font(20))
    person(d, 820, 300, "#1e88e5")  # customer
    d.rectangle([850, 370, 890, 420], fill="#fff3e0", outline="#333")  # shopping bag
    return img


def office() -> Image.Image:
    img = Image.new("RGB", (W, H), "#eceff1")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 470, W, H], fill="#b0bec5")
    d.rectangle([40, 60, 240, 300], fill="#bbdefb", outline="#607d8b", width=6)  # window
    d.line([140, 60, 140, 300], fill="#607d8b", width=4)
    d.rectangle([360, 50, 880, 330], fill="#ffffff", outline="#37474f", width=6)  # screen
    for i, h in enumerate([80, 140, 110, 200, 170]):
        d.rectangle([420 + i * 85, 300 - h, 470 + i * 85, 300], fill="#42a5f5")
    d.text((420, 70), "Quarterly Sales", fill="#37474f", font=font(26))
    d.rectangle([880, 380, 940, 470], fill="#8d6e63")  # plant pot
    d.ellipse([860, 300, 960, 400], fill="#66bb6a")
    person(d, 250, 330, "#5c6bc0", 0.9)
    person(d, 470, 330, "#ef5350", 0.9)
    person(d, 690, 330, "#26a69a", 0.9)
    d.line([710, 390, 780, 300], fill="#26a69a", width=10)  # pointing arm
    d.rectangle([150, 430, 820, 470], fill="#795548")  # table
    for x in (210, 430, 650):
        d.polygon([(x, 430), (x + 90, 430), (x + 80, 400), (x + 10, 400)], fill="#90a4ae")
    d.ellipse([330, 410, 360, 430], fill="#ffffff", outline="#333")  # cup
    return img


def agenda() -> Image.Image:
    data = json.loads((OUT / "manifest.json").read_text("utf-8"))
    doc = next(i for i in data["items"] if i["q"] == 8)["document_data"]
    img = Image.new("RGB", (W, H), "#ffffff")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 110], fill="#1f5fbf")
    d.text((40, 22), doc["title"], fill="#ffffff", font=font(36))
    d.text((40, 70), f"{doc['date']}  ·  {doc['location']}", fill="#e3f2fd", font=font(22))
    y = 140
    for row in doc["schedule"]:
        d.text((60, y), row["time"], fill="#1f5fbf", font=font(26))
        d.text((180, y), row["session"], fill="#222222", font=font(24))
        y += 62
        d.line([60, y - 14, W - 60, y - 14], fill="#e0e0e0", width=2)
    d.text(
        (60, H - 70), f"Registration fee: {doc['registration_fee']}", fill="#222222", font=font(24)
    )
    return img


def main() -> None:
    market().save(OUT / "q3_market.png", optimize=True)
    office().save(OUT / "q4_office.png", optimize=True)
    agenda().save(OUT / "q8_agenda.png", optimize=True)
    print(f"Wrote images to {OUT}")


if __name__ == "__main__":
    main()
