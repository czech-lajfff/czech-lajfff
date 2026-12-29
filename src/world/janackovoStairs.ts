// Prosté kamenné schody a podesty na líci Janáčkova nábřeží (OSM 1409456944, 1390729472 a 1390729473),
// které spojují horní korunu nábřeží (6,41 m) s lávkou 485075832 na Dětský ostrov (3,55 m).
// Původ údajů:
// - OSM (ODbL 1.0, viz public/data/LICENSE-DATA.md): ID, směr, orientační poloha a šířka cest 2,5 m.
// - Výška koruny 6,410 m: odečet quays.crown + CROWN_ABOVE z ČÚZK DMR 5G (terrain.bin, CC BY 4.0) v uzlu
//   horního otvoru u staničení s = 9873,15 m (lineárně mezi 6,277 m v s = 9866,71 a 6,426 m v s = 9874,35).
// - Vlastní odhady (bez fotografie konkrétních schodů): prostá kamenná konstrukce v barvě nábřeží,
//   16 stupňů po 0,179 × 0,349 m, délka horní/spodní podesty (2,50 m / 3,75 m, U_LOWER_N = −1,75 m),
//   tloušťky desek a stupnic (0,12 m / 0,06 m), odsazení zábradlí 0,06 m, základ pod hladinou (waterLevel − 0,6 m)
//   a přesah lávky 0,08 m do okraje spodní podesty.
import * as THREE from 'three';
import { floatingDeckHeight, type DeckSeg } from './bridgeEdges';
import type { QuayGate } from './promenades';

/** Hloubka podest a šířka schodů na říční straně zdi Janáčkova nábřeží (m, podle šířky v OSM). */
export const JANACKOVO_STAIR_WIDTH = 2.5;
/** O kolik před líc zdi sahá západní konec lávky 485075832 (8 cm přesah do spodní podesty kvůli nulové škvíře). */
export const JANACKOVO_BRIDGE_BACK = JANACKOVO_STAIR_WIDTH - 0.08;

const ORIGIN_X = -879.600;
const ORIGIN_Z = 1236.867;
// Směr podél líce zdi k jihu (+u) a kolmo do řeky (+v).
const UX = 0.26201;
const UZ = 0.96507;
const VX = UZ;
const VZ = -UX;

const U_LOWER_N = -1.75;
const U_STAIR_BOT = 2.00;
const U_STAIR_TOP = 7.58;
const U_UPPER_S = 10.08;
const U_BRIDGE_N = -1.50;
const U_BRIDGE_S = 0.88;

const STEP_COUNT = 16;
const CROWN_Y = 6.410;
const CAP_THICK = 0.12;
const TREAD_THICK = 0.06;
const RAIL_INSET = 0.06;

const at = (u: number, v: number): [number, number] => [ORIGIN_X + UX * u + VX * v, ORIGIN_Z + UZ * u + VZ * v];

/** Jedno těleso jen z viditelných ploch (bez stěny do zdi, dna pod vodou a vnitřních švů). */
class MeshParts {
  private pos: number[] = [];
  private nor: number[] = [];
  private idx: number[] = [];

  private tri(p0: [number, number, number], p1: [number, number, number], p2: [number, number, number], n: [number, number, number]): void {
    const base = this.pos.length / 3;
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const dot = (ay * bz - az * by) * n[0] + (az * bx - ax * bz) * n[1] + (ax * by - ay * bx) * n[2];
    this.pos.push(...p0, ...p1, ...p2);
    this.nor.push(...n, ...n, ...n);
    if (dot >= 0) this.idx.push(base, base + 1, base + 2);
    else this.idx.push(base, base + 2, base + 1);
  }

  quad(p0: [number, number, number], p1: [number, number, number], p2: [number, number, number], p3: [number, number, number], n: [number, number, number]): void {
    const base = this.pos.length / 3;
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const dot = (ay * bz - az * by) * n[0] + (az * bx - ax * bz) * n[1] + (ax * by - ay * bx) * n[2];
    this.pos.push(...p0, ...p1, ...p2, ...p3);
    this.nor.push(...n, ...n, ...n, ...n);
    if (dot >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  triFace(p0: [number, number, number], p1: [number, number, number], p2: [number, number, number], n: [number, number, number]): void {
    this.tri(p0, p1, p2, n);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const pt = (u: number, v: number, y: number): [number, number, number] => {
  const [x, z] = at(u, v);
  return [x, y, z];
};

const N_UP: [number, number, number] = [0, 1, 0];
const N_RIVER: [number, number, number] = [VX, 0, VZ];
const N_SOUTH: [number, number, number] = [UX, 0, UZ];
const N_NORTH: [number, number, number] = [-UX, 0, -UZ];

/** Zkratka do lokálních souřadnic zdi (u podél zdi na jih, v od líce do řeky). */
function rectFloor(u0: number, u1: number, v0: number, v1: number, heightAt: (u: number) => number): (x: number, z: number) => number | null {
  return (x, z) => {
    const dx = x - ORIGIN_X, dz = z - ORIGIN_Z;
    const u = dx * UX + dz * UZ, v = dx * VX + dz * VZ;
    if (u < u0 || u > u1 || v < v0 || v > v1) return null;
    return heightAt(u);
  };
}

export interface JanackovoStairs {
  gate: QuayGate;
  decks: THREE.BufferGeometry[];
  deckTreads: THREE.BufferGeometry[];
  farDecks: THREE.BufferGeometry[];
  piers: THREE.BufferGeometry[];
  stoneDetails: THREE.BufferGeometry[];
  farPiers: THREE.BufferGeometry[];
  rails: DeckSeg[];
  walls: { ax: number; az: number; bx: number; bz: number; base: number; top: number }[];
  segs: (DeckSeg & { clipStartCap: true; clipEndCap: true; supportHalfWidth: number; floorAt: (x: number, z: number) => number | null })[];
}

export function buildJanackovoStairs(waterLevel: number, way: number): JanackovoStairs {
  const landingY = floatingDeckHeight(waterLevel);
  const baseY = waterLevel - 0.6;
  const W = JANACKOVO_STAIR_WIDTH;
  const deckParts = new MeshParts();
  const treadParts = new MeshParts();
  const farDeckParts = new MeshParts();
  const pierParts = new MeshParts();
  const stoneParts = new MeshParts();
  const farPierParts = new MeshParts();
  const rails: DeckSeg[] = [];
  const walls: JanackovoStairs['walls'] = [];

  const guard = (u0: number, v0: number, u1: number, v1: number, ha: number, hb = ha) => {
    const [ax, az] = at(u0, v0), [bx, bz] = at(u1, v1);
    rails.push({ ax, az, bx, bz, ha, hb, hw: 0 });
    walls.push({ ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1 });
  };

  // Horní podesta v ose 1409456944, napojená na výřez v zábradlí nábřeží.
  pierParts.quad(pt(U_STAIR_TOP, W, landingY), pt(U_UPPER_S, W, landingY), pt(U_UPPER_S, W, CROWN_Y - CAP_THICK), pt(U_STAIR_TOP, W, CROWN_Y - CAP_THICK), N_RIVER);
  pierParts.quad(pt(U_UPPER_S, 0, baseY), pt(U_UPPER_S, W, baseY), pt(U_UPPER_S, W, CROWN_Y - CAP_THICK), pt(U_UPPER_S, 0, CROWN_Y - CAP_THICK), N_SOUTH);
  deckParts.quad(pt(U_STAIR_TOP, -0.12, CROWN_Y), pt(U_STAIR_TOP, W, CROWN_Y), pt(U_UPPER_S, W, CROWN_Y), pt(U_UPPER_S, -0.12, CROWN_Y), N_UP);
  deckParts.quad(pt(U_STAIR_TOP, W, CROWN_Y - CAP_THICK), pt(U_UPPER_S, W, CROWN_Y - CAP_THICK), pt(U_UPPER_S, W, CROWN_Y), pt(U_STAIR_TOP, W, CROWN_Y), N_RIVER);
  deckParts.quad(pt(U_UPPER_S, -0.12, CROWN_Y - CAP_THICK), pt(U_UPPER_S, W, CROWN_Y - CAP_THICK), pt(U_UPPER_S, W, CROWN_Y), pt(U_UPPER_S, -0.12, CROWN_Y), N_SOUTH);
  guard(U_UPPER_S - RAIL_INSET, RAIL_INSET, U_UPPER_S - RAIL_INSET, W - RAIL_INSET, CROWN_Y);
  guard(U_STAIR_TOP, W - RAIL_INSET, U_UPPER_S - RAIL_INSET, W - RAIL_INSET, CROWN_Y);

  // Souvislý spodní kamenný pás do výšky spodní podesty (zbytek pod hladinou a ve zdi se nekreslí).
  pierParts.quad(pt(U_LOWER_N, W, baseY), pt(U_STAIR_BOT, W, baseY), pt(U_STAIR_BOT, W, landingY - CAP_THICK), pt(U_LOWER_N, W, landingY - CAP_THICK), N_RIVER);
  pierParts.quad(pt(U_STAIR_BOT, W, baseY), pt(U_UPPER_S, W, baseY), pt(U_UPPER_S, W, landingY), pt(U_STAIR_BOT, W, landingY), N_RIVER);
  pierParts.quad(pt(U_LOWER_N, 0, baseY), pt(U_LOWER_N, W, baseY), pt(U_LOWER_N, W, landingY - CAP_THICK), pt(U_LOWER_N, 0, landingY - CAP_THICK), N_NORTH);

  // 16 prostých kamenných stupňů (1390729472): zblízka jen viditelné plochy, z dálky šikmá deska a bok.
  const du = (U_STAIR_TOP - U_STAIR_BOT) / STEP_COUNT;
  const dy = (CROWN_Y - landingY) / STEP_COUNT;
  for (let i = 0; i < STEP_COUNT; i++) {
    const u0 = U_STAIR_BOT + du * i, u1 = u0 + du;
    const prevTop = landingY + dy * i;
    const top = landingY + dy * (i + 1);
    const treadBot = top - TREAD_THICK;
    stoneParts.quad(pt(u0, W, landingY), pt(u1, W, landingY), pt(u1, W, treadBot), pt(u0, W, treadBot), N_RIVER);
    stoneParts.quad(pt(u0, 0, prevTop), pt(u0, W, prevTop), pt(u0, W, treadBot), pt(u0, 0, treadBot), N_NORTH);
    treadParts.quad(pt(u0, 0, top), pt(u0, W, top), pt(u1, W, top), pt(u1, 0, top), N_UP);
    treadParts.quad(pt(u0, W, treadBot), pt(u1, W, treadBot), pt(u1, W, top), pt(u0, W, top), N_RIVER);
    treadParts.quad(pt(u0, 0, treadBot), pt(u0, W, treadBot), pt(u0, W, top), pt(u0, 0, top), N_NORTH);
  }
  const slopeLen = Math.hypot(U_STAIR_TOP - U_STAIR_BOT, CROWN_Y - landingY);
  const slopeNormal: [number, number, number] = [-UX * (CROWN_Y - landingY) / slopeLen, (U_STAIR_TOP - U_STAIR_BOT) / slopeLen, -UZ * (CROWN_Y - landingY) / slopeLen];
  farDeckParts.quad(pt(U_STAIR_BOT, 0, landingY), pt(U_STAIR_BOT, W, landingY), pt(U_STAIR_TOP, W, CROWN_Y), pt(U_STAIR_TOP, 0, CROWN_Y), slopeNormal);
  farPierParts.triFace(pt(U_STAIR_BOT, W, landingY), pt(U_STAIR_TOP, W, landingY), pt(U_STAIR_TOP, W, CROWN_Y), N_RIVER);
  guard(U_STAIR_BOT, W - RAIL_INSET, U_STAIR_TOP, W - RAIL_INSET, landingY, CROWN_Y);

  // Spodní podesta (1390729473), s otevřeným čelem přesně v šířce lávky 485075832.
  deckParts.quad(pt(U_LOWER_N, 0, landingY), pt(U_LOWER_N, W, landingY), pt(U_STAIR_BOT, W, landingY), pt(U_STAIR_BOT, 0, landingY), N_UP);
  deckParts.quad(pt(U_LOWER_N, W, landingY - CAP_THICK), pt(U_STAIR_BOT, W, landingY - CAP_THICK), pt(U_STAIR_BOT, W, landingY), pt(U_LOWER_N, W, landingY), N_RIVER);
  deckParts.quad(pt(U_LOWER_N, 0, landingY - CAP_THICK), pt(U_LOWER_N, W, landingY - CAP_THICK), pt(U_LOWER_N, W, landingY), pt(U_LOWER_N, 0, landingY), N_NORTH);
  guard(U_LOWER_N + RAIL_INSET, RAIL_INSET, U_LOWER_N + RAIL_INSET, W - RAIL_INSET, landingY);
  guard(U_BRIDGE_S, W - RAIL_INSET, U_STAIR_BOT, W - RAIL_INSET, landingY);
  if (U_BRIDGE_N > U_LOWER_N + RAIL_INSET) {
    guard(U_LOWER_N + RAIL_INSET, W - RAIL_INSET, U_BRIDGE_N, W - RAIL_INSET, landingY);
  }

  const seg = (u0: number, u1: number, ha: number, hb: number, floorAt: (x: number, z: number) => number | null) => {
    const [ax, az] = at(u0, W / 2), [bx, bz] = at(u1, W / 2);
    return { ax, az, bx, bz, ha, hb, hw: W / 2, way, clipStartCap: true as const, clipEndCap: true as const, supportHalfWidth: W / 2, floorAt };
  };

  const pack = (p: MeshParts): THREE.BufferGeometry[] => {
    const g = p.build();
    return g ? [g] : [];
  };
  const [gx, gz] = at((U_STAIR_TOP + U_UPPER_S) / 2, 0);
  return {
    gate: { x: gx, z: gz, half: W / 2 - RAIL_INSET, y: CROWN_Y },
    decks: pack(deckParts),
    deckTreads: pack(treadParts),
    farDecks: pack(farDeckParts),
    piers: pack(pierParts),
    stoneDetails: pack(stoneParts),
    farPiers: pack(farPierParts),
    rails,
    walls,
    segs: [
      seg(U_STAIR_TOP, U_UPPER_S, CROWN_Y, CROWN_Y, rectFloor(U_STAIR_TOP, U_UPPER_S, 0.05, W, () => CROWN_Y)),
      seg(U_STAIR_BOT, U_STAIR_TOP, landingY, CROWN_Y, rectFloor(U_STAIR_BOT, U_STAIR_TOP, 0.05, W, (u) => {
        const step = Math.min(STEP_COUNT - 1, Math.max(0, Math.floor((u - U_STAIR_BOT) / du)));
        return landingY + dy * (step + 1);
      })),
      seg(U_LOWER_N, U_STAIR_BOT, landingY, landingY, rectFloor(U_LOWER_N, U_STAIR_BOT, 0.05, W, () => landingY)),
    ],
  };
}
