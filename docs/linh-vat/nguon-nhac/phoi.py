"""phoi.py <bản> ...  Phối nhạc từ mẫu nhạc cụ thật (FluidR3, CC BY 3.0) + tiếng kêu CC0 (BigSoundBank) -> ra/<bản>.mp3, vòng lặp liền."""
import base64, io, json, re, sys, zlib
from pathlib import Path
import av, numpy as np
from nghe_keu import nap
sys.stdout.reconfigure(encoding="utf-8"); G = Path(__file__).parent; SR = 44100; (G / "ra").mkdir(exist_ok=True)
TEN = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}; FL = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]
def mid(s): m = re.match(r"([A-G])([#b]?)(-?\d)$", s); return TEN[m[1]] + (m[2] == "#") - (m[2] == "b") + 12 * (int(m[3]) + 1)
_kho, _not = {}, {}
def mau(cu, n):
    if (cu, n) not in _not:
        if cu not in _kho: _kho[cu] = dict(re.findall(r'"([A-G]b?\d)": "data:audio/mp3;base64,([^"]+)"', (G / f"tai-ve/nhac-cu/{cu}-mp3.js").read_text("utf-8")))
        x = nap(io.BytesIO(base64.b64decode(_kho[cu][f"{FL[n % 12]}{n // 12 - 1}"]))) if False else None
        with av.open(io.BytesIO(base64.b64decode(_kho[cu][f"{FL[n % 12]}{n // 12 - 1}"]))) as c:
            r = av.AudioResampler(format="flt", layout="mono", rate=SR); x = np.concatenate([g.to_ndarray().ravel() for f in c.decode(c.streams.audio[0]) for g in r.resample(f)])
        d = np.argmax(np.abs(x) > np.abs(x).max() * .02); x = x[max(0, d - 60):]; _not[cu, n] = x / (np.sqrt(np.mean(x[:int(.35 * SR)] ** 2)) + 1e-9) * .1
    return _not[cu, n]
NGAN = {"accordion", "clarinet", "tuba", "muted_trumpet", "pan_flute", "piccolo", "recorder", "whistle"}
rng = np.random.default_rng(5)
class Ban:
    def __init__(s, bpm, phach, lac=0): s.q = 60 / bpm; s.phach = phach; s.lac = lac; s.n = round(phach * s.q * SR); s.kho = np.zeros((2, s.n * 3)); s.uot = np.zeros((2, s.n * 3)); s.notes = []
    def t(s, b):  # phách -> giây, có lắc kiểu swing (nốt lẻ trễ)
        nb, le = divmod(b, 1); return (nb + (le + s.lac * (1 - abs(2 * le - 1)))) * s.q
    def dat(s, x, giay, to, trai=0., uot=.2):
        for v in (0, 1):  # hai vòng, lấy vòng hai để đuôi vang nối liền
            i = int(giay * SR) + v * s.n; y = x[:s.kho.shape[1] - i] * to; g = np.array([[np.cos((trai + 1) * np.pi / 4)], [np.sin((trai + 1) * np.pi / 4)]]) * 1.41
            s.kho[:, i:i + len(y)] += g * y; s.uot[:, i:i + len(y)] += g * y * uot
    def nt(s, cu, n, b, dai, to=1., trai=0., uot=.2, chinh=False):
        x = mau(cu, n); L = int((s.t(b + dai) - s.t(b)) * SR); x = x[:L + int(.09 * SR)].copy() if cu in NGAN else x[:max(L + int(.5 * SR), int(1.1 * SR))].copy()
        k = min(len(x), int((.08 if cu in NGAN else .3) * SR)); x[-k:] *= np.linspace(1, 0, k) ** 1.5
        s.dat(x, s.t(b) + max(0, rng.normal(.004, .004)), to * rng.uniform(.92, 1.06), trai, uot)
        if chinh: s.notes.append([n, round(b, 3), round(dai, 3)])
    def gd(s, cu, chu, to=1., trai=0., uot=.25, tu=0., dv=0, chinh=True, tron=.96):
        b = tu
        for w in chu.replace("|", " ").split():
            n, _, d = w.partition(":"); d = float(d or 1)
            if n != "-": s.nt(cu, mid(n) + dv, b, d * tron, to * (1.1 if b % 1 == 0 else .92), trai, uot, chinh)
            b += d
        assert abs(b - tu - s.phach) < 1e-6 or tu, (cu, b, s.phach)
    def quat(s, cu, hop, kieu, moi, to=.5, trai=-.35, rai=.012, uot=.15):  # hợp âm quạt kiểu ukulele
        for i, h in enumerate(hop):
            for b, chieu, v in kieu:
                ns = [mid(x) for x in (h.split('/')[-1] if b >= moi / 2 else h.split('/')[0]).split()]
                for k, n in enumerate(ns if chieu > 0 else ns[::-1]):
                    x = mau(cu, n)[:int(.42 * SR)].copy(); x[-6000:] *= np.linspace(1, 0, 6000); s.dat(x, s.t(i * moi + b) + k * rai, to * v * (1 - .06 * k), trai, uot)
    def tram(s, cu, chu, to=1.): s.gd(cu, chu, to, 0, .04, chinh=False)
    def go(s, ten, cho, to=1., trai=0., uot=.12):
        for i, b in enumerate(cho): s.dat(TRONG[ten], s.t(b) + max(0, rng.normal(.002, .002)), to * (1 if i % 2 == 0 else .82), trai, uot)
    def keu(s, ten, cho, to=1., trai=.2, uot=.25):
        for i, b in enumerate(cho): s.dat(KEU[ten][i % len(KEU[ten])], s.t(b), to, trai, uot)
    def ra(s, ten, muc=-17.):
        ir = rng.normal(size=(2, int(1.1 * SR))) * np.exp(-np.linspace(0, 7.5, int(1.1 * SR))); ir[:, :400] *= np.linspace(0, 1, 400); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True)); N = 2 ** int(np.ceil(np.log2(s.uot.shape[1] + ir.shape[1])))
        w = np.fft.irfft(np.fft.rfft(s.uot, N) * np.fft.rfft(ir, N), N)[:, :s.uot.shape[1]]; x = (s.kho + w)[:, s.n:2 * s.n]
        X = np.fft.rfft(x); f = np.fft.rfftfreq(x.shape[1], 1 / SR); X *= f ** 2 / (f ** 2 + 45 ** 2) * (1 + .25 * f ** 2 / (f ** 2 + 5000 ** 2)); x = np.fft.irfft(X, x.shape[1])
        x *= 10 ** (muc / 20) / np.sqrt(np.mean(x ** 2)); x = np.tanh(x * 1.05) / 1.05 * .97; f = G / f"ra/{ten}.mp3"; ghi(x, f)
        cao = max(s.notes)[0]; print(f"{ten}: {s.n / SR:.2f}s, đỉnh {np.abs(x).max():.2f}, rms {20 * np.log10(np.sqrt(np.mean(x ** 2))):.1f} dB, mép vòng {abs(x[:, 0] - x[:, -1]).max():.3f}, {f.stat().st_size // 1024} KB")
        return {"giay": s.n / SR, "bpm": round(60 / s.q, 2), "phach": s.phach, "not": s.notes}
def ghi(x, f, kb=112):
    with av.open(str(f), "w", format="mp3") as c:
        st = c.add_stream("libmp3lame", rate=SR); st.bit_rate = kb * 1000; st.layout = "stereo"
        for i in range(0, x.shape[1], 1152):
            fr = av.AudioFrame.from_ndarray(np.ascontiguousarray(x[:, i:i + 1152].astype(np.float32)), format="fltp", layout="stereo"); fr.sample_rate = SR; fr.pts = i
            for p in st.encode(fr): c.mux(p)
        for p in st.encode(None): c.mux(p)
def song(a, r, L): t = np.arange(int(L * SR)) / SR; return np.sin(2 * np.pi * np.cumsum(a(t)) / SR) * np.exp(-t * r)
def on(L, r, thap, cao, hat=1):
    x = np.random.default_rng(hat).normal(size=int(L * SR)); X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X *= (f > thap) * (f < cao); x = np.fft.irfft(X, len(x)); return x / np.abs(x).max() * np.exp(-np.arange(len(x)) / SR * r)
def vo():
    x = np.zeros(int(.22 * SR))
    for k, d in enumerate((0, .011, .021, .034)): y = on(.16, 38 if k == 3 else 160, 900, 5200, 3 + k); i = int(d * SR); x[i:i + len(y)] += y[:len(x) - i]
    return x * .42
TRONG = {"truong": song(lambda t: 48 + 95 * np.exp(-t * 34), 11, .32) * .62, "vo": vo(), "lac": on(.07, 60, 6000, 16000) * .16, "hat": on(.05, 95, 8000, 18000, 2) * .14, "choi": on(.17, 24, 1800, 9000, 5) * .17,
    "bung": (on(.1, 70, 1700, 3600, 6) * .5 + song(lambda t: 1500 + 0 * t, 60, .1) * .25) * .8, "cach": song(lambda t: 1750 + 0 * t, 70, .09) * .3 + on(.09, 200, 2000, 7000, 8) * .12, "ranh": song(lambda t: 420 + 0 * t, 45, .1) * .4 + on(.1, 90, 1200, 5000, 9) * .15}
def cat(ma, a, b, cao=1., to=.5):
    x = nap(G / f"tai-ve/keu/{ma}.ogg")[int(a * SR):int(b * SR)]; i = np.arange(0, len(x) - 1, cao); x = np.interp(i, np.arange(len(x)), x); k = min(900, len(x) // 5); x[:k] *= np.linspace(0, 1, k); x[-k * 2:] *= np.linspace(1, 0, k * 2)
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X[f < 180] = 0; x = np.fft.irfft(X, len(x)); return x / np.abs(x).max() * to
KEU = {"ket": [cat("0276", .36, .72, 1.12), cat("0276", .79, 1.17, 1.12), cat("0276", 1.24, 1.8, 1.12)], "mun": [cat("1475", .2, .66, 1.04), cat("1477", .32, .66), cat("1472", .38, .73)], "corgi": [cat("2954", .06, .24, 1.18), cat("2954", .41, .6, 1.24), cat("2954", 8.04, 8.24, 1.18)],
    "tho": [cat("3332", .03, .25, 1.1, .3), cat("3335", .03, .26, 1.2, .3)], "canhcut": [cat("0585", .06, .5, 1.1, .3), cat("0585", .67, 1.03, 1.1, .3)], "capy": [], "ech": [cat("0819", 5.69, 5.84, .95), cat("0819", 2.66, 2.9, .95), cat("0819", 6.1, 6.26, .95)], "gautruc": [cat("3331", .06, .18, .8, .3), cat("3335", .03, .26, .85, .3)]}
def sui(k):  # bong bóng nước
    x = np.zeros(int(.5 * SR))
    for j in range(3): y = song(lambda t: (330 + 90 * j + 40 * k) * (1 + 5 * t), 22, .16); i = int((.11 * j) * SR); x[i:i + len(y)] += y * (.5 - .1 * j)
    return x * .5
KEU["capy"] = [sui(0), sui(1)]
UK = {"C": "G4 C4 E4 C5", "Am": "A4 C4 E4 A4", "F": "A4 C4 F4 A4", "G": "G4 D4 G4 B4", "Dm": "A4 D4 F4 A4", "G7": "G4 D4 F4 B4"}; DAO = [(0, 1, 1), (1, 1, .8), (1.5, -1, .6), (2.5, -1, .7), (3, 1, .85), (3.5, -1, .6)]
def lonton():
    s = Ban(132, 32, .06); gd = "E5:.5 G5:.5 E5:.5 C5:.5 D5:.5 E5:.5 C5 | A4:.5 C5:.5 E5:.5 C5:.5 D5 G4 | F5:.5 A5:.5 F5:.5 D5:.5 E5:.5 F5:.5 D5 | G5:.5 F5:.5 E5:.5 D5:.5 C5 -:1 | E5:.5 G5:.5 C6:.5 G5:.5 A5:.5 G5:.5 E5 | A4:.5 C5:.5 E5:.5 A5:.5 G5 E5 | F5:.5 E5:.5 D5:.5 F5:.5 E5:.5 D5:.5 C5:.5 D5:.5 | E5:.5 D5:.5 B4:.5 D5:.5 C5 -:1"
    s.gd("whistle", gd, .8, .05, .3); s.gd("marimba", gd, .62, .3, .15, chinh=False); s.quat("acoustic_guitar_nylon", [UK[k] for k in "C Am F G C Am Dm".split()] + [UK["G7"] + "/" + UK["C"]], DAO, 4, .42)
    s.tram("acoustic_bass", "C3 G2 C3 G2 | A2 E2 A2 E2 | F2 C3 F2 C3 | G2 D3 G2 B2 | C3 G2 C3 G2 | A2 E2 A2 E2 | D3 A2 D3 A2 | G2 B2 C3 G2", 1.)
    s.go("vo", range(1, 32, 2), .5, .25); s.go("lac", np.arange(0, 32, .5), .9, .5); s.go("truong", range(0, 32, 2), .6); s.go("cach", [3.5, 7.5, 11.5, 19.5, 23.5, 27.5], .7, -.5); s.keu("ket", [15, 31], .75); s.keu("ket", [15.5, 31.5], .6, -.2); return s
def phodem():
    s = Ban(126, 32, .165); s.gd("clarinet", "A4:.5 C5:.5 E5 D#5:.5 E5:.5 -:1 | C5:.5 A4:.5 G#4:.5 A4:1.5 -:1 | D5:.5 F5:.5 A5 G#5:.5 A5:.5 F5 | E5:1.5 C5:.5 A4 -:1 | F5:.5 E5:.5 D#5:.5 E5:.5 C5 A4 | B4:.5 D5:.5 G#5 E5 -:1 | A5:.5 G5:.5 F#5:.5 F5:.5 E5 B4 | A4:1.5 -:2.5", .78, -.1, .3)
    s.tram("acoustic_bass", "A2 C3 E3 G3 | A2 G2 F#2 E2 | D2 F2 A2 C3 | A2 B2 C3 E3 | F2 A2 C3 D#3 | E2 G#2 B2 D3 | A2 G2 F#2 F2 | E2 G#2 A2 E2", 1.15)
    for i, h in enumerate(["G4 C5 E5", "G4 C5 E5", "F4 A4 C5", "G4 C5 E5", "A4 C5 D#5", "G#4 B4 D5", "G4 C5 E5", "G4 C5 E5"]):
        for b, v in ((1.5, 1), (3.5, .7)): [s.nt("vibraphone", mid(n), i * 4 + b, .6, .34 * v, .4, .35) for n in h.split()]
    s.gd("pizzicato_strings", "- - - A5:.5 E5:.5 | - - - E5 | - - - D5:.5 A4:.5 | - - - E5 | - - - A5 | - - - G#5:.5 B5:.5 | - - - G#5 | - - - -", .5, .5, .25, chinh=False)
    s.go("bung", range(1, 32, 2), .55, -.3, .25); s.go("choi", range(32), .55, .35); s.go("hat", [b + .5 for b in range(1, 32, 2)], .7, .35); s.keu("mun", [15, 30], .62); return s
def dieuhanh():
    s = Ban(124, 32); gd = "C5:.5 F5:.5 A5:.5 F5:.5 C6 A5 | Bb5:.5 A5:.5 G5:.5 E5:.5 C5 C5 | F5:.5 G5:.5 A5:.5 Bb5:.5 C6 A5 | Bb5:.5 D6:.5 C6:.5 Bb5:.5 G5 - | C5:.5 F5:.5 A5:.5 F5:.5 C6 A5 | Bb5:.5 C6:.5 Bb5:.5 G5:.5 E5 G5 | D6:.5 C6:.5 Bb5:.5 A5:.5 G5:.5 A5:.5 Bb5:.5 E5:.5 | F5 A5:.5 C6:.5 F5 -"
    s.gd("recorder", gd, .72, -.15, .25, tron=.8); s.gd("glockenspiel", gd, .3, .4, .3, chinh=False)
    s.tram("tuba", "F2 C2 F2 C2 | C2 G1 C2 G1 | F2 C2 F2 A1 | Bb1 F1 C2 G1 | F2 C2 F2 C2 | C2 G1 C2 E2 | Bb1 D2 C2 E2 | F2 C2 F2 -", .95)
    for i, h in enumerate(["A4 C5 F5", "Bb4 C5 E5", "A4 C5 F5", "Bb4 D5 F5/Bb4 C5 E5", "A4 C5 F5", "Bb4 C5 E5", "Bb4 D5 F5/Bb4 C5 E5", "A4 C5 F5"]):
        for b in (.5, 1.5, 2.5, 3.5): [s.nt("accordion", mid(n), i * 4 + b, .28, .3, .35, .15) for n in (h.split("/")[-1] if b > 2 else h.split("/")[0]).split()]
    s.go("choi", [b for i in range(8) for b in (i * 4 + 1, i * 4 + 1.5, i * 4 + 2.75, i * 4 + 3, i * 4 + 3.25)], 1.3, .1); s.go("truong", range(0, 32, 2), .75); s.go("ranh", range(1, 32, 2), .5, .2); s.keu("corgi", [15, 15.5, 31, 31.5], .6); return s
def vuon():
    s = Ban(148, 32); gd = "F#5:.5 -:.5 A5:.5 -:.5 D6:.5 A5:.5 F#5 | G5:.5 -:.5 B5:.5 -:.5 D6:.5 B5:.5 G5 | A5:.5 G5:.5 E5:.5 C#5:.5 E5:.5 G5:.5 A5 | F#5:.5 E5:.5 D5 - - | B5:.5 -:.5 F#5:.5 -:.5 D6:.5 C#6:.5 B5 | G5:.5 -:.5 E5:.5 -:.5 B5:.5 A5:.5 G5 | E5:.5 F#5:.5 G5:.5 A5:.5 C#6:.5 B5:.5 A5:.5 C#6:.5 | D6 A5:.5 F#5:.5 D5 -"
    s.gd("xylophone", gd, .62, .2, .2); s.gd("pizzicato_strings", gd, .75, -.25, .25, dv=-12, chinh=False)
    s.tram("tuba", "D2 A1 D2 A1 | G2 D2 G2 D2 | A1 E2 A1 C#2 | D2 A1 D2 - | B1 F#2 B1 F#2 | E2 B1 E2 B1 | A1 E2 A1 C#2 | D2 A1 D2 -", .7)
    for i, h in enumerate(["F#4 A4 D5", "G4 B4 D5", "G4 A4 C#5", "F#4 A4 D5", "F#4 B4 D5", "G4 B4 E5", "G4 A4 C#5", "F#4 A4 D5"]):
        for b in (.5, 1.5, 2.5, 3.5): [s.nt("pizzicato_strings", mid(n), i * 4 + b, .3, .34, .45, .2) for n in h.split()]
    s.go("cach", [b + .5 for b in range(0, 32, 2)], .6, -.5); s.go("ranh", range(0, 32, 2), .7, -.2); s.go("lac", np.arange(0, 32, .5), .7, .5); s.go("truong", range(0, 32, 2), .5); s.keu("tho", [14, 14.5, 15, 31], .8); return s
def chuongtuyet():
    s = Ban(162, 48); gd = "D5 G5 B5 | A5:2 F#5 | G5 B5 E6 | E6 D6 C6 | B5:2 D6 | A5 B5:.5 A5:.5 F#5 | G5 E5 G5 | A5:3 | D5 G5 B5 | A5 B5 D#6 | E6:2 B5 | G5 C6 E6 | C6 B5:.5 A5:.5 E5 | F#5 A5 C6 | B5 G5 D5 | G5:3"
    s.gd("celesta", gd, .95, .1, .4); s.gd("music_box", gd, .4, -.3, .4, dv=12, chinh=False)
    for i, h in enumerate("G2 B3,D4,G4|D2 A3,D4,F#4|E2 B3,E4,G4|C2 C4,E4,G4|G2 B3,D4,G4|D2 A3,D4,F#4|C2 C4,E4,G4|D2 A3,D4,F#4|G2 B3,D4,G4|B2 A3,D#4,F#4|E2 B3,E4,G4|C2 C4,E4,G4|A2 A3,C4,E4|D2 A3,C4,F#4|G2 B3,D4,G4|G2 B3,D4,G4".split("|")):
        a, c = h.split(); s.nt("acoustic_bass", mid(a), i * 3, 1.4, .8, 0, .1)
        for b in (1, 2): [s.nt("pizzicato_strings", mid(n), i * 3 + b, .5, .36, -.3, .3) for n in c.split(",")]
    s.nt("glockenspiel", mid("D6"), 21, 1, .3, .5, .5); s.nt("glockenspiel", mid("G6"), 22, 1, .3, .5, .5); s.nt("glockenspiel", mid("B6"), 46, 1, .3, .5, .5)
    s.go("lac", [i * 3 + b for i in range(16) for b in (1, 2)], .8, .4); s.keu("canhcut", range(0, 48, 3), .34, .35); return s
def suoiquyt():
    s = Ban(92, 32, .1); s.gd("koto", "F#5:.5 A5:.5 B5 A5:.5 F#5:.5 D5 | E5:.5 F#5:.5 A5 - F#5:.5 E5:.5 | D5:.5 E5:.5 G5 F#5:.5 E5:.5 B4 | E5:1.5 D5:.5 E5:2 | B5:.5 D6:.5 B5 A5:.5 F#5:.5 A5 | F#5:.5 A5:.5 C#6 B5:.5 A5:.5 F#5 | G5:.5 F#5:.5 E5:.5 D5:.5 E5 B4 | A4:.5 D5:.5 E5 D5:2", .8, .15, .3)
    for i, h in enumerate(["G3 B3 D4 F#4", "F#3 A3 C#4 E4", "E3 G3 B3 D4", "A3 D4 E4 G4"] * 2):
        for b, d, v in ((0, 1.4, 1), (1.5, 1, .7), (3, .9, .8)): [s.nt("electric_piano_1", mid(n), i * 4 + b, d, .36 * v, -.3, .3) for n in h.split()]
    s.gd("pan_flute", "- - - - | - - C#5:.5 E5:.5 - | - - - - | - - G5:.5 F#5:.5 E5 | - - - - | - - - - | - - - - | - - F#5:.5 A5:1.5", .45, .4, .45, chinh=False)
    s.tram("acoustic_bass", "G2:1.5 G2:.5 D3 B2 | F#2:1.5 F#2:.5 C#3 A2 | E2:1.5 E2:.5 B2 G2 | A2:1.5 A2:.5 E3 A2 | G2:1.5 G2:.5 D3 B2 | F#2:1.5 F#2:.5 C#3 A2 | E2:1.5 E2:.5 B2 G2 | A2:1.5 A2:.5 D3:2", 1.05)
    s.go("truong", [i * 4 + b for i in range(8) for b in (0, 2.5)], .8); s.go("ranh", range(1, 32, 2), .75, .15, .3); s.go("lac", np.arange(0, 32, .5), .75, .45); s.keu("capy", [7, 15, 23, 30.5], .5, -.3); return s
def daomua():
    s = Ban(118, 32); s.gd("steel_drums", "G5:.75 E5:.75 G5:.5 C6 B5:.5 A5:.5 | A5:.75 F5:.75 A5:.5 C6:2 | B5:.75 G5:.75 B5:.5 D6 C6:.5 B5:.5 | C6:.5 G5:.5 E5 -:2 | E6:.75 C6:.75 A5:.5 C6 E6 | D6:.75 C6:.75 A5:.5 F5 A5 | B5:.5 C6:.5 D6:.5 B5:.5 G5:.5 A5:.5 B5:.5 D6:.5 | C6:.75 C6:.75 C6:.5 -:2", .85, .1, .3)
    s.quat("acoustic_guitar_nylon", [UK[k] for k in "C F G C Am F G7 C".split()], [(.5, 1, .8), (1.5, 1, .9), (2.5, 1, .8), (3, -1, .5), (3.5, 1, .9)], 4, .4, .4)
    s.tram("acoustic_bass", " | ".join(f"{a}:1.5 {b}:1.5 {c}" for a, b, c in ["C3 G2 E2", "F2 C3 A2", "G2 D3 B2", "C3 G2 G2", "A2 E2 C3", "F2 C3 F2", "G2 D3 B2", "C3 G2 C3"] and [x.split() for x in ["C3 G2 E2", "F2 C3 A2", "G2 D3 B2", "C3 G2 G2", "A2 E2 C3", "F2 C3 F2", "G2 D3 B2", "C3 G2 C3"]]), 1.1)
    s.gd("marimba", " | ".join(["E4:.5 G4:.5 C5:.5 G4:.5 E4:.5 G4:.5 C5:.5 G4:.5", "F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 A4:.5 C5:.5 A4:.5", "G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 B4:.5 D5:.5 B4:.5", "E4:.5 G4:.5 C5:.5 G4:.5 E4:.5 G4:.5 C5:.5 G4:.5", "E4:.5 A4:.5 C5:.5 A4:.5 E4:.5 A4:.5 C5:.5 A4:.5", "F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 A4:.5 C5:.5 A4:.5", "G4:.5 B4:.5 D5:.5 B4:.5 F4:.5 B4:.5 D5:.5 B4:.5", "E4:.5 G4:.5 C5:.5 G4:.5 E4:.5 G4:.5 C5:.5 G4:.5"]), .34, -.45, .2, chinh=False)
    s.go("truong", range(32), .65); s.go("cach", [i * 4 + b for i in range(8) for b in (0, .75, 1.5, 2.5, 3)], .55, -.5); s.go("lac", np.arange(0, 32, .25), .6, .5); s.go("vo", [i * 4 + b for i in range(8) for b in (1.5, 3)], .3, .3); s.keu("ech", [14, 14.75, 15.5, 30, 30.75, 31.25], .7); return s
def rungtre():
    s = Ban(108, 32); s.gd("pan_flute", "D5 G5:.5 A5:.5 B5:2 | A5:.5 B5:.5 A5:.5 G5:.5 E5:2 | G5 E5:.5 G5:.5 A5 C6 | B5:.5 A5:.5 G5:.5 B5:.5 A5:2 | D6 B5:.5 A5:.5 B5:2 | G5:.5 A5:.5 B5:.5 D6:.5 E6:2 | D6:.5 C6:.5 B5:.5 G5:.5 A5 F#5 | G5:3 -", .8, .1, .4)
    A = {"G": "G4 B4 D5 G5 D5 B4 D5 B4", "Em": "E4 G4 B4 E5 B4 G4 B4 G4", "C": "C4 E4 G4 C5 G4 E4 G4 E4", "CD": "C4 E4 G4 C5 D4 F#4 A4 D5", "D": "D4 F#4 A4 D5 A4 F#4 A4 F#4"}
    s.gd("kalimba", " | ".join(" ".join(n + ":.5" for n in A[k].split()) for k in "G Em C D G Em CD G".split()), .7, -.35, .3, chinh=False)
    s.gd("marimba", "G3:1.5 D4:.5 G3 B3 | E3:1.5 B3:.5 E3 G3 | C4:1.5 G3:.5 C4 E3 | D3:1.5 A3:.5 D3 F#3 | G3:1.5 D4:.5 G3 B3 | E3:1.5 B3:.5 E3 G3 | C4 C4 D3 D3 | G3:1.5 D4:.5 G3 G3", .7, .2, .15, chinh=False)
    s.go("truong", [i * 4 + b for i in range(8) for b in (0, 1.5, 2)], .8); s.go("cach", [i * 4 + b for i in range(8) for b in (.5, 1, 2.5, 3, 3.5)], .7, .5); s.go("ranh", [i * 4 + b for i in range(8) for b in (1, 3, 3.75)], .55, -.5); s.go("lac", np.arange(0, 32, .5), .55, .4); s.keu("gautruc", [15, 15.5, 31, 31.5], .6); return s
if __name__ == "__main__":
    for k in sys.argv[1:]:
        if k == "keu":
            for n, ds in KEU.items():
                x = np.concatenate([np.concatenate([d, np.zeros(int(.07 * SR))]) for d in ds[:2]]); x = x / np.abs(x).max() * .7; ghi(np.vstack([x, x]), G / f"ra/keu-{n}.mp3", 96)
            t = np.arange(int(.32 * SR)) / SR; b = np.sin(2 * np.pi * np.cumsum(260 + 240 * t / .32 + 45 * np.sin(2 * np.pi * 17 * t)) / SR) * np.exp(-t * 9) * .5; ghi(np.vstack([b, b]), G / "ra/keu-nhac.mp3", 96)
            y = (song(lambda t: 60 + 120 * np.exp(-t * 30), 16, .25) * .6 + on(.25, 40, 300, 2500, 4) * .12); ghi(np.vstack([y, y]), G / "ra/keu-dap.mp3", 96); print("tiếng kêu xong"); continue
        s = globals()[k](); json.dump(s.ra(k), open(G / f"ra/{k}.json", "w"))
