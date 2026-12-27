// Haly dolní a horní stanice lanovky na Petřín: duté stavby s průjezdem pro vůz místo plných kvádrů z OSM. Zjednodušeně
// podle fotografií (docs/ULTRA.md): bílé stěny s šedým kamenným soklem, pás oken pod stropem, portál s roletou, bez nápisů.
import * as THREE from 'three';
import { UJEZD_EXIT, type ExitStep } from './funicularCut';
import type { Seg } from '../world/Collision';
import { LampStyle } from '../city/lampLayout';
import { PLATFORM_EDGE, PLATFORM_WIDTH, type FunicularPlatform, type FunicularPose } from './funicularPlatforms';

type V3 = readonly [u: number, y: number, d: number];
/** budova bez vnitřku vedle haly: okraje v osách vozu a výška střechy nad zemí */
interface Block { u: [number, number]; d: [number, number]; h: number; /** okna: strana, od, do, spodek a vršek nad zemí */ windows: ['u0' | 'u1' | 'd0' | 'd1', number, number, number, number][] }
export interface HallSpec {
  /** okraje haly v metrech z kopce od středu stojícího vozu */
  d: [top: number, bottom: number];
  /** vjezd je na horním, nebo dolním konci */
  portal: 'top' | 'bottom';
  /** strop po částech: konec části a výška spodku stropu nad středem vozu na začátku a na konci části */
  roof: { to: number; from: number; end: number }[];
  /** dveře v podélné stěně: strana (+1 = vlevo při pohledu z kopce), od, do */
  doors: { side: 1 | -1; a: number; b: number }[];
  wall: string;
  blocks: Block[];
  /** úsek s nástupišti, když je hala delší */
  platform?: [top: number, bottom: number];
  /** tloušťka stavby nad stropem; bez ní je střecha jen deska */
  over?: number;
  /** východ schodištěm stranou přes přízemní budovu stanice (`UJEZD_EXIT`): její obrys, výška nad dveřmi a okna v čele u dveří */
  vestibule?: { outline: readonly (readonly [u: number, d: number])[]; h: number; windows: readonly (readonly [number, number])[] };
  /** svítidla v m z kopce od středu vozu, jinak uprostřed každé části střechy */
  lights?: number[];
}
/** schody z nástupiště nahoru na náměstíčko (`FunicularCut`): plocha pod nimi začíná za přechodem `from` */
export interface HallExit { from: number; landing: number; stairs: readonly ExitStep[] }

/** zeď je hned za nástupištěm */
export const HALL_HALF = PLATFORM_EDGE + PLATFORM_WIDTH + 0.02;
const INNER = HALL_HALF - 0.12;
const THICK = 0.26, WINDOW = 0.85, PORTAL_HALF = 1.62, DOOR_H = 2.2, C = (v: string) => new THREE.Color(v);
const WHITE = C('#e2ded2'), DADO = C('#8f9295'), ROOF = C('#5b5d5e'), DARK = C('#23272a'), FLOOR = C('#8d8a84'), GLASS = C('#4b5a63'), RISER = C('#66696b'), NOSING = C('#c4bfb2'), EDGE = C('#e3bd2b'), WOOD = C('#6b4a33');

export const HALLS: Record<string, HallSpec> = {
  // stanice pod úrovní ulice: horní konec míří do zářezu trati, za vozem se bočními dveřmi a po schodech vychází na náměstíčko
  Újezd: {
    d: [-7, UJEZD_EXIT.hall], platform: [-7, 7.8], portal: 'top', wall: '#aaa294', doors: [{ side: -1, a: UJEZD_EXIT.d0, b: UJEZD_EXIT.d1 }], lights: [-4.5, 1.5, 8.6],
    roof: [{ to: UJEZD_EXIT.hall, from: 6.73, end: 6.73 }], over: 2.4, blocks: [],
    // obrys budovy 390797488 z OSM; roh u haly je u stěny domu 519682728
    vestibule: { outline: [[-3.48, 7.8], [-13.5, 7.8], [-14, 18.2], [-5.2, 18.2], [-5.6, 14.3], [-3.48, 13.8]], h: 3.9, windows: [[-13.4, -11.4], [-7.4, -5.8]] },
  },
  // vstup z parku pod stříškou na severní straně, vjezd dole; nad halou stojí budova s pokladnou a strojovnou
  Petřín: {
    d: [-8.4, 8.4], portal: 'bottom', wall: '#a89f8e', doors: [{ side: -1, a: -8.2, b: -7 }],
    // výška střechy nad terénem kolem je 4–5 m, vůz stojí v zářezu pod ním
    roof: [{ to: 0.6, from: 7.55, end: 7.55 }, { to: 8.4, from: 6.6, end: 6.6 }],
    blocks: [
      { u: [6.3, 19.8], d: [-26.8, -6.6], h: 6.6, windows: [['d0', 7.6, 10.4, 1.7, 3.3], ['d0', 12.4, 15.2, 1.7, 3.3], ['d0', 7.2, 18.8, 4.9, 5.6], ['u1', -25, -21, 1.7, 3.3], ['u1', -18, -14, 1.7, 3.3], ['u1', -25.5, -8, 4.9, 5.6], ['d1', 8, 18, 1.7, 3.1]] },
      { u: [-2, 6.3], d: [-27.6, -8.4], h: 4.3, windows: [['d0', -1, 5.4, 0.4, 2.9], ['u0', -26, -14.6, 1.4, 2.9]] },
    ],
  },
};

/** výška lomené čáry [d, y] v místě `d` */
function along(line: readonly (readonly [number, number])[], d: number): number {
  let i = 1;
  while (i < line.length - 1 && d > line[i][0]) i++;
  const [a, ya] = line[i - 1], [b, yb] = line[i];
  return ya + (yb - ya) * Math.max(0, Math.min(1, (d - a) / (b - a)));
}

export class FunicularHall {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly segs: Seg[] = [];
  readonly lamps: { x: number; y: number; z: number; yaw: number; style: LampStyle; head: number; power: number }[] = [];
  private readonly s: number;
  private readonly c: number;

  constructor(readonly spec: HallSpec, readonly pose: FunicularPose, private readonly platforms: readonly FunicularPlatform[], private readonly ground: (x: number, z: number) => number, exit?: HallExit) {
    this.s = Math.sin(pose.heading); this.c = Math.cos(pose.heading);
    const wall = C(spec.wall), [d0, d1] = spec.d, W = HALL_HALF, O = W + THICK;
    for (const side of [1, -1] as const) this.side(side, wall);
    // čela: plná zeď s vysokým oknem, nebo portál
    for (const [d, n] of [[d0, -1], [d1, 1]] as const) {
      const open = (spec.portal === 'top') === (n < 0), top = this.roofAt(d), y = this.floor(0, d);
      const holes = open ? [{ a: -PORTAL_HALF, b: PORTAL_HALF, lo: y - 1, hi: Math.min(top - 0.2, y + 4.6) }] : spec.vestibule ? [] : [{ a: -W + 0.6, b: W - 0.6, lo: top - 1.25, hi: top - 0.35 }];
      this.panel((u, h) => [u, h, d + n * THICK / 2], [0, 0, n], -O, O, () => y - 0.7, () => top, holes, wall);
      this.panel((u, h) => [u, h, d - n * 0.02], [0, 0, -n], -W, W, () => y - 0.1, () => top, holes, WHITE, (u) => (this.platformAt(u, d - n * 0.2) ?? y) + 1.05);
      for (const h of holes) this.reveal((u, v, k) => [u, v, d + n * (k * (THICK / 2 + 0.02) - 0.02)], h, open ? DARK : wall);
      // dveře až v rohu haly: vnitřní líc čela stojí 2 cm před ostěním, bez zakrytí by bylo ze schodů vidět ven
      for (const q of spec.doors) if (Math.abs((n < 0 ? q.a : q.b) - d) < 0.02) {
        const u = q.side * W, k = d - n * 0.02, dado = Math.min(top, y + 1.05);
        for (const [lo, hi, tone] of [[y - 0.5, dado, DADO], [dado, top, WHITE]] as const) this.quad([u, lo, k], [u, lo, d], [u, hi, d], [u, hi, k], [q.side, 0, 0], tone);
      }
      if (open) {
        const h = holes[0], roll = d - n * 0.06;
        this.box([h.a - 0.15, h.hi - 0.42, Math.min(roll, roll - n * 0.3)], [h.b + 0.15, h.hi + 0.02, Math.max(roll, roll - n * 0.3)], DARK);
        this.seg(-O, d, h.a, d, y, top + (spec.over ?? 0)); this.seg(h.b, d, O, d, y, top + (spec.over ?? 0));
      } else {
        if (holes.length) for (let k = 1; k < 4; k++) { const u = holes[0].a + (holes[0].b - holes[0].a) * k / 4; this.box([u - 0.035, holes[0].lo, d - 0.05], [u + 0.035, holes[0].hi, d + 0.05], DARK); }
        this.seg(-O, d, O, d, y, top + (spec.over ?? 0));
      }
    }
    // střecha po částech, mezi nimi svislá stěna s oknem
    let from = d0;
    spec.roof.forEach((r, i) => {
      const y = pose.y, a = from - (i ? 0 : 0.35), b = r.to + (i === spec.roof.length - 1 ? 0.35 : 0), e = O + 0.3, slope = (r.end - r.from) / (r.to - from), ya = y + r.from + slope * (a - from), yb = y + r.from + slope * (b - from), T = spec.over ?? 0.24;
      this.quad([-e, ya + T, a], [e, ya + T, a], [e, yb + T, b], [-e, yb + T, b], [0, 1, 0], ROOF);
      { const w = spec.over ? O : e, p = spec.over ? d0 : a, q = spec.over ? d1 : b; this.quad([-w, ya, p], [w, ya, p], [w, yb, q], [-w, yb, q], [0, -1, 0], WHITE); }
      // boky střechy; nad stanicí pod ulicí pokračuje zeď a přesah má jen římsa
      const rim = spec.over ? 0.22 : T;
      for (const n of [-1, 1] as const) this.quad([n * e, ya + T - rim, a], [n * e, yb + T - rim, b], [n * e, yb + T, b], [n * e, ya + T, a], [n, 0, 0], DARK);
      for (const [d, h, n] of [[a, ya, -1], [b, yb, 1]] as const) this.quad([-e, h + T - rim, d], [e, h + T - rim, d], [e, h + T, d], [-e, h + T, d], [0, 0, n], DARK);
      if (spec.over) {
        const p = d0 - THICK / 2, q = d1 + THICK / 2, low = ya + T - rim;
        this.quad([-e, low, a], [e, low, a], [e, low, b], [-e, low, b], [0, -1, 0], DARK);
        for (const n of [-1, 1] as const) this.quad([n * O, ya, p], [n * O, ya, q], [n * O, low, q], [n * O, low, p], [n, 0, 0], wall);
        for (const [d, n] of [[p, -1], [q, 1]] as const) this.quad([-O, ya, d], [O, ya, d], [O, low, d], [-O, low, d], [0, 0, n], wall);
      }
      const next = spec.roof[i + 1];
      if (next) {
        const lo = y + next.from + T, hi = yb;
        this.quad([-O, y + next.from, r.to], [O, y + next.from, r.to], [O, lo + 0.05, r.to], [-O, lo + 0.05, r.to], [0, 0, 1], wall);
        this.quad([-W, y + next.from, r.to], [W, y + next.from, r.to], [W, lo + 0.05, r.to], [-W, lo + 0.05, r.to], [0, 0, -1], WHITE);
        for (let k = 0; k <= 6; k++) { const u = -W + 2 * W * k / 6; this.box([u - 0.04, lo, r.to - 0.05], [u + 0.04, hi, r.to + 0.05], DARK); }
      }
      // svítidla pod stropem nad oběma nástupišti
      for (const mid of spec.lights ?? [(from + r.to) / 2]) for (const side of [1, -1]) {
        const h = y + r.from + slope * (mid - from), u = side * (PLATFORM_EDGE + PLATFORM_WIDTH / 2), [x, z] = this.world(u, mid);
        this.box([u - 0.09, h - 0.12, mid - 0.9], [u + 0.09, h - 0.02, mid + 0.9], WHITE);
        const y0 = this.platformAt(u, mid) ?? this.floor(u, mid);
        // `head` = svítidlo už kreslí hala, bez pouličního sloupu; jas nízký, čtyři svítidla se na bílých stěnách sčítají
        this.lamps.push({ x, y: y0, z, yaw: pose.heading, style: LampStyle.Modern, head: h - 0.12 - y0, power: spec.over ? 0.19 : 0.3 });
      }
      from = r.to;
    });
    // podlaha: kolejová jáma a přechod za vozem, po metru podle terénu
    const pit = exit?.from ?? d1;
    for (let d = d0; d < pit - 1e-6; d++) {
      const q = Math.min(d + 1, pit), at = (u: number, k: number, lift = 0.035): V3 => [u, this.pit(u, k) + lift, k];
      for (const [a, b] of [[-W, -PLATFORM_EDGE], [-PLATFORM_EDGE, PLATFORM_EDGE], [PLATFORM_EDGE, W]] as const) {
        // pod nástupišti po celé délce haly leží podlaha níž, aby nahoře nezakryla podestu
        const lift = spec.over || a + b === 0 ? 0.035 : -0.1;
        this.quad(at(a, d, lift), at(b, d, lift), at(b, q, lift), at(a, q, lift), [0, 1, 0], FLOOR);
      }
    }
    if (exit) this.exit(exit, d1);
    if (exit && spec.vestibule) this.vestibule(spec.vestibule, exit.landing, exit.stairs[exit.stairs.length - 1].y, wall);
    for (const b of spec.blocks) this.block(b, wall);
  }

  /** přechod za vozem a schody nahoru na náměstíčko */
  private exit({ from, landing, stairs }: HallExit, end: number): void {
    const W = HALL_HALF, E = UJEZD_EXIT, flat = ([a, b]: readonly [number, number], [p, q]: readonly [number, number], y: number, color: THREE.Color) => this.quad([a, y, p], [b, y, p], [b, y, q], [a, y, q], [0, 1, 0], color);
    const pit = this.floor(0, from - 0.01) + 0.035;
    if (Math.abs(pit - landing) > 0.01) this.quad([-W, Math.min(pit, landing), from], [W, Math.min(pit, landing), from], [W, Math.max(pit, landing), from], [-W, Math.max(pit, landing), from], [0, 0, pit > landing ? 1 : -1], DADO);
    flat([-W, W], [from, end], landing, FLOOR); flat([E.foot, -W], [E.d0, E.d1], landing, FLOOR);
    let y = landing;
    stairs.forEach(({ u, d, y: top, along }, i) => {
      // tmavá podstupnice na hraně, ze které se stoupá, a světlá hrana, ať stupně nesplývají ani v noci; žlutá hrana na začátku a konci obou ramen
      const mark = i === 0 || i === stairs.length - 1 || stairs[i + 1].along !== along || stairs[i - 1].along !== along;
      if (along === 'u') {
        this.quad([u[1], y, d[0]], [u[1], y, d[1]], [u[1], top, d[1]], [u[1], top, d[0]], [1, 0, 0], RISER);
        flat([u[1] - 0.05, u[1]], d, top, mark ? EDGE : NOSING);
        flat([u[0], u[1] - 0.05], d, top, FLOOR);
      } else {
        this.quad([u[0], y, d[0]], [u[1], y, d[0]], [u[1], top, d[0]], [u[0], top, d[0]], [0, 0, -1], RISER);
        flat(u, [d[0], d[0] + 0.05], top, mark ? EDGE : NOSING);
        flat(u, [d[0] + 0.05, d[1]], top, FLOOR);
      }
      y = top;
    });
  }

  /** Přízemní budova s východem: schodiště uvnitř, plný obrys zvenku a dveře ve výšce náměstíčka. */
  private vestibule({ outline, h, windows }: NonNullable<HallSpec['vestibule']>, landing: number, street: number, wall: THREE.Color): void {
    const E = UJEZD_EXIT, W = HALL_HALF + THICK, top = street + h, ceil = street + 3, door = { a: (E.far + E.near) / 2 - 0.9, b: (E.far + E.near) / 2 + 0.9, lo: street - 1, hi: street + 2.35 }, IN = E.out - THICK;
    const low = (u: number, d: number) => this.floor(u, d), rail = 1.05;
    // vnitřní líce ramen, podesty a chodby, sokl sleduje schody
    for (const [d, n, a] of [[E.d0, 1, E.far], [E.d1, -1, E.near]] as const) this.panel((u, v) => [u, v, d], [0, 0, n], a, -W, (u) => low(u, 10.5) - 0.4, () => ceil, [], WHITE, (u) => low(u, 10.5) + rail);
    this.panel((d, v) => [E.far, v, d], [1, 0, 0], E.d0, IN, (d) => low(E.far + 0.5, d) - 0.4, () => ceil, [], WHITE, (d) => low(E.far + 0.5, d) + rail);
    this.panel((d, v) => [E.near, v, d], [-1, 0, 0], E.d1, IN, (d) => low(E.near - 0.5, d + 0.01) - 0.4, () => ceil, [], WHITE, (d) => low(E.near - 0.5, d + 0.01) + rail);
    this.panel((u, v) => [u, v, IN], [0, 0, -1], E.far, E.near, () => street - 0.4, () => ceil, [door], WHITE, () => street + rail);
    this.quad([E.far, ceil, E.d0], [-W, ceil, E.d0], [-W, ceil, E.d1], [E.far, ceil, E.d1], [0, -1, 0], WHITE);
    this.quad([E.far, ceil, E.d1], [E.near, ceil, E.d1], [E.near, ceil, IN], [E.far, ceil, IN], [0, -1, 0], WHITE);
    this.reveal((u, v, k) => [u, v, IN + THICK * k], door, wall);
    // rám otevřených dveří s nadsvětlíkem
    for (const u of [door.a + 0.04, door.b - 0.04]) this.box([u - 0.04, street, E.out - 0.16], [u + 0.04, door.hi, E.out - 0.04], DARK);
    for (const v of [street + 2.02, door.hi - 0.04]) this.box([door.a, v - 0.04, E.out - 0.16], [door.b, v + 0.04, E.out - 0.04], DARK);
    for (const n of [-1, 1] as const) this.quad([door.a, street + 2.02, E.out - 0.1], [door.b, street + 2.02, E.out - 0.1], [door.b, door.hi, E.out - 0.1], [door.a, door.hi, E.out - 0.1], [0, 0, n], GLASS);
    // vnější stěny po obrysu a plochá střecha s římsou
    outline.forEach(([u0, d0], i) => {
      const [u1, d1] = outline[(i + 1) % outline.length], front = d0 === E.out && d1 === E.out, l = Math.hypot(u1 - u0, d1 - d0), n: V3 = [(d0 - d1) / l, 0, (u1 - u0) / l];
      const foot = Math.min(this.floor(u0, d0), this.floor(u1, d1), street) - 0.4;
      if (i === outline.length - 1) return; // strana k hale
      if (front) this.panel((u, v) => [u, v, E.out], [0, 0, 1], u0, u1, () => foot, () => top, [door], wall);
      else this.quad([u0, foot, d0], [u1, foot, d1], [u1, top, d1], [u0, top, d0], n, wall);
      this.quad([u0 + n[0] * 0.03, top - 0.2, d0 + n[2] * 0.03], [u1 + n[0] * 0.03, top - 0.2, d1 + n[2] * 0.03], [u1 + n[0] * 0.03, top + 0.05, d1 + n[2] * 0.03], [u0 + n[0] * 0.03, top + 0.05, d0 + n[2] * 0.03], n, DARK);
      for (const [a, b] of front ? [[u0, door.a], [door.b, u1]] : [[0, 0]]) if (front) this.seg(a, E.out, b, E.out, foot, top); else this.seg(u0, d0, u1, d1, foot, top);
    });
    const roof = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], y: number) => this.quad([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [c[0], y, c[1]], [0, 1, 0], ROOF);
    for (let i = 2; i < outline.length; i++) roof(outline[i], outline[(i + 1) % outline.length], outline[1], top + 0.05);
    // klín mezi čelem haly a šikmou stěnou domu: střecha haly pokračuje až k němu
    const corner = outline[outline.length - 1], over = this.roofAt(E.hall) + (this.spec.over ?? 0);
    roof([-W, E.hall], corner, [W, E.hall + 0.3], over);
    this.quad([-W, top - 0.2, E.hall], [-W, top - 0.2, corner[1]], [-W, over, corner[1]], [-W, over, E.hall], [-1, 0, 0], wall);
    for (const [a, b] of windows) {
      this.quad([a, street + 0.9, E.out + 0.03], [b, street + 0.9, E.out + 0.03], [b, street + 2.6, E.out + 0.03], [a, street + 2.6, E.out + 0.03], [0, 0, 1], GLASS);
      for (let k = 0; k <= 2; k++) { const u = a + (b - a) * k / 2; this.box([u - 0.04, street + 0.9, E.out], [u + 0.04, street + 2.6, E.out + 0.06], DARK); }
    }
    // kolize vnitřních stěn a madla
    const base = landing - 0.5;
    this.seg(-W, E.d0, E.far, E.d0, base, top); this.seg(E.far, E.d0, E.far, E.out, base, top); this.seg(-W, E.d1, E.near, E.d1, base, top); this.seg(E.near, E.d1, E.near, E.out, base, top);
    const turn = this.floor(E.far + 0.5, 10.5), run = (p: V3, q: V3) => this.beamTo(p, q, 0.05);
    for (const d of [E.d0 + 0.08, E.d1 - 0.08]) run([E.foot, landing + 0.95, d], [E.near, turn + 0.95, d]);
    for (const u of [E.far + 0.08, E.near - 0.08]) run([u, turn + 0.95, E.d1], [u, street + 0.95, E.d1 + (E.out - E.d1) * 0.57]);
    // svítidla nad oběma rameny a u dveří
    for (const [u, d] of [[-6, 10.6], [-9.4, 13], [-9.4, 16.6]] as const) {
      const [x, z] = this.world(u, d), y0 = low(u, d);
      this.box([u - 0.09, ceil - 0.1, d - 0.6], [u + 0.09, ceil - 0.02, d + 0.6], WHITE);
      this.lamps.push({ x, y: y0, z, yaw: this.pose.heading, style: LampStyle.Modern, head: ceil - 0.1 - y0, power: 0.19 });
    }
  }

  world(u: number, d: number): [number, number] { return [this.pose.x + this.c * u + this.s * d, this.pose.z - this.s * u + this.c * d]; }
  /** dno pod nástupišti; v hale vykopané pod terénem se čte uvnitř výřezu, aby do ní okolní svah nezasáhl */
  private pit(u: number, d: number): number { return this.floor(this.spec.over ? u : Math.max(-INNER, Math.min(INNER, u)), d); }
  private floor(u: number, d: number): number { return this.ground(...this.world(u, d)); }
  private platformAt(u: number, d: number): number | undefined { const [x, z] = this.world(u, d); for (const p of this.platforms) { const y = p.heightAt(x, z); if (y !== undefined) return y; } return undefined; }
  private roofAt(d: number): number {
    let from = this.spec.d[0];
    for (const r of this.spec.roof) { if (d <= r.to) return this.pose.y + r.from + (r.end - r.from) * (d - from) / (r.to - from); from = r.to; }
    return this.pose.y + this.spec.roof[this.spec.roof.length - 1].end;
  }

  /** podélná stěna: zeď, pás oken pod stropem, dveře a madlo */
  private side(side: 1 | -1, wall: THREE.Color): void {
    const { spec } = this, [d0, d1] = spec.d, W = HALL_HALF * side, O = (HALL_HALF + THICK) * side, H = (HALL_HALF - 0.09) * side;
    const doors = spec.doors.filter((q) => q.side === side), base = (d: number) => this.platformAt((HALL_HALF - 0.4) * side, d) ?? this.pit(W, d);
    const flights = spec.over ? [] : this.flights(side), pitch = (d: number) => (flights.length ? along(flights, d) : base(d)), dado = (d: number) => pitch(d) + 1.05;
    const holes = doors.map(({ a, b }) => ({ a, b, lo: Math.min(this.floor(O, a), this.floor(O, b), base((a + b) / 2)) - 0.5, hi: Math.max(base(a), base(b), base((a + b) / 2)) + DOOR_H }));
    let from = d0;
    for (const r of spec.roof) {
      const sill = (d: number) => this.roofAt(d) - WINDOW - 0.18, eave = (d: number) => this.roofAt(Math.min(d, r.to)), H0 = holes.filter((h) => h.a >= from - 1e-6 && h.b <= r.to + 1e-6), b = r.to;
      // pod úrovní ulice okna nejsou: plná zeď až ke stropu, dokud terén venku neklesne pod parapet
      let a = from;
      if (spec.over && doors.length) a = b;
      else if (spec.over) while (a < b && this.floor(O, a) > sill(a) - 0.25) a = Math.min(b, a + 1.2);
      if (a > from) {
        this.panel((d, h) => [W, h, d], [-side, 0, 0], from, a, (d) => Math.min(base(d), this.pit(W, d)) - 0.4, eave, H0, WHITE, dado);
        this.panel((d, h) => [O, h, d], [side, 0, 0], from, a, (d) => Math.min(eave(d), this.floor(O, d) - 0.35), eave, H0, wall);
        this.quad([W, sill(a), a], [O, sill(a), a], [O, eave(a), a], [W, eave(a), a], [0, 0, 1], WHITE);
      }
      from = r.to;
      if (b - a < 1e-6) continue; // celá stěna bez oken
      this.panel((d, h) => [O, h, d], [side, 0, 0], a, b, (d) => this.floor(O, d) - 0.35, sill, H0, wall);
      this.panel((d, h) => [W, h, d], [-side, 0, 0], a, b, (d) => Math.min(base(d), this.pit(W, d)) - (spec.over ? 0.4 : 0.05), sill, H0, WHITE, dado);
      // parapet a překlad oken, sloupky po 1,4 m
      this.quad([W, sill(a), a], [O, sill(a), a], [O, sill(b), b], [W, sill(b), b], [0, 1, 0], WHITE);
      for (const [u, n] of [[O, side], [W, -side]] as const) this.quad([u, eave(a) - 0.18, a], [u, eave(b) - 0.18, b], [u, eave(b), b], [u, eave(a), a], [n, 0, 0], n === side ? wall : WHITE);
      this.quad([W, eave(a) - 0.18, a], [O, eave(a) - 0.18, a], [O, eave(b) - 0.18, b], [W, eave(b) - 0.18, b], [0, -1, 0], WHITE);
      const n = Math.round((b - a) / 1.4), m = (W + O) / 2;
      for (let k = 0; k <= n; k++) { const d = a + (b - a) * k / n, w = k % 3 ? 0.035 : 0.09; this.box([m - 0.05, sill(d), Math.max(a, d - w)], [m + 0.05, eave(d) - 0.18, Math.min(b, d + w)], k % 3 ? DARK : wall); }
    }
    for (const h of holes) this.reveal((d, v, k) => [W + (O - W) * k, v, d], h, wall);
    // kolize zdi s mezerou u dveří a madlo 95 cm nad stupni
    const cuts = [d0, ...doors.flatMap((q) => [q.a, q.b]), d1], mid = (W + O) / 2;
    for (let i = 0; i < cuts.length; i += 2) {
      const [a, b] = [cuts[i], cuts[i + 1]];
      if (b - a < 0.05) continue;
      this.seg(mid, a, mid, b, Math.min(this.floor(O, a), this.floor(O, b), this.pit(W, a + 0.05), this.pit(W, b - 0.05), base(Math.min(b, spec.platform?.[1] ?? b) - 0.1)) - 0.5, Math.max(this.roofAt(a), this.roofAt(b)) + (spec.over ?? 0));
      const line = [a + 0.15, ...(spec.over ? [-4.2, 4.4, 7.7, 8.6] : flights.map(([d]) => d)).filter((d) => d > a + 0.4 && d < b - 0.4), b - 0.15];
      for (let k = 1; k < line.length; k++) this.beam(H, line[k - 1], pitch(line[k - 1]) + 0.95, line[k], pitch(line[k]) + 0.95, 0.05);
    }
  }

  /** Spojnice hran stupňů [d, y]: na podestách a u dveří vozu vodorovná, mezi nimi rovnoběžná se schody. */
  private flights(side: 1 | -1): [number, number][] {
    const T = this.platforms.find((p) => p.side === side)?.treads ?? [], out: [number, number][] = [];
    T.forEach((t, i) => { if (t.b - t.a > 0.5) { const q = T[i - 1]; out.push([t.a + (out.length && q ? q.b - q.a : 0), t.y], [t.b, t.y]); } });
    return out;
  }

  /**
   * Svislá stěna od `a` do `b` s obdélníkovými otvory. `at` převádí polohu podél stěny a výšku na bod, `dado` je horní
   * hrana soklu. Dělí se po metru, aby pata i sokl sledovaly schody.
   */
  private panel(at: (t: number, y: number) => V3, n: V3, a: number, b: number, lo: (t: number) => number, hi: (t: number) => number, holes: readonly Hole[], color: THREE.Color, dado?: (t: number) => number): void {
    const cuts = [a, b, ...holes.flatMap((h) => [h.a, h.b])].sort((p, q) => p - q), t = [a];
    for (const c of cuts) while (c > t[t.length - 1] + 1e-6) t.push(c - t[t.length - 1] > 1.45 ? t[t.length - 1] + 1.2 : c);
    for (let i = 1; i < t.length; i++) {
      const p = t[i - 1], q = t[i], hole = holes.find((h) => (p + q) / 2 > h.a && (p + q) / 2 < h.b), L = [lo(p), lo(q)], H = [hi(p), hi(q)];
      const strip = (l0: number, l1: number, h0: number, h1: number, c: THREE.Color) => { if (h0 > l0 + 0.01 || h1 > l1 + 0.01) this.quad(at(p, l0), at(q, l1), at(q, Math.max(h1, l1)), at(p, Math.max(h0, l0)), n, c); };
      const split = (l0: number, l1: number, h0: number, h1: number) => {
        if (!dado) { strip(l0, l1, h0, h1, color); return; }
        const m0 = Math.min(h0, Math.max(l0, dado(p + 0.01))), m1 = Math.min(h1, Math.max(l1, dado(q - 0.01)));
        strip(l0, l1, m0, m1, DADO); strip(m0, m1, h0, h1, color);
      };
      if (!hole) split(L[0], L[1], H[0], H[1]);
      else { split(L[0], L[1], Math.max(L[0], hole.lo), Math.max(L[1], hole.lo)); split(hole.hi, hole.hi, H[0], H[1]); }
    }
  }
  /** ostění otvoru; `k` jde od vnitřního líce (0) k vnějšímu (1) */
  private reveal(at: (t: number, y: number, k: number) => V3, h: Hole, color: THREE.Color): void {
    const N = (p: V3, q: V3): V3 => { const v = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
    const mid = (h.a + h.b) / 2, m = (h.lo + h.hi) / 2;
    for (const t of [h.a, h.b]) this.quad(at(t, h.lo, 0), at(t, h.lo, 1), at(t, h.hi, 1), at(t, h.hi, 0), N(at(t, m, 0), at(mid, m, 0)), color);
    for (const y of [h.lo, h.hi]) this.quad(at(h.a, y, 0), at(h.b, y, 0), at(h.b, y, 1), at(h.a, y, 1), N(at(mid, y, 0), at(mid, m, 0)), color);
  }

  /** uzavřená budova vedle haly s okny */
  private block({ u: [u0, u1], d: [d0, d1], h, windows }: Block, wall: THREE.Color): void {
    const corners = [[u0, d0], [u1, d0], [u1, d1], [u0, d1]].map(([u, d]) => this.floor(u, d)), foot = Math.min(...corners) - 0.4, y = corners.reduce((a, b) => a + b) / 4, top = y + h;
    this.quad([u0, foot, d0], [u0, foot, d1], [u0, top, d1], [u0, top, d0], [-1, 0, 0], wall); this.quad([u1, foot, d0], [u1, foot, d1], [u1, top, d1], [u1, top, d0], [1, 0, 0], wall);
    this.quad([u0, foot, d0], [u1, foot, d0], [u1, top, d0], [u0, top, d0], [0, 0, -1], wall); this.quad([u0, foot, d1], [u1, foot, d1], [u1, top, d1], [u0, top, d1], [0, 0, 1], wall);
    this.box([u0 - 0.2, top, d0 - 0.2], [u1 + 0.2, top + 0.22, d1 + 0.2], ROOF);
    for (const [face, a, b, lo, hi] of windows) {
      const across = face === 'd0' || face === 'd1', plane = { u0: u0 - 0.03, u1: u1 + 0.03, d0: d0 - 0.03, d1: d1 + 0.03 }[face], out = face === 'u0' || face === 'd0' ? -1 : 1;
      const at = (t: number, v: number, k = 0): V3 => across ? [t, y + v, plane + out * k] : [plane + out * k, y + v, t], n: V3 = across ? [0, 0, out] : [out, 0, 0];
      this.quad(at(a, lo), at(b, lo), at(b, hi), at(a, hi), n, GLASS);
      const cols = Math.max(2, Math.round((b - a) / 0.95)), f = 0.045, bar = (p: number, q: number, l: number, m: number) => this.quad(at(p, l, 0.02), at(q, l, 0.02), at(q, m, 0.02), at(p, m, 0.02), n, WOOD);
      for (let k = 0; k <= cols; k++) { const t = a + (b - a) * k / cols; bar(t - f, t + f, lo, hi); }
      for (const v of hi - lo > 1 ? [lo, (lo + hi) / 2, hi] : [lo, hi]) bar(a, b, v - f, v + f);
    }
    for (const [a, b, p, q] of [[u0, d0, u1, d0], [u1, d0, u1, d1], [u1, d1, u0, d1], [u0, d1, u0, d0]]) this.seg(a, b, p, q, foot, top);
  }

  private seg(u0: number, d0: number, u1: number, d1: number, base: number, top: number): void {
    const [ax, az] = this.world(u0, d0), [bx, bz] = this.world(u1, d1);
    this.segs.push({ ax, az, bx, bz, base, top, id: -7101 });
  }
  private box([a, y0, p]: V3, [b, y1, q]: V3, color: THREE.Color): void {
    for (const [u, n] of [[Math.min(a, b), -1], [Math.max(a, b), 1]] as const) this.quad([u, y0, p], [u, y0, q], [u, y1, q], [u, y1, p], [n, 0, 0], color);
    for (const [y, n] of [[y0, -1], [y1, 1]] as const) this.quad([a, y, p], [b, y, p], [b, y, q], [a, y, q], [0, n, 0], color);
    for (const [d, n] of [[p, -1], [q, 1]] as const) this.quad([a, y0, d], [b, y0, d], [b, y1, d], [a, y1, d], [0, 0, n], color);
  }
  private beam(u: number, a: number, ya: number, b: number, yb: number, w: number): void {
    const h = w / 2;
    for (const n of [-1, 1] as const) {
      this.quad([u + n * h, ya - h, a], [u + n * h, yb - h, b], [u + n * h, yb + h, b], [u + n * h, ya + h, a], [n, 0, 0], DARK);
      this.quad([u - h, ya + n * h, a], [u + h, ya + n * h, a], [u + h, yb + n * h, b], [u - h, yb + n * h, b], [0, n, 0], DARK);
    }
  }
  /** šikmé madlo v libovolném směru: dvě svislé a dvě vodorovné stěny */
  private beamTo(p: V3, q: V3, w: number): void {
    const l = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1, a = (q[2] - p[2]) / l, b = -(q[0] - p[0]) / l, h = w / 2, at = (o: V3, k: number, v: number): V3 => [o[0] + a * k, o[1] + v, o[2] + b * k];
    for (const n of [-h, h]) { this.quad(at(p, n, -h), at(q, n, -h), at(q, n, h), at(p, n, h), [Math.sign(n) * a, 0, Math.sign(n) * b], DARK); this.quad(at(p, -h, n), at(p, h, n), at(q, h, n), at(q, -h, n), [0, Math.sign(n), 0], DARK); }
  }
  private quad(p: V3, q: V3, r: V3, t: V3, n: V3, color: THREE.Color): void {
    const V = [p, q, r, t].map(([u, y, d]) => { const [x, z] = this.world(u, d); return [x, y, z] as const; }), nx = this.c * n[0] + this.s * n[2], nz = -this.s * n[0] + this.c * n[2], [A, B, D] = V;
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
    const facing = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * nz;
    for (const i of facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.position.push(...V[i]); this.normal.push(nx, n[1], nz); this.color.push(color.r, color.g, color.b); }
  }
}
interface Hole { a: number; b: number; lo: number; hi: number }

/** Rozměry a polohy tabulí „Východ“ na severní stěně horní stanice (nad schody z obou nástupišť, mimo profil vozu). */
export const FUNICULAR_EXIT_SIGN = { width: 1.7, height: 0.425, u: 2.15, belowRoof: 1.75, wallGap: 0.05 } as const;

/** Nakreslí text a šipku doleva na plátno ve stejném stylu jako výstupní cedule ve stanicích metra. */
function drawExitSign(canvas: HTMLCanvasElement, label: string): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const w = canvas.width, h = canvas.height;
  g.fillStyle = '#17191b';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#2d3236';
  g.lineWidth = 8;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.strokeStyle = '#f4f1ea';
  g.lineWidth = 18;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(190, h / 2); g.lineTo(74, h / 2);
  g.moveTo(126, h / 2 - 54); g.lineTo(70, h / 2); g.lineTo(126, h / 2 + 54);
  g.stroke();
  g.fillStyle = '#f4f1ea';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  let px = 120;
  g.font = `600 ${px}px system-ui, sans-serif`;
  const maxW = w - 280;
  const measured = g.measureText(label).width;
  if (measured > maxW) g.font = `600 ${Math.floor(px * maxW / measured)}px system-ui, sans-serif`;
  g.fillText(label, 240, h / 2 + 4);
}

/**
 * Cedule „Východ“ se šipkou nad oběma schodišti horní stanice lanovky.
 * Přidávají se zvlášť mimo geometrii haly, aby se nezměnila hala, trať ani kolize.
 */
export function createFunicularExitSigns(pose: FunicularPose, spec: HallSpec, label: string): { group: THREE.Group; updateLabel: (text: string) => void } | null {
  const door = spec.doors[0];
  if (!door || (door.a + door.b) / 2 >= 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  drawExitSign(canvas, label);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const geometry = new THREE.PlaneGeometry(FUNICULAR_EXIT_SIGN.width, FUNICULAR_EXIT_SIGN.height);
  const group = new THREE.Group();
  group.name = 'funicular-exit-signs';
  const s = Math.sin(pose.heading), c = Math.cos(pose.heading);
  const d = spec.d[0] + FUNICULAR_EXIT_SIGN.wallGap;
  const y = pose.y + spec.roof[0].from - FUNICULAR_EXIT_SIGN.belowRoof;
  for (const side of [-1, 1] as const) {
    const u = side * FUNICULAR_EXIT_SIGN.u;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(pose.x + c * u + s * d, y, pose.z - s * u + c * d);
    mesh.rotation.y = pose.heading;
    group.add(mesh);
  }
  return {
    group,
    updateLabel(text: string) {
      drawExitSign(canvas, text);
      texture.needsUpdate = true;
    },
  };
}
