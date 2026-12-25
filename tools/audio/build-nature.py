#!/usr/bin/env python3
"""Připraví zvuky zvířat, počasí na površích, hovoru, dronu a sportu do public/data/audio.

Použití: python3 -I tools/audio/build-nature.py SLOŽKA_SE_ZDROJI VÝSTUP
Zdroje (CC0 a CC BY) jsou v sources-nature.json, hovor vzniká ze dvou zdrojů v sources.json. Stahování, smyčky
a kódování sdílí s build-audio.py. Vypíše značky pro src/audio/natureSamples.ts.
"""
import json, os, sys
import numpy as np
from scipy.signal import istft, stft
from scipy.ndimage import uniform_filter

HERE = os.path.dirname(os.path.abspath(__file__))
# build-audio.py je skript s pomlčkou v názvu a na konci se sám spouští: vezmou se z něj jen definice.
shared = {"__file__": os.path.join(HERE, "build-audio.py"), "__name__": "shared"}
exec(open(shared["__file__"], encoding="utf8").read().rsplit("\nmain(", 1)[0], shared)
RATE, fetch, band, rms, bed, babble, encode, loop = (shared[k] for k in ("RATE", "fetch", "band", "rms", "bed", "babble", "encode", "loop"))
GAP = 0.12


def mono(x): return x.mean(1, keepdims=True).repeat(2, 1)


def denoise(x, depth=0.06, over=2.2):
    """Ztlumí stálý šum v pozadí: práh pro každý kmitočet zvlášť je úroveň tichých míst celé nahrávky."""
    f, t, z = stft(x[:, 0], RATE, nperseg=1024, noverlap=768)
    mag = np.abs(z)
    noise = np.percentile(mag, 35, axis=1, keepdims=True)
    gain = np.clip((mag - over * noise) / (mag + 1e-12), depth, 1)
    y = istft(z * uniform_filter(gain, (3, 3)), RATE, nperseg=1024, noverlap=768)[1][:len(x)]
    y = np.pad(y, (0, len(x) - len(y)))
    return np.repeat(y[:, None], 2, 1)


def cut(x, start, end, attack=0.02, release=0.08, peak=0.7):
    """Úsek s krátkým náběhem a dozníváním, všechny na stejnou špičku."""
    s = x[int(start * RATE):int(end * RATE)].copy(); n = len(s)
    a, b = max(1, int(attack * RATE)), int(release * RATE)
    s[:a] *= np.linspace(0, 1, a)[:, None]
    s[n - b:] *= (np.linspace(1, 0, b) ** 1.5)[:, None]
    return s * (peak / np.abs(s).max())


def onsets(x, count, length, lo=60, spacing=0.3, level=0.3, attack=0.002):
    """Nejčistší údery v pořadí nahrávky: od náběhu, s doznívajícím koncem."""
    m = np.abs(band(x, lo=lo)).max(1); w = RATE // 200
    env = m[:len(m) // w * w].reshape(-1, w).max(1); th = env.max() * level
    out, i = [], 0
    while i < len(env) and len(out) < count:
        if env[i] > th:
            s = max(0, (i - 1) * w) / RATE
            if s + length > len(x) / RATE: break
            out.append(cut(band(x, lo=lo), s, s + length, attack, length * 0.5)); i += int(spacing * 200)
        else: i += 1
    return out


def sprite(groups, path, kbps=64):
    marks, parts, at = {}, [np.zeros((int(0.1 * RATE), 2))], 0.1
    for name, pieces in groups.items():
        marks[name] = []
        for p in pieces:
            marks[name].append([round(at, 3), round(len(p) / RATE, 3)])
            gap = np.zeros((int(GAP * RATE), 2)); parts += [p, gap]; at += (len(p) + len(gap)) / RATE
    encode(np.concatenate(parts), path, kbps, mono=True)
    return {"file": os.path.basename(path), "seconds": round(at, 1), "marks": marks}


def pick(x, spans, lo, hi=None, clean=True, **k):
    y = band(mono(x), lo=lo, hi=hi, order=4)
    if clean: y = denoise(y)
    return [cut(y, a, b, **k) for a, b in spans]


def main(raw, out):
    os.makedirs(raw, exist_ok=True); os.makedirs(out, exist_ok=True)
    path = os.path.join(HERE, "sources-nature.json")
    listing = json.load(open(path, encoding="utf8"))
    s = {k["id"]: fetch(k, raw) for k in listing}
    json.dump(listing, open(path, "w", encoding="utf8"), ensure_ascii=False, indent=2)
    talk = {k["id"]: fetch(k, raw) for k in json.load(open(os.path.join(HERE, "sources.json"), encoding="utf8")) if k["id"] in ("restaurant", "crowd-place")}
    rng = lambda seed: np.random.default_rng(seed)
    o = lambda name: os.path.join(out, name)
    r = {}
    r["birdsSpring"] = sprite({
        "blackbird": pick(s["blackbird"], [(11, 12.9), (17.4, 19.7), (20.5, 22.4), (34.7, 36.7), (52, 53.7)], 1300),
        "chaffinch": pick(s["chaffinch"], [(7, 9.45), (16.4, 18.4), (37.9, 40.4), (47, 49.6)], 1900),
        "redstart": pick(s["redstart"], [(1.95, 3.5), (8.6, 10.2), (37, 38.6), (42.2, 43.7)], 2500),
        "nightingale": pick(s["nightingale"], [(3.1, 6.1), (19.2, 22.3), (70.1, 74.1), (80.8, 82.8), (102.1, 104.9), (113.6, 115.4)], 1300),
    }, o("birds-spring.mp3"))
    r["birdsCommon"] = sprite({
        "greatTit": pick(s["greattit"], [(7.8, 10.9), (13.1, 14.9), (36.2, 38.1), (75.3, 78.8)], 2800),
        "sparrow": pick(s["sparrows"], [(4, 5.7), (25.2, 26.6), (43, 44.8), (67.1, 68.5), (97.6, 99)], 1900),
        "robin": pick(s["robin"], [(6.3, 8.2), (12.7, 14.3), (17.2, 19.2), (49.4, 51.5), (98.2, 99.9)], 2200),
    }, o("birds-common.mp3"))
    r["birdCalls"] = sprite({
        "jackdaw": pick(s["jackdaws"], [(9.35, 10.4), (11.1, 12.3), (82, 83.2), (96.2, 97), (110.2, 111.1)], 700),
        "gull": pick(s["gull"], [(2.4, 4.4), (4.4, 6.4), (15.35, 16)], 700),
        "owl": pick(s["owl"], [(2.5, 4.1), (8.2, 10.1), (23.7, 25.3), (76.1, 78)], 500, 3300),
    }, o("bird-calls.mp3"))
    dog = band(mono(s["dog-small"]), lo=180)
    r["animals"] = sprite({
        "dogSmall": [cut(dog, a, b, 0.005) for a, b in ((0, 0.45), (10.2, 10.65), (13.5, 14.75), (16.0, 17.95), (31, 31.5))],
        "dogMedium": pick(s["dog-jasper"], [(0, 0.45), (2, 3.15), (4.35, 5.4), (6.55, 7.75)], 110, clean=False, attack=0.005),
        "dogLarge": pick(s["dog-large"], [(0, 0.58), (1.53, 2.1), (3.03, 3.6), (3.85, 4.5)], 80, clean=False, attack=0.005),
        "cat": pick(s["cat"], [(0, 1.0), (1.3, 1.95), (2.3, 2.8)], 350),
        # Jen protažené výkřiky bez slov: nahrávka je z Berlína a řeč z ní by v Praze prozradila jiný jazyk.
        "kids": pick(s["playground"], [(78.7, 79.8), (83.4, 84.9), (19.5, 20.4), (21.4, 22.1)], 450, 6500, attack=0.05, release=0.2),
    }, o("animals.mp3"))
    r["sports"] = sprite({
        "kick": [cut(band(mono(s["ball"]), lo=50), 0, 0.3, 0.001, 0.15)],
        "bounce": onsets(mono(s["dribble"]), 8, 0.19, spacing=0.17, level=0.3),
        "post": [cut(band(mono(s[k]), lo=80), 0, 1.2, 0.001, 0.8) for k in ("railing1", "railing2")],
        "metal": onsets(mono(s["pipe"]), 4, 0.5, lo=250, spacing=2.2, level=0.4),
        "plank": onsets(mono(s["board"]), 5, 0.4, spacing=0.6, level=0.35),
        "net": [cut(band(mono(s["bush"]), lo=700), a, a + 0.4, 0.03, 0.3) for a in (10.4, 18.6, 24.2)],
        "whistleShort": [cut(mono(s["refwhistle"]), 0.07, 0.95, 0.005, 0.4), cut(band(mono(s["fox40"]), lo=900), 1.85, 2.35, 0.005)],
        "whistleLong": [cut(band(mono(s["fox40"]), lo=900), 11.9, 14.35, 0.005)],
    }, o("sports.mp3"), 80)
    r["crickets"] = loop(band(mono(bed(s["crickets"], 14, rng(20), 4, 70)), lo=2600, hi=9000, order=4), o("crickets.mp3"), 48, lufs=-26, mono=True)
    r["leaves"] = loop(band(bed(s["bush"], 16, rng(21), 3, 90), lo=250), o("leaves.mp3"), 80, lufs=-26)
    r["windBare"] = loop(band(bed(s["windtrees"], 16, rng(22), 5, 80), lo=90, hi=2200), o("wind-bare.mp3"), 48, lufs=-26, mono=True)
    r["rainMetal"] = loop(band(bed(s["rain-carroof"], 16, rng(23), 4, 95), lo=110), o("rain-metal.mp3"), 80, lufs=-25)
    r["rainWood"] = loop(band(bed(s["rain-wood"], 16, rng(24), 4, 80), lo=140), o("rain-wood.mp3"), 48, lufs=-25, mono=True)
    r["bee"] = loop(band(mono(bed(s["bee"], 10, rng(25), 3, 90)), lo=120, hi=6000), o("bee.mp3"), 40, lufs=-24, mono=True)
    r["drone"] = loop(band(mono(bed(s["drone"][int(1.2 * RATE):int(4.8 * RATE)], 6, rng(26), 1.5, 100)), lo=180), o("drone.mp3"), 64, lufs=-22, mono=True)
    r["chat"] = loop(band(babble([talk["restaurant"], talk["crowd-place"]], 18, rng(27), 2), lo=160, hi=7000), o("chat.mp3"), 48, lufs=-24, mono=True)
    print(json.dumps(r))


main(sys.argv[1], sys.argv[2])
