// Stupňovitá nástupiště lanovky na Petřín: u každých dveří plošina v úrovni podlahy oddílu, mezi nimi schody, na obou
// koncích schody nebo rovina až na terén. Podoba podle fotografií stanic po obnově 2026 (docs/ULTRA.md): světlý beton,
// žlutý pruh u hrany, tmavé zábradlí. Újezd a Petřín mají nástupiště po obou stranách, Nebozízek jen vlevo do kopce.
import * as THREE from 'three';
import { FUNICULAR, funicularBay } from './models';
import { funicularSeat } from './funicularDutyLogic';
import type { Seg } from '../world/Collision';
import { LampStyle } from '../city/lampLayout';

/** poloha vozu: `heading` míří z kopce, `tilt` je náklon proti průměrnému sklonu trati */
export interface FunicularPose { x: number; y: number; z: number; heading: number; tilt: number; seat: number }
export function funicularPose(ground: (x: number, z: number) => number, x: number, z: number, heading: number): FunicularPose {
  const s = Math.sin(heading), c = Math.cos(heading);
  const { y, pitch } = funicularSeat((d) => ground(x + s * d, z + c * d)), tilt = pitch - FUNICULAR.angle, back = 1.1 * Math.sin(tilt);
  return { x: x - s * back, y: y - 1.1 * Math.cos(tilt), z: z - c * back, heading, tilt, seat: y };
}

/** hrana nástupiště od osy vozu (m); mezera u karoserie 5 cm */
export const PLATFORM_EDGE = FUNICULAR.width / 2 + 0.05;
export const PLATFORM_WIDTH = 1.9;
const LANDING = 0.62, RISER = 0.17, TREAD = 0.3, MAX_END = 5;
/** kladná strana = kladná místní osa x vozu (vlevo při pohledu z kopce) */
export const PLATFORM_SIDES: Record<string, readonly (1 | -1)[]> = { Újezd: [1, -1], Nebozízek: [-1], Petřín: [1, -1] };

/** stupeň od `a` do `b` m z kopce od středu vozu, povrch ve výšce `y`; `door` = plošina u dveří */
export interface Tread { a: number; b: number; y: number; door: boolean }

/** stupně shora dolů; `ground(d)` = povrch pod středem nástupiště */
export function platformTreads(pose: FunicularPose, ground: (d: number) => number, hall?: readonly [top: number, bottom: number]): Tread[] {
  const s = Math.sin(pose.tilt), c = Math.cos(pose.tilt);
  const doors = [3, 2, 1, 0].map((i) => { const { z, floor } = funicularBay(i); return { d: floor * s + z * c, y: pose.y + floor * c - z * s }; });
  const out: Tread[] = [], top = doors[0], up: Tread[] = [];
  // horní konec: rovina nebo schody nahoru, dokud nedojdou na terén; kde se svah nad stanicí rovná, schody dolů
  const reach = (down: boolean): boolean => {
    let edge = top.d - LANDING, y = top.y;
    up.length = 0;
    for (let i = 0; i < MAX_END / TREAD; i++) {
      const g = ground(edge - (down ? TREAD / 2 : 0));
      if (Math.abs(g - y) < 0.05) return true;
      if (down || g > y) y += Math.max(-RISER, Math.min(RISER, g - y));
      up.push({ a: edge - TREAD, b: edge, y, door: false }); edge -= TREAD;
    }
    return false;
  };
  if (!reach(false)) reach(true);
  // stejně vysoké sousední stupně jsou jedna plocha
  for (const t of up.reverse()) { const last = out.at(-1); if (last && last.y === t.y) last.b = t.b; else out.push(t); }
  doors.forEach((door, i) => {
    const from = out.at(-1);
    if (from && i === 0 && from.y === door.y) { from.b = door.d + LANDING; from.door = true; }
    else out.push({ a: door.d - LANDING, b: door.d + LANDING, y: door.y, door: true });
    const next = doors[i + 1];
    if (!next) return;
    const n = Math.max(1, Math.ceil((door.y - next.y) / RISER)), a = door.d + LANDING, run = (next.d - LANDING - a) / (n - 1);
    for (let k = 1; k < n; k++) out.push({ a: a + (k - 1) * run, b: a + k * run, y: door.y + (next.y - door.y) * k / n, door: false });
  });
  let edge = doors[3].d + LANDING, y = doors[3].y;
  for (let i = 0; i < MAX_END / TREAD; i++) {
    const left = y - ground(edge + TREAD / 2);
    if (left < 0.05) break;
    y -= Math.min(RISER, left);
    out.push({ a: edge, b: edge + TREAD, y, door: false }); edge += TREAD;
  }
  if (!hall) return out;
  // v hale plošina dojde rovně až ke stěně, pokud ji dřív nesrovná terén
  const inside = out.filter((t) => t.b > hall[0] + 0.05 && t.a < hall[1] - 0.05), first = inside[0], last = inside[inside.length - 1];
  first.a = Math.max(first.a, hall[0]); last.b = Math.min(last.b, hall[1]);
  return inside;
}

/** strana nástupiště pro `i`-tého cestujícího: střídá obě, v mezistanici jen tu, kde nástupiště je */
export function platformSide(name: string | undefined, i: number): 1 | -1 { const sides = PLATFORM_SIDES[name ?? ''] ?? [1, -1]; return sides[i % sides.length]; }

/** Volitelné údaje o hale pro natočení pohledu po výstupu směrem ke schodům ke dveřím. */
export interface PlatformExitHall { d: readonly [top: number, bottom: number]; doors: readonly { side: 1 | -1; a: number; b: number }[] }

/**
 * Místo k výstupu z vozu stojícího ve stanici: střed plošiny u dveří, nejdřív u prostředních. Obecné hledání vedle vozidla
 * (vehicleExit.ts) plošiny nenajde, leží jinak vysoko než počátek vozu. Mimo stanici null.
 */
export function platformExit(sides: readonly FunicularPlatform[], at: { x: number; z: number }, free: (x: number, y: number, z: number) => boolean = () => true, hall?: PlatformExitHall): { x: number; z: number; yHint: number; swim: false; heading?: number } | null {
  if (!sides.length || Math.hypot(at.x - sides[0].pose.x, at.z - sides[0].pose.z) > 2.5) return null;
  const door = hall?.doors[0];
  const uphillExit = !!(hall && door && (door.a + door.b) / 2 < 0);
  for (const p of sides) for (const t of p.treads.filter((tread) => tread.door).sort((a, b) => Math.abs(a.a + a.b) - Math.abs(b.a + b.b))) {
    const [x, z] = p.world(PLATFORM_EDGE + PLATFORM_WIDTH / 2, (t.a + t.b) / 2);
    if (!free(x, t.y, z)) continue;
    let heading: number | undefined;
    if (uphillExit) {
      // horní stanice (Petřín): otočit hráče ke schodům vedoucím k východu a k ceduli nad nimi, mimo stojící vůz
      const targetU = p.side > 0 ? 1.8 : 2.6;
      const [tx, tz] = p.world(targetU, hall!.d[0]);
      heading = Math.atan2(tx - x, tz - z);
    }
    return { x, z, yHint: t.y, swim: false, ...(heading !== undefined ? { heading } : {}) };
  }
  return null;
}

const CONCRETE = new THREE.Color('#b9b2a3'), SIDE = new THREE.Color('#9d978b'), YELLOW = new THREE.Color('#e3bd2b'), RAIL = new THREE.Color('#2b3034');

/** nástupiště jedné strany v osách světa: trojúhelníky do společné dávky kolejí, plocha pro chůzi a zábradlí */
export class FunicularPlatform {
  readonly treads: Tread[];
  readonly segs: Seg[] = [];
  /** svítidla na sloupech u zábradlí, dvě na nástupiště */
  readonly lamps: { x: number; y: number; z: number; yaw: number; style: LampStyle; head: number; power: number }[] = [];
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  private readonly s: number;
  private readonly c: number;
  private readonly from: number;
  private readonly to: number;

  constructor(readonly pose: FunicularPose, readonly side: 1 | -1, ground: (x: number, z: number) => number, hall?: readonly [top: number, bottom: number]) {
    this.s = Math.sin(pose.heading); this.c = Math.cos(pose.heading);
    const mid = PLATFORM_EDGE + PLATFORM_WIDTH / 2, outer = PLATFORM_EDGE + PLATFORM_WIDTH;
    const at = (u: number, d: number) => { const [x, z] = this.world(u, d); return ground(x, z); };
    this.treads = platformTreads(pose, (d) => at(mid, d), hall);
    const T = this.treads; this.from = T[0].a; this.to = T[T.length - 1].b;
    T.forEach((t, i) => {
      const next = T[i + 1], strip = PLATFORM_EDGE + 0.14, foot = Math.min(at(PLATFORM_EDGE, t.a), at(PLATFORM_EDGE, t.b), at(outer, t.a), at(outer, t.b), t.y) - 0.25;
      this.quad([PLATFORM_EDGE, t.y, t.a], [strip, t.y, t.a], [strip, t.y, t.b], [PLATFORM_EDGE, t.y, t.b], [0, 1, 0], YELLOW);
      this.quad([strip, t.y, t.a], [outer, t.y, t.a], [outer, t.y, t.b], [strip, t.y, t.b], [0, 1, 0], CONCRETE);
      for (const [u, n] of [[PLATFORM_EDGE, -1], [outer, 1]] as const) this.quad([u, foot, t.a], [u, foot, t.b], [u, t.y, t.b], [u, t.y, t.a], [n, 0, 0], SIDE);
      const low = next ? next.y : foot;
      if (t.y - low > 0.001) this.quad([PLATFORM_EDGE, low, t.b], [outer, low, t.b], [outer, t.y, t.b], [PLATFORM_EDGE, t.y, t.b], [0, 0, 1], SIDE);
      else if (next && next.y > t.y) this.quad([PLATFORM_EDGE, t.y, t.b], [outer, t.y, t.b], [outer, next.y, t.b], [PLATFORM_EDGE, next.y, t.b], [0, 0, -1], SIDE);
      if (i === 0 && t.y - foot > 0.26) this.quad([PLATFORM_EDGE, foot, t.a], [outer, foot, t.a], [outer, t.y, t.a], [PLATFORM_EDGE, t.y, t.a], [0, 0, -1], SIDE);
    });
    // v hale je madlo na stěně a svítidla pod stropem
    if (hall) return;
    this.railing(outer - 0.06);
    const doors = T.filter((t) => t.door);
    for (const t of [doors[0], doors[doors.length - 1]]) this.lamp(outer - 0.06, t.b - 0.55, t.y);
  }

  /** bod `u` m od osy vozu na straně nástupiště, `d` m z kopce */
  world(u: number, d: number): [number, number] { const x = u * this.side, { pose } = this; return [pose.x + this.c * x + this.s * d, pose.z - this.s * x + this.c * d]; }

  /** výška nástupiště v bodě; mimo ně undefined */
  heightAt(x: number, z: number): number | undefined {
    const dx = x - this.pose.x, dz = z - this.pose.z, u = (this.c * dx - this.s * dz) * this.side, d = this.s * dx + this.c * dz;
    if (u < PLATFORM_EDGE - 0.02 || u > PLATFORM_EDGE + PLATFORM_WIDTH || d < this.from || d > this.to) return undefined;
    return this.treads.find((t) => d <= t.b)?.y;
  }

  private railing(u: number): void {
    const line: [number, number][] = [], H = 1.05;
    // sloupek na začátku, u každých dveří a na konci; madlo mezi nimi jde rovně
    const T = this.treads;
    line.push([T[0].a + 0.1, T[0].y]);
    for (const t of T) if (t.door) line.push([t.b - 1.1, t.y], [t.b - 0.1, t.y]);
    const last = T[T.length - 1]; line.push([last.b - 0.1, last.y]);
    const posts = line.filter(([d], i) => !i || d > line[i - 1][0] + 0.2);
    for (const [d, y] of posts) this.box(u, d, y, 0.05, 0.05, H);
    for (let i = 1; i < posts.length; i++) {
      const [a, ya] = posts[i - 1], [b, yb] = posts[i];
      for (const h of [H, 0.72, 0.4]) this.beam(u, a, ya + h, b, yb + h, 0.045);
      const [ax, az] = this.world(u, a), [bx, bz] = this.world(u, b);
      this.segs.push({ ax, az, bx, bz, base: Math.min(ya, yb) - 1.5, top: Math.max(ya, yb) + H, id: -7100 });
    }
  }
  /** sloup s ramenem nad nástupiště; světlo přidá Game přes `StreetLamps.addFixed` */
  private lamp(u: number, d: number, y: number): void {
    const H = 3.4, reach = 0.9, [x, z] = this.world(u - reach, d);
    this.box(u, d, y, 0.09, 0.09, H); this.box(u - reach / 2, d, y + H - 0.06, reach, 0.06, 0.06); this.box(u - reach, d, y + H - 0.1, 0.42, 0.16, 0.05);
    this.lamps.push({ x, y, z, yaw: this.pose.heading, style: LampStyle.Modern, head: H - 0.1, power: 0.8 });
  }
  private box(u: number, d: number, y: number, w: number, l: number, h: number): void {
    const a = u - w / 2, b = u + w / 2, p = d - l / 2, q = d + l / 2, t = y + h;
    this.quad([a, y, p], [a, y, q], [a, t, q], [a, t, p], [-1, 0, 0], RAIL); this.quad([b, y, p], [b, y, q], [b, t, q], [b, t, p], [1, 0, 0], RAIL);
    this.quad([a, y, p], [b, y, p], [b, t, p], [a, t, p], [0, 0, -1], RAIL); this.quad([a, y, q], [b, y, q], [b, t, q], [a, t, q], [0, 0, 1], RAIL);
  }
  private beam(u: number, a: number, ya: number, b: number, yb: number, w: number): void {
    const h = w / 2;
    for (const n of [-1, 1] as const) {
      this.quad([u + n * h, ya - h, a], [u + n * h, yb - h, b], [u + n * h, yb + h, b], [u + n * h, ya + h, a], [n, 0, 0], RAIL);
      this.quad([u - h, ya + n * h, a], [u + h, ya + n * h, a], [u + h, yb + n * h, b], [u - h, yb + n * h, b], [0, n, 0], RAIL);
    }
  }
  /** čtyřúhelník v osách nástupiště (u, y, d); pořadí vrcholů srovná podle normály */
  private quad(p: Triple, q: Triple, r: Triple, t: Triple, n: Triple, color: THREE.Color): void {
    const V = [p, q, r, t].map(([u, y, d]) => { const [x, z] = this.world(u, d); return [x, y, z] as const; }), nx = this.c * n[0] * this.side + this.s * n[2], nz = -this.s * n[0] * this.side + this.c * n[2];
    const [A, B, C] = V, ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const facing = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * nz;
    for (const i of facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.position.push(...V[i]); this.normal.push(nx, n[1], nz); this.color.push(color.r, color.g, color.b); }
  }
}
type Triple = readonly [number, number, number];
