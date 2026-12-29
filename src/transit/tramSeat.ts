// Usazení tramvaje na kolej (čistá logika): z polohy na trase GTFS a okolních kolejí z OSM vznikne souvislá osa pod celým
// vozem, na ni se postaví podvozky a z nich vyjde poloha a směr každého článku. Střed vozu sám na ose nestačí, tětiva
// trasy v oblouku podvozky vyvede z kolejí.
// Souřadnice: z článku od středu vozu dopředu, směr h = atan2(dx, dz), napříč doprava (−cos h, sin h).
import { ART_PROFILE, HISTORIC_TRAM, TRAM_TYPES, type TramKind } from './models';

/** článek vozu: konce (u kloubu uprostřed měchu) a místa, kterými drží na koleji nebo na sousedech */
export interface SeatSection { z0: number; z1: number; /** otočné podvozky nebo krajní nápravy */ bogies: readonly number[] }
export interface SeatPlan {
  half: number;
  sections: readonly SeatSection[];
  /** kloub i | i+1 stojí na podvozku, takže je sám na koleji */
  jacobs: boolean;
}
/** střed článku a jeho směr */
export interface SectionPose { x: number; z: number; h: number }
/** kolej u bodu trasy: průmět na ni a výška */
export interface RailHit { x: number; z: number; y: number }

function articulated(kind: Exclude<TramKind, 'short'>): SeatPlan {
  const half = TRAM_TYPES[kind].carLength / 2, { outer } = ART_PROFILE[kind], gap = kind === 'kt8' ? 0.52 : 0.36;
  const lens = [...outer, 2 * (half - 1) - 2 * outer.reduce((n, l) => n + l + gap, 0), ...outer.slice().reverse()], last = lens.length - 1;
  const jacobs = last === 2;
  let z1 = half - 1;
  const sections = lens.map((len, i): SeatSection => {
    const z0 = z1 - len, zc = (z0 + z1) / 2, end = i === 0 || i === last;
    const free = jacobs ? !end : kind === '52t' ? i === 2 : i % 2 === 1;
    const s = { z0: i === last ? -half : z0 - gap / 2, z1: i ? z1 + gap / 2 : half, bogies: free ? [] : [i === 0 ? zc + 0.6 : i === last ? zc - 0.6 : zc] };
    z1 = z0 - gap;
    return s;
  });
  return { half, sections, jacobs };
}
const rigid = (length: number, bogie: number): SeatPlan => ({ half: length / 2, jacobs: false, sections: [{ z0: -length / 2, z1: length / 2, bogies: [bogie, -bogie] }] });

export const TRAM_SEATS: Readonly<Record<TramKind | 'historicMotor' | 'historicTrailer', SeatPlan>> = {
  articulated: articulated('articulated'), '52t': articulated('52t'), kt8: articulated('kt8'), '15t': articulated('15t'),
  short: rigid(TRAM_TYPES.short.carLength, 3.2),
  historicMotor: rigid(HISTORIC_TRAM.motorLength, HISTORIC_TRAM.motorLength / 2 - 1.45),
  historicTrailer: rigid(HISTORIC_TRAM.trailerLength, HISTORIC_TRAM.trailerLength / 2 - 1.45),
};

/** krok osy pod vozem a přesah za čela (m) */
const STEP = 1.5, OVER = 1.5;
/** jak drahé je přeskočit mezi sousedními body osy na jinou kolej (proti vzdálenosti od trasy) */
const HOLD = 4;
/** o kolik dražší je bod koleje před průmětem nebo za ním (konec sousedního úseku), jinak by vůz v oblouku poskočil dopředu */
const ALONG = 30;
/** směr podvozku se bere z osy tolik metrů před ním a za ním */
const BASE = 1.8;

/** od jakého posunu (m) jde o přechod na jinou kolej a na jaké dráze (m) se vůz na ni převede */
const SWITCH = 0.15, GLIDE = 3;
/** za kolik sekund stojícímu vozu zbude z přechodu třetina */
const SETTLE = 0.55;
/** osa z minulého snímku: odstup koleje od trasy a zbytek nedokončeného přechodu, body od staničení `s` po STEP */
export interface AxisMemory { s: number; at: number; off: Float64Array; rest: Float64Array; /** největší zbytek přechodu (m) */ left: number }
/** paměť vozu mezi snímky; `dt` = čas od minulého usazení (s), podle něj stojící vůz dokončí přechod */
export interface SeatMemory { axis?: AxisMemory; dt?: number }

/** osa koleje pod vozem: bod v místě z vozu (0 = střed) */
export interface Axis { at(z: number): { x: number; z: number }; /** výška koleje pod středem; null = kolej v okolí není */ y: number | null }

/**
 * Osa pod vozem se středem v s: každý bod trasy má na výběr koleje v okolí (`rails`), vyhrává souvislá řada nejblíž trase.
 * Oba konce tak nemohou chytit různé souběžné koleje a na výhybce jede každý podvozek po té, kudy vede trasa.
 * `memory` = objekt vozu: kde osa oproti minulému snímku přeskočí na souběžnou kolej, vůz na ni přejede, neposkočí.
 * `anchor` = kolej pod středem vybraná jinak (přednost má kolej, která jí prochází). Bez kolejí platí trasa.
 */
export function railAxis(sample: (s: number) => readonly [number, number, number], length: number, s: number, half: number,
  rails: (x: number, z: number, h: number) => RailHit[], anchor?: RailHit, memory?: SeatMemory): Axis {
  const n = Math.ceil((half + OVER) / STEP), count = 2 * n + 1, xs = new Float64Array(count), zs = new Float64Array(count), hs = new Float64Array(count);
  const hits: (RailHit & { off: number; cost: number; from: number })[][] = [];
  let any = false;
  for (let i = 0; i < count; i++) {
    const at = s + (i - n) * STEP, [x, z, h] = sample(Math.max(0, Math.min(length, at))), over = at < 0 ? at : at > length ? at - length : 0;
    hs[i] = h;
    xs[i] = x + Math.sin(h) * over; zs[i] = z + Math.cos(h) * over;
  }
  // směr z tětivy: v lomu trasy se napříč nepřetočí naráz a vůz s odstupem od trasy v něm neposkočí
  for (let i = 1; i < count - 1; i++) {
    const dx = xs[i + 1] - xs[i - 1], dz = zs[i + 1] - zs[i - 1];
    if (dx * dx + dz * dz > STEP * STEP) hs[i] = Math.atan2(dx, dz);
  }
  for (let i = 0; i < count; i++) {
    const px = xs[i], pz = zs[i], h = hs[i];
    const list = rails(px, pz, h).map((r) => {
      const dx = r.x - px, dz = r.z - pz;
      return { x: r.x, z: r.z, y: r.y, off: dz * Math.sin(h) - dx * Math.cos(h), cost: dx * dx + dz * dz + ALONG * (dx * Math.sin(h) + dz * Math.cos(h)) ** 2, from: -1 };
    });
    if (i === n && anchor) for (const r of list) r.cost += 100 * Math.min(1, (r.x - anchor.x) ** 2 + (r.z - anchor.z) ** 2);
    hits.push(list);
    any ||= list.length > 0;
  }
  let y: number | null = null;
  if (any) {
    let prev = -1;
    for (let i = 0; i < count; i++) {
      if (!hits[i].length) continue;
      if (prev >= 0) for (const r of hits[i]) {
        let best = Infinity;
        hits[prev].forEach((q, k) => { const c = q.cost + HOLD * (q.off - r.off) ** 2; if (c < best) { best = c; r.from = k; } });
        r.cost += best;
      }
      prev = i;
    }
    // zpětný průchod; bod bez koleje drží trasu s posunem nejbližšího známého
    const off = new Float64Array(count).fill(NaN);
    let k = hits[prev].reduce((b, r, j, a) => (r.cost < a[b].cost ? j : b), 0);
    for (let i = prev; i >= 0; i--) {
      if (!hits[i].length) continue;
      const r = hits[i][k];
      if (i === n) y = r.y;
      off[i] = r.off;
      xs[i] = r.x; zs[i] = r.z;
      k = r.from;
    }
    const known = [...off.keys()].filter((i) => !Number.isNaN(off[i]));
    let j = 0;
    for (let i = 0; i < count; i++) {
      while (j < known.length && known[j] <= i) j++;
      const p = known[j - 1], q = known[j];
      if (p === i) continue;
      const d = p === undefined ? off[q] : q === undefined ? off[p] : off[p] + (off[q] - off[p]) * (i - p) / (q - p);
      off[i] = d;
      xs[i] -= Math.cos(hs[i]) * d; zs[i] += Math.sin(hs[i]) * d;
    }
    if (memory) {
      const old = memory.axis, moved = old ? Math.abs(s - old.at) : Infinity, dt = memory.dt ?? 1 / 60, rest = new Float64Array(count), from = s - n * STEP;
      // stojící vůz přechod dokončí časem, po přesunu na jiné místo začíná znovu
      if (old && moved < 8) for (let i = 0, keep = Math.min(Math.exp(-dt / SETTLE), Math.exp(-moved / GLIDE)); i < count; i++) {
        const u = Math.max(0, Math.min(old.off.length - 1, (from - old.s) / STEP + i)), k = Math.min(old.off.length - 2, Math.floor(u)), t = u - k;
        const was = old.off[k] + (old.off[k + 1] - old.off[k]) * t, d = was - off[i];
        rest[i] = (old.rest[k] + (old.rest[k + 1] - old.rest[k]) * t + (Math.abs(d) > SWITCH ? d : 0)) * keep;
        xs[i] -= Math.cos(hs[i]) * rest[i]; zs[i] += Math.sin(hs[i]) * rest[i];
      }
      let left = 0;
      for (const r of rest) left = Math.max(left, Math.abs(r));
      memory.axis = { s: from, at: s, off, rest, left };
    }
  } else if (memory) memory.axis = undefined;
  const cum = new Float64Array(count);
  for (let i = 1; i < count; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  return {
    y,
    at(z) {
      const d = Math.max(0, Math.min(cum[count - 1], cum[n] + z));
      let i = 1;
      while (i < count - 1 && cum[i] < d) i++;
      const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return { x: xs[i - 1] + (xs[i] - xs[i - 1]) * t, z: zs[i - 1] + (zs[i] - zs[i - 1]) * t };
    },
  };
}

/** články na ose: podvozky na koleji, klouby společné oběma článkům */
export function seatSections(plan: SeatPlan, axis: Axis): SectionPose[] {
  const { sections, jacobs } = plan, last = sections.length - 1;
  type P = { x: number; z: number };
  const line = (a: P, za: number, b: P, zb: number, s: SeatSection): SectionPose => {
    // a leží vepředu; díl má pevnou délku, rozdíl tětivy a oblouku se rozdělí na oba konce
    const h = Math.atan2(a.x - b.x, a.z - b.z), mid = (za + zb) / 2 - (s.z0 + s.z1) / 2;
    return { x: (a.x + b.x) / 2 - Math.sin(h) * mid, z: (a.z + b.z) / 2 - Math.cos(h) * mid, h };
  };
  if (!last) { const s = sections[0], [f, b] = s.bogies; return [line(axis.at(f), f, axis.at(b), b, s)]; }
  const dir = (z: number) => { const a = axis.at(z + BASE), b = axis.at(z - BASE); return Math.atan2(a.x - b.x, a.z - b.z); };
  /** bod na prodloužené ose podvozku */
  const along = (bogie: number, z: number): P => { const p = axis.at(bogie), h = dir(bogie); return { x: p.x + Math.sin(h) * (z - bogie), z: p.z + Math.cos(h) * (z - bogie) }; };
  const joint: P[] = [];
  for (let i = 0; i < last; i++) {
    const z = sections[i].z0, a = sections[i].bogies[0], b = sections[i + 1].bogies[0];
    if (jacobs) joint.push(axis.at(z));
    else if (a !== undefined && b !== undefined) { const p = along(a, z), q = along(b, z); joint.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }); }
    else joint.push(along((a ?? b)!, z));
  }
  return sections.map((s, i) => {
    const bogie = s.bogies[0], front = joint[i - 1], back = joint[i];
    if (bogie === undefined) return line(front, s.z1, back, s.z0, s);
    const p = axis.at(bogie), free = i && i < last;
    // krajní článek míří do kloubu; střední s podvozkem drží směr koleje, nebo míří do kloubu sdíleného s dalším podvozkem
    const shared = free ? (sections[i - 1].bogies.length ? front : sections[i + 1].bogies.length ? back : null) : i ? front : back;
    let h = dir(bogie);
    if (shared) h = shared === front ? Math.atan2(shared.x - p.x, shared.z - p.z) : Math.atan2(p.x - shared.x, p.z - shared.z);
    const mid = bogie - (s.z0 + s.z1) / 2;
    return { x: p.x - Math.sin(h) * mid, z: p.z - Math.cos(h) * mid, h };
  });
}
