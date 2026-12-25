// Odhad lajnování z obrysu OSM, ještě před ořezem na dlaždice. Rozměry jsou v metrech.
import { pointInRing, ringArea } from './outline.mjs';

export const PITCH_SNAPSHOT = '2026-12-01T00:00:00Z';

// [délka, šířka, nejmenší rozumný obrys L/W, největší obrys L/W včetně výběhu]
const profiles = {
  soccer: [105, 68, 18, 10, 125, 95],
  basketball: [28, 15, 17, 9, 36, 23],
  tennis: [23.77, 10.97, 17, 8, 39, 20],
  volleyball: [18, 9, 12, 6, 25, 16],
  beachvolleyball: [16, 8, 12, 6, 25, 16],
  futnet: [18, 9, 10, 6, 22, 14],
  table_tennis: [2.74, 1.525, 2.4, 1.25, 3.3, 1.95],
};
const alias = new Map([['football_tennis', 'futnet'], ['nohejbal', 'futnet']]);

/** Nejtěsnější obdélník (stačí směry hran: případné nekonvexní obrysy filtrujeme níže).
 * Lokální +z = dlouhá osa. Úhel je kanonicky v [0, π), nezávisí na začátku a směru ringu. */
export function pitchRect(p) {
  if (p.length < 8 || p.length % 2 !== 0 || !p.every(Number.isFinite)) return null;
  let best = null, area = Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1];
    if (dx * dx + dz * dz < 0.01) continue;
    const h = Math.atan2(dx, dz), c = Math.cos(h), s = Math.sin(h);
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) {
      const u = c * p[k] - s * p[k + 1], v = s * p[k] + c * p[k + 1];
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0, l = v1 - v0, a = w * l;
    if (Math.min(w, l) < 0.1) continue;
    const angle = ((h + (w > l + 1e-8 ? Math.PI / 2 : 0)) % Math.PI + Math.PI) % Math.PI;
    if (a > area + 1e-6 || (Math.abs(a - area) <= 1e-6 && best && angle >= best.h)) continue;
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    best = { x: c * u + s * v, z: -s * u + c * v, h: angle, width: Math.min(w, l), length: Math.max(w, l) };
    area = a;
  }
  return best;
}

export const groundPitch = (tags) => tags.leisure === 'pitch' && tags.area !== 'no' && tags.indoor !== 'yes' &&
  !['roof', 'underground', 'indoor'].includes(tags.location) && !(Number(tags.layer) < 0);

export function fitPitch(tags, p, holes = []) {
  if (!groundPitch(tags) || holes.length) return null;
  const sports = String(tags.sport ?? '').split(';').map((s) => s.trim()).filter(Boolean);
  if (sports.includes('multi')) for (const k of Object.keys(profiles)) if (tags['sport:' + k] === 'yes') sports.push(k);
  const candidates = [...new Set(sports.map((s) => alias.get(s) ?? s))].filter((s) => Object.hasOwn(profiles, s));
  if (!candidates.length) return null;
  const r = pitchRect(p);
  if (!r || Math.abs(ringArea(p)) < r.width * r.length * 0.90) return null;
  if (!pointInRing(r.x, r.z, p)) return null;
  const c = Math.cos(r.h), s = Math.sin(r.h);
  const local = [];
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i] - r.x, z = p[i + 1] - r.z;
    local.push([c * x - s * z, s * x + c * z]);
  }
  let best = null, score = Infinity;
  for (const sport of candidates) {
    const [l, w, minL, minW, maxL, maxW] = profiles[sport];
    if (r.length < minL || r.width < minW || r.length > maxL || r.width > maxW ||
        r.length / r.width > (sport === 'soccer' ? 3 : 2.9) || r.length / r.width < (sport === 'futnet' ? 1.07 : 1.2)) continue;
    // Výběhy nemění normové rozměry. Na obrysech bez výběhu necháme malý okraj pro lajnu;
    // zmenšená hřiště zachovají proporce značení v obou osách.
    const inset = sport === 'table_tennis' ? 0.02 : 0.22;
    // Český nohejbal: dlouhý kurt dvojic/trojic nebo krátký pro jednotlivce.
    const maxLength = sport === 'futnet' && r.length < 17.5 ? 13 : l;
    const length = Math.min(maxLength, r.length - inset), width = Math.min(w, r.width - inset);
    // Pokud hrana vstoupí do obdélníku, může ho např. protínat výklenek
    // mezi vzorky. Nestačí ověřit rohy; s vnitřním středem kontrolujeme všechny hrany.
    if (local.some((a, i) => hitsRect(a, local[(i + 1) % local.length], width / 2, length / 2))) continue;
    const error = Math.abs(Math.log(r.length / l)) + Math.abs(Math.log(r.width / w));
    // Jeden hlavní plán pro víceúčelové hřiště, žádná vymyšlená soustava překrývajících se sítí.
    if (error < score || (error === score && sport < best.sport)) {
      score = error;
      best = { ...r, sport, length, width };
    }
  }
  return best;
}

/** Průnik úsečky s dvojicí rovnoběžných pásů o daných pološířkách. */
function hitsRect(a, b, x, z) {
  let lo = 0, hi = 1;
  for (const [k, h] of [[0, x], [1, z]]) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-8) {
      if (Math.abs(a[k]) > h) return false;
      continue;
    }
    const t0 = (-h - a[k]) / d, t1 = (h - a[k]) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  return true;
}

/** Půdorysy a povrchové cesty v mřížce. Nejasný překryv znamená jen povrch, ne čáry ani výbavu. */
export function pitchObstacles(roads, buildings) {
  const size = 100, cells = new Map();
  function visit(x0, z0, x1, z1, fn) {
    for (let x = Math.floor(x0 / size); x <= Math.floor(x1 / size); x++)
      for (let z = Math.floor(z0 / size); z <= Math.floor(z1 / size); z++) fn(`${x}:${z}`);
  }
  function add(p, pad, closed, holes = []) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); z0 = Math.min(z0, p[i + 1]);
      x1 = Math.max(x1, p[i]); z1 = Math.max(z1, p[i + 1]);
    }
    const item = { p, pad, closed, holes };
    visit(x0 - pad, z0 - pad, x1 + pad, z1 + pad, (key) => {
      const bucket = cells.get(key);
      if (bucket) bucket.push(item); else cells.set(key, [item]);
    });
  }
  for (const b of buildings) if (!b.minH) add(b.p, 0, true, b.holes);
  for (const r of roads) if (!r.tunnel && !r.bridge) {
    // Po úsecích: dlouhá klikatá cesta nemá zaplnit buňky celého opsaného obdélníku.
    for (let i = 0; i + 3 < r.p.length; i += 2) add(r.p.slice(i, i + 4), r.w / 2, false);
  }
  return (p) => {
    const c = Math.cos(p.h), s = Math.sin(p.h);
    const w = p.width / 2, l = p.length / 2;
    const dx = Math.abs(c) * w + Math.abs(s) * l, dz = Math.abs(s) * w + Math.abs(c) * l;
    const nearby = new Set();
    visit(p.x - dx, p.z - dz, p.x + dx, p.z + dz, (key) => {
      for (const item of cells.get(key) ?? []) nearby.add(item);
    });
    const local = (x, z) => [c * (x - p.x) - s * (z - p.z), s * (x - p.x) + c * (z - p.z)];
    for (const { p: outer, pad, closed, holes } of nearby) {
      // Tribuny mohou mít uprostřed dvůr (např. Letná). Dvůr není půdorys stavby.
      if (closed && pointInRing(p.x, p.z, outer) && !holes.some((q) => pointInRing(p.x, p.z, q))) return true;
      for (const q of [outer, ...holes]) for (let i = 0; i < q.length - (closed ? 0 : 2); i += 2) {
        const j = (i + 2) % q.length;
        if (hitsRect(local(q[i], q[i + 1]), local(q[j], q[j + 1]), w + pad, l + pad)) return true;
      }
    }
    return false;
  };
}
