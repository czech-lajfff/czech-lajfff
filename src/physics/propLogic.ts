// Fyzika drobných objektů: čistá logika (bez three.js a Rapieru) – typy objektů, rozmístění po dlaždicích
// světa, aktivace a uvolnění fyzikálních těles podle vzdálenosti od hráče (s hysterezí).
import type { RoadRec, PoiRec, AreaRec } from '../data/types';
import { mulberry32 } from '../core/util';
import { stallInfo, type StallInfo } from './marketStalls';
import { inCastleGrounds } from '../world/castle/castlePlan';

export type PropKind = 'bin' | 'cone' | 'bench' | 'crate' | 'stall' | 'ball' | 'parcel' | 'cart';

export interface PropSpec {
  /** poloviční rozměry kolizního kvádru / válce (x, y, z) v m; válec: x = poloměr */
  half: [number, number, number];
  shape: 'sphere' | 'box' | 'cylinder' | 'cone';
  mass: number;
  /** poloměr pro kontrolu kolize se stěnami při rozmísťování */
  radius: number;
}

export const PROP_SPECS: Record<PropKind, PropSpec> = {
  ball: { half: [0.12, 0.12, 0.12], shape: 'sphere', mass: 0.43, radius: 0.12 },
  parcel: { half: [0.24, 0.16, 0.19], shape: 'box', mass: 2, radius: 0.31 },
  cart: { half: [0.28, 0.48, 0.46], shape: 'box', mass: 16, radius: 0.54 },
  bin: { half: [0.3, 0.5, 0.3], shape: 'cylinder', mass: 14, radius: 0.4 },
  cone: { half: [0.2, 0.36, 0.2], shape: 'cone', mass: 2.5, radius: 0.3 },
  bench: { half: [0.9, 0.42, 0.32], shape: 'box', mass: 45, radius: 1.0 },
  crate: { half: [0.4, 0.4, 0.4], shape: 'box', mass: 12, radius: 0.6 },
  stall: { half: [1.45, 1.3, 1.0], shape: 'box', mass: 160, radius: 1.9 },
};
export const PROP_KINDS = Object.keys(PROP_SPECS) as PropKind[];

export interface PropPlacement { kind: PropKind; x: number; z: number; /** natočení kolem svislé osy (rad) */ h: number; /** jen u stánku: trh a zboží */ stall?: StallInfo }

const BIN_ROADS = new Set(['residential', 'tertiary', 'secondary', 'primary', 'living_street', 'pedestrian', 'unclassified']);
const CONE_ROADS = new Set(['residential', 'tertiary', 'secondary', 'service', 'unclassified']);
/** vánoční trh na Staroměstském náměstí má vlastní stánky (Landmarks) */
const OLD_TOWN = { x: 0, z: 0, r: 160 };
/**
 * Náměstí se skutečným trhem mimo ty, které staví jiné moduly (vánoční trhy, Holešovická tržnice, pouť); OSM v datech trhy
 * nemá. Farmářské trhy na Jiřáku, plocha u Slavíkovy (https://www.kudyznudy.cz/akce/farmarske-trhy-na-jiraku).
 */
const MARKET_SQUARES = new Set([21185553]);
/**
 * Havelské tržiště: denně, souvislá řada stánků v Havelské mezi Melantrichovou a Uhelným trhem
 * (https://prague.eu/cs/objevujte/havelske-trziste/). Řada vede středem mezi oběma jízdními pruhy ulice; u `counter` je
 * místo pro brigádu u stánku (`activities/jobs/shift.ts`).
 */
const HAVELSKA = { x: -38.3, z: 319.9, h: 0.828, from: 6, to: 62, step: 4.5, counter: 22.9, room: 3.2 };
/** v areálu Pražského hradu se neprodává: žádné stánky, bedny ani vozíky u podniků */
const TRADE = new Set<PropKind>(['stall', 'crate', 'parcel', 'cart']);

function inRing(x: number, z: number, r: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const zi = r[i + 1], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) inside = !inside;
  }
  return inside;
}

/**
 * Deterministické rozmístění objektů v dlaždici: popelnice u chodníků (á ~90 m), lavičky v parcích a na náměstích,
 * bedny u obchodů, stánky jen na skutečných trzích.
 * Objekty mimo obdélník dlaždice (rect) se zahodí, aby se mezi dlaždicemi neopakovaly. Kde má dlaždice lavičky
 * nebo koše z OSM (`osm`, mobiliář city/StreetFurniture.ts), náhodné se nepřidávají.
 */
export function placeProps(tx: number, tz: number, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, roads: RoadRec[], pois: PoiRec[], areas: AreaRec[], max = 140, osm: { bench: boolean; bin: boolean } = { bench: false, bin: false }, furn?: ArrayLike<number>): PropPlacement[] {
  const rnd = mulberry32((tx * 92837111) ^ (tz * 689287499) ^ 0x5eed);
  const out: PropPlacement[] = [];
  // stánky vylosované jinde než na trhu; vynechají se až po rozestupu, aby ostatní předměty zůstaly na místě
  const noMarket = new Set<PropPlacement>();
  const inside = (x: number, z: number) => x >= rect.minX && x < rect.maxX && z >= rect.minZ && z < rect.maxZ && Math.hypot(x - OLD_TOWN.x, z - OLD_TOWN.z) > OLD_TOWN.r;
  let coneGroups = 0;
  for (const r of roads) {
    if (r.bridge || r.tunnel || r.bp) continue;
    const p = r.p;
    const bins = !osm.bin && BIN_ROADS.has(r.t), cones = CONE_ROADS.has(r.t);
    if (!bins && !cones) continue;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 20) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const nx = -dz, nz = dx;
      const heading = Math.atan2(dx, dz);
      for (let s = 10 + rnd() * 40; s < len - 8; s += 70 + rnd() * 60) {
        const side = rnd() < 0.5 ? -1 : 1;
        if (bins) {
          const off = r.w / 2 + 1.3;
          const x = ax + dx * s + nx * off * side, z = az + dz * s + nz * off * side;
          if (inside(x, z)) out.push({ kind: 'bin', x, z, h: heading });
        }
        // dřívější výkop: 3–5 kuželů podél okraje vozovky, dole se vynechají
        if (cones && coneGroups < 3 && rnd() < 0.035) {
          coneGroups++;
          const n = 3 + Math.floor(rnd() * 3);
          const off = r.w / 2 - 0.6;
          for (let k = 0; k < n; k++) {
            const ss = s + k * 2.2;
            const x = ax + dx * ss + nx * off * -side, z = az + dz * ss + nz * off * -side;
            if (inside(x, z)) out.push({ kind: 'cone', x, z, h: rnd() * 6.28 });
          }
        }
      }
    }
  }
  for (const a of areas) {
    if (a.k !== 'park' && a.k !== 'square') continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
    const area = (x1 - x0) * (z1 - z0);
    if (area < 400) continue;
    const benches = osm.bench ? 0 : Math.min(4, Math.floor(area / 4000) + 1);
    const stalls = a.k === 'square' && area > 1500 && rnd() < 0.5 ? 1 + Math.floor(rnd() * 3) : 0;
    let placed = 0;
    for (let t = 0; t < 30 && placed < benches + stalls + Number(a.k === 'park'); t++) {
      const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
      if (!inRing(x, z, a.p) || !inside(x, z)) continue;
      if ((a.holes ?? []).some((hh) => inRing(x, z, hh))) continue;
      const p: PropPlacement = { kind: placed < stalls ? 'stall' : placed < benches + stalls ? 'bench' : 'ball', x, z, h: Math.floor(rnd() * 4) * (Math.PI / 2) };
      out.push(p);
      if (p.kind === 'stall' && !MARKET_SQUARES.has(a.id)) noMarket.add(p);
      placed++;
    }
  }
  for (const poi of pois) {
    if (!['shop', 'cafe', 'restaurant'].includes(poi.k) || rnd() > 0.12) continue;
    const a = rnd() * Math.PI * 2;
    for (let k = 0; k < 2; k++) {
      const x = poi.x + Math.cos(a) * (2 + k), z = poi.z + Math.sin(a) * (2 + k);
      if (inside(x, z)) out.push({ kind: k ? 'parcel' : poi.k === 'shop' && poi.id % 3 === 0 ? 'cart' : 'crate', x, z, h: rnd() * 6.28 });
    }
  }
  // rozestup (objekty se nesmí překrývat)
  const kept: PropPlacement[] = [];
  const free = (p: PropPlacement) => !kept.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < PROP_SPECS[p.kind].radius + PROP_SPECS[q.kind].radius);
  for (const p of out) {
    if (TRADE.has(p.kind) && inCastleGrounds(p.x, p.z)) continue;
    if (!free(p)) continue;
    kept.push(p);
    if (kept.length >= max) break;
  }
  const m = HAVELSKA;
  for (let s = m.from, i = 0; s <= m.to; s += m.step, i++) {
    const p: PropPlacement = { kind: 'stall', stall: stallInfo('havelska', i), x: m.x + Math.cos(m.h) * s, z: m.z - Math.sin(m.h) * s, h: m.h };
    if (Math.abs(s - m.counter) >= m.room && inside(p.x, p.z) && free(p)) kept.push(p);
  }
  // náhodný „výkop“ nic neuzavírá a stál v jízdním pruhu: kužely se jen losují, aby ostatní předměty zůstaly na místě
  const placed = kept.filter((p) => !noMarket.has(p) && p.kind !== 'cone');
  let jirak = 0;
  for (const p of placed) if (p.kind === 'stall' && !p.stall) { p.stall = stallInfo('jirak', jirak++); clearStall(p, placed, areas, inside, furn); }
  return placed;
}

/** stánek, do kterého zasahuje mobiliář (`furn`), posune na nejbližší volné místo náměstí; jinak by ho lavička odtlačila */
function clearStall(p: PropPlacement, placed: readonly PropPlacement[], areas: readonly AreaRec[], inside: (x: number, z: number) => boolean, furn?: ArrayLike<number>): void {
  const area = areas.find((a) => MARKET_SQUARES.has(a.id) && inRing(p.x, p.z, a.p)), { x, z } = p;
  const clear = (x: number, z: number) => {
    if (furn) for (let i = 0; i < furn.length; i += 4) if (Math.hypot(furn[i] - x, furn[i + 1] - z) < PROP_SPECS.stall.radius + 1.2) return false;
    return true;
  };
  if (!area || clear(x, z)) return;
  for (let r = 1; r <= 10; r++) for (let k = 0; k < 12; k++) {
    const nx = x + Math.cos(k * Math.PI / 6) * r, nz = z + Math.sin(k * Math.PI / 6) * r;
    if (!clear(nx, nz) || !inside(nx, nz) || !inRing(nx, nz, area.p) || (area.holes ?? []).some((h) => inRing(nx, nz, h))) continue;
    if (placed.some((q) => q !== p && Math.hypot(q.x - nx, q.z - nz) < PROP_SPECS.stall.radius + PROP_SPECS[q.kind].radius)) continue;
    p.x = nx; p.z = nz;
    return;
  }
}

/**
 * Hystereze aktivace: objekt se stane fyzikálním tělesem do `activateR` m od ohniska (hráč / vozidlo),
 * uvolní se (zapíše se jeho poloha a těleso zanikne) až za `releaseR` m.
 */
export function activationChanges(props: { x: number; z: number; active: boolean; idle?: number }[], fx: number, fz: number, activateR = 40, releaseR = 70): { activate: number[]; release: number[] } {
  const activate: number[] = [], release: number[] = [];
  const a2 = activateR * activateR, r2 = releaseR * releaseR;
  props.forEach((p, i) => {
    const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
    if (!p.active && (p.idle ?? 0) < REST_SECONDS && d2 < a2) activate.push(i);
    else if (p.active && d2 > r2) release.push(i);
  });
  return { activate, release };
}

/** objekt, který propadl terénem nebo odletěl, se vrátí na zem (bezpečnostní pojistka po uvolnění) */
export function settleY(y: number, groundY: number, halfHeight: number): number {
  return y < groundY - 1 || y > groundY + 30 ? groundY + halfHeight : y;
}

/** má dlaždice lavičky / koše z OSM (TileData.furn po [x, z, druh, natočení], druh 0 = lavička, 1 = koš) */
export function osmFurniture(furn: ArrayLike<number> | undefined): { bench: boolean; bin: boolean } {
  let bench = false, bin = false;
  if (furn) for (let i = 2; i < furn.length; i += 4) { if (furn[i] === 0) bench = true; else if (furn[i] === 1) bin = true; }
  return { bench, bin };
}

export const REST_SECONDS = 30;
export function isLoose(k: PropKind): boolean { return k === 'ball' || k === 'parcel' || k === 'cart'; }
