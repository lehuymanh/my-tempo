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


# --- writing-001: the five pictures of Questions 1-5 ------------------------------------------

OUT_W = OUT.parent / "writing-001"


def bench() -> Image.Image:
    img = Image.new("RGB", (W, H), "#cfe8ff")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 420, W, H], fill="#8bc34a")  # grass
    d.rectangle([660, 150, 720, 430], fill="#795548")  # tree
    d.ellipse([560, 20, 820, 260], fill="#43a047")
    d.rectangle([280, 360, 620, 380], fill="#8d6e63")  # bench seat
    d.rectangle([280, 300, 620, 320], fill="#8d6e63")  # backrest
    for x in (300, 590):
        d.rectangle([x, 380, x + 12, 450], fill="#5d4037")
    person(d, 430, 250, "#ef6c00")  # sitting reader
    d.rectangle([395, 330, 465, 370], fill="#1565c0", outline="#333")  # open book
    d.line([430, 330, 430, 370], fill="#ffffff", width=2)
    return img


def bus_stop() -> Image.Image:
    img = Image.new("RGB", (W, H), "#e3f2fd")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 450, W, H], fill="#9e9e9e")  # road
    d.rectangle([0, 430, W, 450], fill="#bdbdbd")  # kerb
    d.rectangle([60, 140, 80, 430], fill="#455a64")  # stop pole
    d.rectangle([20, 110, 120, 160], fill="#1e88e5")
    d.text((38, 120), "BUS", fill="#ffffff", font=font(28))
    person(d, 170, 250, "#8e24aa")
    person(d, 260, 250, "#00897b")
    d.rectangle([420, 230, 900, 430], fill="#fbc02d", outline="#333", width=3)  # bus arriving
    for i in range(5):
        d.rectangle([440 + i * 90, 255, 510 + i * 90, 320], fill="#bbdefb", outline="#333")
    for x in (480, 820):
        d.ellipse([x - 35, 400, x + 35, 470], fill="#212121")
    return img


def cart() -> Image.Image:
    img = Image.new("RGB", (W, H), "#f5f5f5")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 470, W, H], fill="#bcaaa4")  # floor
    for i in range(4):  # warehouse shelves
        d.rectangle([40 + i * 230, 60, 230 + i * 230, 80], fill="#8d6e63")
        d.rectangle([40 + i * 230, 200, 230 + i * 230, 220], fill="#8d6e63")
    person(d, 300, 290, "#1e88e5")  # worker
    d.line([330, 360, 420, 360], fill="#1e88e5", width=12)  # arms to the handle
    d.rectangle([420, 410, 700, 430], fill="#607d8b")  # cart
    for x in (450, 670):
        d.ellipse([x - 18, 430, x + 18, 466], fill="#263238")
    for i, y in enumerate((330, 250)):
        for j in range(3 - i):
            d.rectangle(
                [440 + j * 85 + i * 40, y, 515 + j * 85 + i * 40, y + 78],
                fill="#d7a86e",
                outline="#6d4c41",
                width=3,
            )  # boxes
    return img


def desk() -> Image.Image:
    img = Image.new("RGB", (W, H), "#fff8e1")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 500, W, H], fill="#a1887f")
    d.rectangle([600, 60, 860, 260], fill="#b3e5fc", outline="#6d4c41", width=6)  # window
    d.rectangle([180, 400, 820, 430], fill="#6d4c41")  # desk
    for x in (200, 790):
        d.rectangle([x, 430, x + 14, 520], fill="#4e342e")
    person(d, 360, 240, "#c2185b")  # woman at the desk
    d.polygon([(430, 330), (590, 330), (610, 400), (450, 400)], fill="#90a4ae", outline="#333")
    d.rectangle([450, 398, 640, 404], fill="#607d8b")  # laptop
    d.rectangle([660, 360, 700, 400], fill="#ffffff", outline="#333")  # cup next to it
    d.arc([695, 368, 715, 388], 270, 90, fill="#333", width=3)
    return img


def rain() -> Image.Image:
    img = Image.new("RGB", (W, H), "#90a4ae")
    d = ImageDraw.Draw(img)
    d.rectangle([0, 470, W, H], fill="#546e7a")  # wet street
    for x in range(0, W, 240):  # buildings
        d.rectangle([x + 20, 120, x + 200, 470], fill="#78909c", outline="#455a64")
        for wy in (160, 250, 340):
            d.rectangle([x + 50, wy, x + 90, wy + 50], fill="#cfd8dc")
            d.rectangle([x + 130, wy, x + 170, wy + 50], fill="#cfd8dc")
    for i in range(70):  # rain
        x, y = (i * 137) % W, (i * 89) % 440
        d.line([x, y, x - 8, y + 26], fill="#e3f2fd", width=2)
    person(d, 480, 300, "#ffb300")
    d.pieslice([380, 190, 580, 330], 180, 360, fill="#d32f2f", outline="#333")  # umbrella
    d.line([480, 260, 480, 330], fill="#333", width=4)
    return img


def main() -> None:
    market().save(OUT / "q3_market.png", optimize=True)
    office().save(OUT / "q4_office.png", optimize=True)
    agenda().save(OUT / "q8_agenda.png", optimize=True)
    scenes = (
        ("q1_bench", bench),
        ("q2_bus", bus_stop),
        ("q3_cart", cart),
        ("q4_desk", desk),
        ("q5_rain", rain),
    )
    OUT_W.mkdir(exist_ok=True)
    for name, draw in scenes:
        draw().save(OUT_W / f"{name}.png", optimize=True)
    print(f"Wrote images to {OUT} and {OUT_W}")


if __name__ == "__main__":
    main()
