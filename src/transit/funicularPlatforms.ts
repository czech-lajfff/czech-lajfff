// Stupňovitá nástupiště lanovky na Petřín: u každých dveří plošina v úrovni podlahy oddílu, mezi nimi schody, na obou
// koncích schody nebo rovina až na terén. V Nebozízku stojí nástupiště na zdi nad svahem: schody vedou podle OSM (446793715) jen
// nahoru k cestě, dolní konec uzavírá zábradlí a cesta 1234073358 prochází pod plošinou stejně jako pod mostem trati. Podoba podle fotografií stanic po obnově 2026 (docs/ULTRA.md): světlý beton,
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

/** Stanice na zdi nad svahem: `passage` = průchod pod plošinou (od, do v m z kopce od středu vozu), dolní konec bez schodů. */
export interface PlatformSite {
  passage: readonly [number, number];
  /** schody nahoru k cestě: vnitřní a vnější okraj od osy vozu (vedle desky trati, která tu stoupá nad ně) a délka podesty před nimi */
  stairs: readonly [number, number]; landing: number;
}
export const PLATFORM_SITES: Record<string, PlatformSite> = { Nebozízek: { passage: [-5.4, -2.05], stairs: [2.45, 4.2], landing: 1.5 } };
/** tloušťka plošiny nad průchodem */
const PLATE = 0.3;

/** stupeň od `a` do `b` m z kopce od středu vozu, povrch ve výšce `y`; `door` = plošina u dveří */
export interface Tread { a: number; b: number; y: number; door: boolean; /** vlastní okraje od osy vozu, jinak celá šířka nástupiště */ u?: readonly [number, number] }

/** stupně shora dolů; `ground(d)` = povrch pod středem nástupiště */
export function platformTreads(pose: FunicularPose, ground: (d: number) => number, hall?: readonly [top: number, bottom: number], site?: PlatformSite & { ground: (d: number) => number }): Tread[] {
  const s = Math.sin(pose.tilt), c = Math.cos(pose.tilt);
  const doors = [3, 2, 1, 0].map((i) => { const { z, floor } = funicularBay(i); return { d: floor * s + z * c, y: pose.y + floor * c - z * s }; });
  const out: Tread[] = [], top = doors[0], up: Tread[] = [];
  // horní konec: rovina nebo schody nahoru, dokud nedojdou na terén; kde se svah nad stanicí rovná, schody dolů
  // v hale se stoupá až na úroveň její horní stěny, kde jsou dveře
  const head = hall ? ground(hall[0] + 0.2) : -Infinity;
  const reach = (down: boolean): boolean => {
    let edge = top.d - LANDING, y = top.y;
    up.length = 0;
    for (let i = 0; i < MAX_END / TREAD; i++) {
      const g = head > top.y ? head : ground(edge - (down ? TREAD / 2 : 0));
      if (Math.abs(g - y) < 0.05 || (down && g > y)) return true;
      if (down || g > y) y += Math.max(-RISER, Math.min(RISER, g - y));
      up.push({ a: edge - TREAD, b: edge, y, door: false }); edge -= TREAD;
    }
    return false;
  };
  if (site) {
    // podesta přes celou šířku ke schodům, ty pak klesají na terén vedle desky trati
    let edge = top.d - LANDING - site.landing, y = top.y;
    up.push({ a: edge, b: top.d - LANDING, y, door: false, u: [PLATFORM_EDGE, site.stairs[1]] });
    for (let i = 0; i < MAX_END / TREAD; i++) {
      const left = y - site.ground(edge - TREAD / 2);
      if (left < 0.05) break;
      y -= Math.min(RISER, left);
      up.push({ a: edge - TREAD, b: edge, y, door: false, u: site.stairs }); edge -= TREAD;
    }
  } else if (!reach(false)) reach(true);
  // stejně vysoké sousední stupně jsou jedna plocha
  for (const t of up.reverse()) { const last = out.at(-1); if (last && last.y === t.y && last.u === t.u) last.b = t.b; else out.push(t); }
  doors.forEach((door, i) => {
    const from = out.at(-1);
    if (from && i === 0 && from.y === door.y && !from.u) { from.b = door.d + LANDING; from.door = true; }
    else out.push({ a: door.d - LANDING, b: door.d + LANDING, y: door.y, door: true });
    const next = doors[i + 1];
    if (!next) return;
    const n = Math.max(1, Math.ceil((door.y - next.y) / RISER)), a = door.d + LANDING, run = (next.d - LANDING - a) / (n - 1);
    for (let k = 1; k < n; k++) out.push({ a: a + (k - 1) * run, b: a + k * run, y: door.y + (next.y - door.y) * k / n, door: false });
  });
  let edge = doors[3].d + LANDING, y = doors[3].y;
  for (let i = 0; !site && i < MAX_END / TREAD; i++) {
    const left = y - ground(edge + TREAD / 2);
    if (left < 0.05) break;
    y -= Math.min(RISER, left);
    out.push({ a: edge, b: edge + TREAD, y, door: false }); edge += TREAD;
  }
  if (!hall) return out;
  // v hale plošina dojde nahoře rovně až ke stěně a ke dveřím, dolní konec tam, kde ho nesrovná podlaha
  const inside = out.filter((t) => t.b > hall[0] + 0.05 && t.a < hall[1] - 0.05), first = inside[0], last = inside[inside.length - 1];
  first.a = hall[0]; last.b = Math.min(last.b, hall[1]);
  // zbytek stupně u stěny patří k předchozímu
  if (inside.length > 1 && last.b - last.a < TREAD - 0.01) { inside.pop(); inside[inside.length - 1].b = last.b; }
  return inside;
}

/** Zem pod nástupištěm mimo Újezd: terén, v horní hale (Petřín) u dveří do kopce, níž dno zářezu. */
export function platformGround(name: string, pose: FunicularPose, rail: (x: number, z: number) => number, terrain: (x: number, z: number) => number): (x: number, z: number) => number {
  if (!HALL_STATIONS.has(name)) return terrain;
  const s = Math.sin(pose.heading), c = Math.cos(pose.heading);
  return (x, z) => (s * (x - pose.x) + c * (z - pose.z) < 0 ? Math.max(terrain(x, z), rail(x, z) + ABOVE_SLAB) : rail(x, z));
}
/** povrch desky trati nesmí plošinou prorůst */
const ABOVE_SLAB = 0.08;
const HALL_STATIONS = new Set(['Petřín']);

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

const CONCRETE = new THREE.Color('#b7b5ae'), SIDE = new THREE.Color('#a9adb2'), UNDER = new THREE.Color('#9cadcb'), YELLOW = new THREE.Color('#e3bd2b'), RAIL = new THREE.Color('#2b3034');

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

  constructor(readonly pose: FunicularPose, readonly side: 1 | -1, ground: (x: number, z: number) => number, hall?: readonly [top: number, bottom: number], private readonly site?: PlatformSite) {
    this.s = Math.sin(pose.heading); this.c = Math.cos(pose.heading);
    const mid = PLATFORM_EDGE + PLATFORM_WIDTH / 2, outer = PLATFORM_EDGE + PLATFORM_WIDTH;
    const at = (u: number, d: number) => { const [x, z] = this.world(u, d); return ground(x, z); };
    this.treads = platformTreads(pose, (d) => at(mid, d), hall, site && { ...site, ground: (d) => at((site.stairs[0] + site.stairs[1]) / 2, d) });
    this.from = this.treads[0].a; this.to = this.treads[this.treads.length - 1].b;
    // hrany průchodu rozdělí stupně jen pro kresbu, výška zůstává
    const T = (site?.passage ?? []).reduce((list, k) => list.flatMap((t) => (t.a < k - 0.02 && t.b > k + 0.02 ? [{ ...t, b: k }, { ...t, a: k }] : [t])), this.treads);
    T.forEach((t, i) => {
      const next = T[i + 1], prev = T[i - 1], [near, far] = t.u ?? [PLATFORM_EDGE, outer], strip = near + (near === PLATFORM_EDGE ? 0.14 : 0);
      const foot = Math.min(at(near, t.a), at(near, t.b), at(far, t.a), at(far, t.b), t.y) - 0.25, bare = this.over((t.a + t.b) / 2), low = bare ? t.y - PLATE : foot;
      if (strip > near) this.quad([near, t.y, t.a], [strip, t.y, t.a], [strip, t.y, t.b], [near, t.y, t.b], [0, 1, 0], YELLOW);
      this.quad([strip, t.y, t.a], [far, t.y, t.a], [far, t.y, t.b], [strip, t.y, t.b], [0, 1, 0], CONCRETE);
      for (const [u, n] of [[near, -1], [far, 1]] as const) this.quad([u, low, t.a], [u, low, t.b], [u, t.y, t.b], [u, t.y, t.a], [n, 0, 0], SIDE);
      if (bare) this.quad([near, low, t.a], [far, low, t.a], [far, low, t.b], [near, low, t.b], [0, -1, 0], UNDER);
      // čelo proti sousedovi: jen rozdíl výšek, u průchodu a tam, kde je soused užší, až dolů
      for (const [q, d, n] of [[prev, t.a, -1], [next, t.b, 1]] as const) {
        const open = !q || this.over((q.a + q.b) / 2) || q.u !== t.u, from = open ? (q && !bare && q.u === t.u ? Math.min(low, q.y) : low) : q.y;
        if (t.y - from > 0.001 && (q || t.y - foot > 0.26 || n > 0)) this.quad([near, from, d], [far, from, d], [far, t.y, d], [near, t.y, d], [0, 0, n], SIDE);
      }
    });
    // v hale je madlo na stěně a svítidla pod stropem
    if (hall) return;
    this.railing(outer - 0.06);
    const doors = T.filter((t) => t.door);
    for (const t of [doors[0], doors[doors.length - 1]]) this.lamp(outer - 0.06, t.b - 0.55, t.y);
  }

  /** bod `u` m od osy vozu na straně nástupiště, `d` m z kopce */
  world(u: number, d: number): [number, number] { const x = u * this.side, { pose } = this; return [pose.x + this.c * x + this.s * d, pose.z - this.s * x + this.c * d]; }

  /** konce části u koleje, bez schodů stranou */
  ends(): [number, number][] { const T = this.treads.filter((t) => t.u?.[0] !== this.site?.stairs[0] || !t.u); return [T[0].a, this.to].map((d) => this.world(PLATFORM_EDGE, d)); }

  /** výška nástupiště v bodě; mimo ně undefined */
  heightAt(x: number, z: number): number | undefined {
    const dx = x - this.pose.x, dz = z - this.pose.z, u = (this.c * dx - this.s * dz) * this.side, d = this.s * dx + this.c * dz;
    if (d < this.from || d > this.to) return undefined;
    const t = this.treads.find((q) => d <= q.b), [near, far] = t?.u ?? [PLATFORM_EDGE, PLATFORM_EDGE + PLATFORM_WIDTH];
    return t && u >= near - 0.02 && u <= far ? t.y : undefined;
  }

  private over(d: number): boolean { return !!this.site && d > this.site.passage[0] && d < this.site.passage[1]; }

  /** plocha nástupiště na zdi jako vrstva kolizí: v průchodu se dá projít pod ní */
  deck(x: number, z: number): { y: number; soffit?: number } | undefined {
    const y = this.heightAt(x, z), { pose } = this;
    return y === undefined ? undefined : this.over(this.s * (x - pose.x) + this.c * (z - pose.z)) ? { y, soffit: y - PLATE } : { y };
  }

  private railing(u: number): void {
    const line: [number, number][] = [], H = 1.05;
    // sloupek na začátku, u každých dveří a na konci; madlo mezi nimi jde rovně
    const T = this.treads.filter((t) => !t.u);
    line.push([T[0].a + 0.1, T[0].y]);
    for (const t of T) if (t.door) line.push([t.b - 1.1, t.y], [t.b - 0.1, t.y]);
    const last = T[T.length - 1]; line.push([last.b - 0.1, last.y]);
    const posts = line.filter(([d], i) => !i || d > line[i - 1][0] + 0.2);
    for (const [d, y] of posts) this.box(u, d, y, 0.05, 0.05, H);
    for (let i = 1; i < posts.length; i++) {
      const [a, ya] = posts[i - 1], [b, yb] = posts[i];
      for (const h of [H, 0.72, 0.4]) this.beam(u, a, ya + h, b, yb + h, 0.045);
      const [ax, az] = this.world(u, a), [bx, bz] = this.world(u, b);
      this.segs.push({ ax, az, bx, bz, base: Math.min(ya, yb) - (this.over((a + b) / 2) ? 0.1 : 1.5), top: Math.max(ya, yb) + H, id: -7100 });
    }
    if (!this.site) return;
    // dolní konec nad zdí uzavírá příčné zábradlí; nahoře vede kolem podesty a po obou okrajích schodů
    const S = this.treads.filter((t) => t.u), plate = S[S.length - 1], out = this.site.stairs[1] - 0.06, [foot] = S;
    this.guard([PLATFORM_EDGE + 0.12, last.b - 0.1, last.y], [u, last.b - 0.1, last.y]);
    this.guard([u, plate.b - 0.04, plate.y], [out, plate.b - 0.04, plate.y]);
    this.guard([out, plate.b - 0.04, plate.y], [out, plate.a, plate.y]);
    this.guard([out, plate.a, plate.y], [out, foot.a + 0.1, foot.y]);
    const inner = this.site.stairs[0] + 0.06;
    this.guard([PLATFORM_EDGE + 0.12, plate.a + 0.06, plate.y], [inner, plate.a + 0.06, plate.y]);
    this.guard([inner, plate.a, plate.y], [inner, foot.a + 0.1, foot.y]);
  }

  /** rovný díl zábradlí mezi dvěma sloupky [u, d, y] */
  private guard([ua, da, ya]: Triple, [ub, db, yb]: Triple): void {
    const H = 1.05, l = Math.hypot(ub - ua, db - da), nu = (db - da) / l, nd = -(ub - ua) / l, w = 0.022;
    for (const [q, d, y] of [[ua, da, ya], [ub, db, yb]] as const) this.box(q, d, y, 0.05, 0.05, H);
    for (const h of [H, 0.72, 0.4]) for (const n of [-1, 1]) this.quad([ua + nu * n * w, ya + h - w, da + nd * n * w], [ub + nu * n * w, yb + h - w, db + nd * n * w], [ub + nu * n * w, yb + h + w, db + nd * n * w], [ua + nu * n * w, ya + h + w, da + nd * n * w], [nu * n, 0, nd * n], RAIL);
    const [ax, az] = this.world(ua, da), [bx, bz] = this.world(ub, db);
    this.segs.push({ ax, az, bx, bz, base: Math.min(ya, yb) - 0.1, top: ya + H, topB: yb + H, id: -7100 });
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
