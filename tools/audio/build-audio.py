#!/usr/bin/env python3
"""Připraví smyčky ruchu města do public/data/audio ze zdrojů CC0 vyjmenovaných v sources.json.

Použití: python3 -I tools/audio/build-audio.py SLOŽKA_SE_ZDROJI VÝSTUP
Potřebuje ffmpeg, numpy a scipy. Zdroje stáhne sám, ověří licenci v metadatech a otisk SHA-256.

Smyčky vznikají kruhovým překryvem úseků, takže konec na začátek navazuje přesně. Soubor má před smyčkou i za ní
0,15 s téhož periodického signálu: zpoždění, které MP3 dekodér přidá, se tak ve smyčce neprojeví.
Hlasy se skládají z překrývaných zrn 160–260 ms v náhodném pořadí. Slova ani věty z nich složit nejde, zbude jen
zabarvení davu, a jazyk nahrávky proto není poznat.
"""
import hashlib, json, os, re, subprocess, sys, urllib.parse, urllib.request
import numpy as np
from scipy.signal import butter, sosfiltfilt

RATE, PAD = 32000, 0.15
HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "audio-asset-build/1.0 (generic script)"}


def fetch(src, folder):
    path = os.path.join(folder, src["id"] + os.path.splitext(src["file"])[1])
    if not os.path.exists(path):
        if "archive" in src:
            meta = json.load(urllib.request.urlopen(urllib.request.Request("https://archive.org/metadata/" + src["archive"], headers=UA)))
            assert "publicdomain/zero" in meta["metadata"]["licenseurl"], src["id"] + ": licence není CC0"
            url = "https://archive.org/download/" + src["archive"] + "/" + urllib.parse.quote(src["file"])
        else:
            url = src["url"]
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r, open(path, "wb") as f:
            while (b := r.read(1 << 20)):
                f.write(b)
    digest = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if src.get("sha256") and src["sha256"] != digest:
        raise SystemExit(f"{src['id']}: jiný obsah ({digest})")
    src["sha256"] = digest
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, "f4").reshape(-1, 2).astype(np.float64)


def band(x, lo=None, hi=None, order=2):
    if lo: x = sosfiltfilt(butter(order, lo, "high", fs=RATE, output="sos"), x, axis=0)
    if hi: x = sosfiltfilt(butter(order, hi, "low", fs=RATE, output="sos"), x, axis=0)
    return x


def shelf(x, freq, db):
    """zesílí pásmo nad `freq` o `db` decibelů"""
    high = band(x, lo=freq, order=1)
    return x + high * (10 ** (db / 20) - 1)


def rms(x): return float(np.sqrt((x ** 2).mean()))


def bed(x, seconds, rng, piece=4.0, reject=80):
    """Ruch bez výrazných událostí: vybere klidné úseky, vyrovná je a kruhově prolne stejnou energií."""
    n, p = int(seconds * RATE), int(piece * RATE)
    count = round(n / (p / 2)); hop = n / count
    starts = np.arange(0, len(x) - p, RATE // 4)
    level = np.array([20 * np.log10(rms(x[s:s + p]) + 1e-9) for s in starts])
    peak = np.array([np.abs(x[s:s + p]).max() / (rms(x[s:s + p]) + 1e-9) for s in starts])
    good = starts[(level <= np.percentile(level, reject)) & (level >= np.percentile(level, 10)) & (peak <= np.percentile(peak, 70))]
    if len(good) < count: good = starts
    target = np.median([rms(x[s:s + p]) for s in good])
    out, win, last = np.zeros((n, 2)), np.sin(np.pi * (np.arange(p) + 0.5) / p)[:, None], []
    for i in range(count):
        far = [s for s in good if all(abs(s - q) > p for q in last[-6:])]
        s = int(rng.choice(far if len(far) else good)); last.append(s)
        seg = x[s:s + p] * (target / (rms(x[s:s + p]) + 1e-9)) ** 0.7
        np.add.at(out, (int(i * hop) + np.arange(p)) % n, seg * win)
    return out


def babble(sources, seconds, rng, layers):
    """Dav bez slov: zrna z náhodných míst všech zdrojů, délka kratší než dvě slabiky."""
    n, out = int(seconds * RATE), np.zeros((int(seconds * RATE), 2))
    # Pískání a cvaknutí by se ve smyčce okatě opakovalo, zrna s nárazem ve výškách se vynechají.
    sharp = [np.sqrt(np.convolve((band(x, lo=4500) ** 2).mean(1), np.ones(800) / 800, "same")) for x in sources]
    for layer in range(layers):
        x, edge = sources[layer % len(sources)], sharp[layer % len(sources)]
        x, limit = x / rms(x), 1.8 * np.median(edge)
        pos = rng.integers(0, n); end = pos + n
        while pos < end:
            p = int(rng.uniform(0.16, 0.26) * RATE)
            for _ in range(20):
                s = int(rng.integers(0, len(x) - p))
                if edge[s:s + p].max() < limit: break
            grain = x[s:s + p, ::-1] if rng.random() < 0.5 else x[s:s + p]
            np.add.at(out, (pos + np.arange(p)) % n, grain * np.sin(np.pi * (np.arange(p) + 0.5) / p)[:, None])
            pos += p // 2
    return out


def hits(x, count, length, rng, lo=200, spacing=0.6):
    """Samostatné údery (sklo, porcelán, kov): najde náběhy a vyřízne je s doznívajícím koncem."""
    m = np.abs(band(x, lo=lo)).max(1); w = RATE // 100
    env = m[:len(m) // w * w].reshape(-1, w).max(1); th = env.max() * 0.25
    found, i = [], 0
    while i < len(env):
        if env[i] > th: found.append(max(0, i * w - w)); i += int(spacing * 100)
        else: i += 1
    found = [s for s in found if s + int(length * RATE) <= len(x)]
    pick = rng.permutation(found)[:count]
    p = int(length * RATE); t = np.arange(p) / RATE
    fade = np.minimum(1, t / 0.002) * np.clip((length - t) / (length * 0.4), 0, 1) ** 2
    res = []
    for s in pick:
        h = band(x[s:s + p], lo=lo) * fade[:, None]
        res.append(h / np.abs(h).max())
    return res


def encode(x, path, kbps, mono=False, lufs=None):
    wav = path + ".f32"
    x.astype("f4").tofile(wav)
    base = ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", wav]
    if lufs is not None:
        log = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", wav, "-af", "ebur128=peak=sample", "-f", "null", "-"], capture_output=True, text=True).stderr
        now = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])
        gain = min(lufs - now, -2 - 20 * np.log10(np.abs(x).max()))
        base += ["-af", f"volume={gain:.3f}dB"]
    subprocess.run(base + (["-ac", "1"] if mono else []) + ["-c:a", "libmp3lame", "-b:a", f"{kbps}k", "-map_metadata", "-1", path], check=True)
    os.remove(wav)


def loop(x, path, kbps, lufs=-24, mono=False):
    p = int(PAD * RATE)
    encode(np.concatenate([x[-p:], x, x[:p]]), path, kbps, mono, lufs)
    return {"file": os.path.basename(path), "loop": [round(PAD / 2, 4), round(PAD / 2 + len(x) / RATE, 4)]}


def main(raw, out):
    os.makedirs(raw, exist_ok=True); os.makedirs(out, exist_ok=True)
    listing = json.load(open(os.path.join(HERE, "sources.json")))
    s = {k["id"]: fetch(k, raw) for k in listing}
    json.dump(listing, open(os.path.join(HERE, "sources.json"), "w"), ensure_ascii=False, indent=2)
    rng = lambda seed: np.random.default_rng(seed)
    o = lambda name: os.path.join(out, name)
    r = {}
    r["cityDay"] = loop(band(bed(s["traffic"], 24, rng(1), 5, 60), lo=45), o("city-day.mp3"), 80)
    r["cityNight"] = loop(band(bed(s["night"], 20, rng(2), 5, 70), lo=45, hi=5000), o("city-night.mp3"), 56)
    r["crowd"] = loop(band(babble([s["crowd-hall"], s["crowd-place"]], 22, rng(3), 6), lo=110), o("crowd.mp3"), 80)
    near = babble([s["restaurant"], s["crowd-place"]], 22, rng(4), 4)
    far = babble([s["crowd-hall"]], 22, rng(5), 4)
    r["market"] = loop(shelf(band(near / rms(near) + 0.8 * far / rms(far), lo=130), 1800, 5), o("market.mp3"), 80)
    r["quay"] = loop(band(bed(s["lapping"], 18, rng(6), 3, 90), lo=90, hi=3200), o("quay.mp3"), 64)
    r["rainLight"] = loop(band(bed(s["rain-light"], 18, rng(7), 4, 70), lo=180), o("rain-light.mp3"), 96)
    r["rainHeavy"] = loop(band(bed(s["rain-heavy"], 20, rng(8), 4, 70), lo=120), o("rain-heavy.mp3"), 112)
    r["gutter"] = loop(band(bed(s["gutter"], 14, rng(9), 3, 70), lo=150, hi=7000), o("gutter.mp3"), 48, mono=True)
    g = rng(10)
    sets = [hits(s["toasts"], 4, 0.9, g), hits(s["plates"], 3, 0.55, g), hits(s["tongs"], 3, 0.35, g)]
    marks, parts, at = [], [], 0.1
    parts.append(np.zeros((int(0.1 * RATE), 2)))
    for group, name in zip(sets, ("glass", "plate", "tongs")):
        for h in group:
            marks.append([name, round(at, 3), round(len(h) / RATE, 3)])
            gap = np.zeros((int(0.12 * RATE), 2)); parts += [h * 0.7, gap]; at += (len(h) + len(gap)) / RATE
    encode(np.concatenate(parts), o("market-hits.mp3"), 64, mono=True)
    r["marketHits"] = {"file": "market-hits.mp3", "marks": marks}
    print(json.dumps(r, indent=1))


main(sys.argv[1], sys.argv[2])
