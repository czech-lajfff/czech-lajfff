// Vozy MHD v Ultra: podrobné články ve vlastní dávce (docs/ULTRA.md). Článkové vozy se lámou podle koleje, v zastávce
// otevírají dveře a v noci svítí. Jízdu, zastávky ani kolize to nemění, uzly vozů v Transit.ts zůstávají.
import * as THREE from 'three';
import type { Polyline } from '../core/util';
import { prepareFunicular, showFineFunicular } from './ultra/fineFunicular';
import { coachPlaces, gripTurned } from '../vehicles/ultra/coachGrip';
import { coachSeats, driverX, rearSignZ, SIGN_W, signZ } from '../vehicles/ultra/coach';
import { LEVER } from '../vehicles/ultra/tramDesk';
import { dryBox, type DryRoom } from '../city/dryRoom';
import { COACHES, COACH_PARTS, coachPaint, type CoachKind } from '../vehicles/ultra/coachTypes';
import { buildShells, NEAR_CARS, UltraCars, type CarLamps, type UltraCarSource } from '../vehicles/ultra/UltraCars';
import { NearCoaches } from './nearCoaches';
import type { Car } from './Transit';
import { partOf } from '../vehicles/ultra/shellPack';
import { coachLamps, type LampSpot } from './transitLamps';
import { RIDER_EYE, RIDER_LEAN } from './rideCabin';
import type { UltraCabin } from './CabinPeople';
import { seatOf } from './tramSections';
import { besidePassenger } from './inspectorLogic';

/** dál od kamery (m) kreslí vozy běžná dávka */
export const COACH_REACH = 260;

export interface TransitHost {
  /** `under`: tramvaj na trati v `s` podjíždí nízkou desku silnice, na ni nepatří */
  height(x: number, z: number, near: number, tram: boolean, under: boolean): number;
  under(track: Polyline, s: number): boolean;
  /** nahraje dávku na kartu a přeloží shadery; false = Ultra se mezitím vypnula */
  show(cars: UltraCars): Promise<boolean>;
  /** `short` = jen číslo linky bez cíle */ sign(car: Car, w: number, h: number, short?: boolean): THREE.Mesh;
  bus(short: string): 'bus' | 'busPid' | 'busLong';
  train(short: string): 'train' | 'twin' | 'single';
}

export async function loadUltraTransit(): Promise<UltraCars> {
  const fleet = await buildShells(Object.keys(COACHES), ['far', 'mid', ['near', 'glass']]), cars = await UltraCars.build(fleet, 'ultra-mhd');
  fleet.models.forEach(({ body, level }, i) => { if (level === 'mid') cars.lampSpots.set(body, coachLamps(partOf(fleet.solid, i))); });
  return cars;
}

interface Section {
  /** střed článku od středu vozu (m, dopředu kladně) */
  centre?: number;
  key: string; spec: (typeof COACHES)[string]; matrix: THREE.Matrix4;
}
interface Drawn { sections: Section[]; signs: THREE.Mesh[]; plate: number; frame: number; cabin: UltraCabin }

/** osvětlení vnitřku vozu; článek, ze kterého hráč řídí, má v noci jen přisvícenou kabinu */
export const coachLight = (dark: number, driven: boolean): number => 0.22 + (driven ? -0.1 : 0.42) * dark;

/** světla `k`-tého vozu soupravy o `n` vozech: vpředu svítí jen první, koncová a brzdová světla má jen poslední */
export function trainLamps(l: CarLamps, k: number, n: number, dark: number, braking: boolean): void {
  const night = dark > 0.05 ? 1 : 0, first = k === 0 ? 1 : 0, last = k === n - 1 ? 1 : 0;
  l.head = night * first; l.day = (1 - night) * first; l.tail = night * last; l.brake = braking ? last : 0;
}

export class UltraTransit {
  private readonly source: UltraCarSource;
  private readonly drawn = new Map<THREE.Object3D, Drawn>();
  private readonly doors = new WeakMap<Car, number>();
  private readonly lamps: CarLamps = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 1, power: 1 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private frame = 0;
  private readonly shift = new THREE.Matrix4();
  private last = performance.now();
  readonly signs = new THREE.Group();

  readonly near: NearCoaches;

  constructor(readonly cars: UltraCars, private host: TransitHost) {
    this.source = cars.source(); cars.group.add(this.signs); prepareFunicular();
    this.near = new NearCoaches(Object.keys(COACHES), async (group, keys) => {
      // najednou jich blízko kamery je jen NEAR_CARS
      const fine = await UltraCars.build(await buildShells(keys, [['near', 'solid']]), `ultra-mhd-blizko:${group}`, undefined, NEAR_CARS);
      if (await host.show(fine)) cars.group.add(fine.group);
      else { fine.dispose(); throw new Error('Ultra se vypnula'); }
      return fine;
    });
  }

  private kinds(car: Car): CoachKind[] | null {
    if (car.historic) return ['historicMotor', 'historicTrailer'];
    if (car.kind === 'tram') return Array<CoachKind>(1 + (car.extra?.length ?? 0)).fill(car.tram ?? 'modern');
    if (car.kind === 'trolleybus') return ['trolley'];
    if (car.kind === 'bus') return [this.host.bus(car.line.route.short)];
    if (car.kind !== 'train') return null;
    const f = this.host.train(car.line.route.short);
    return [`${f}-head`, `${f}-mid`, `${f}-tail`];
  }

  /** nakreslí vozy v dosahu; `true` pro uzel, který už běžná dávka kreslit nemá */
  update(cars: readonly Car[], camera: THREE.Vector3, visible: boolean, dark: number, own: Car | null = null): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now; this.frame++;
    this.cars.frame(); this.source.begin(); this.near.begin(now);
    if (visible) for (const car of cars) this.draw(car, camera, dark, dt);
    if (visible && own) this.draw(own, camera, dark, dt);
    this.source.end(); this.near.end();
    for (const [node, d] of this.drawn) if (d.frame !== this.frame) {
      for (const s of d.signs) { this.signs.remove(s); s.geometry.dispose(); }
      node.userData.ultraCabin = undefined;
      this.drawn.delete(node);
    }
  }

  /** oči cestujícího na sedadle u pravého okna; heading je směr článku, ve kterém sedí */
  seat(node: THREE.Object3D, out: { pos: THREE.Vector3; heading: number }): boolean {
    const d = this.drawn.get(node);
    if (!d) return false;
    const { spec: c, matrix } = d.sections[0], aim = -c.half * 0.4;
    const places = coachSeats(c).filter((p) => p.x < 0 && (!c.deck || Math.abs(p.z) < c.half - 3.4));
    if (!places.length) return false;
    const { x, z } = places.reduce((a, b) => (Math.abs(b.z - aim) < Math.abs(a.z - aim) ? b : a));
    out.pos.set(x, (c.deck?.[0] ?? c.floor) + RIDER_EYE, z + RIDER_LEAN).applyMatrix4(matrix);
    out.heading = Math.atan2(matrix.elements[8], matrix.elements[10]);
    return true;
  }

  /** poloha zadního článku nakresleného vozu, posunutá do souřadnic celého vozu (pro sběrače trolejbusu) */
  rearBody(node: THREE.Object3D, out: THREE.Matrix4): boolean {
    const d = this.drawn.get(node);
    if (!d || d.frame !== this.frame) return false;
    const s = d.sections[d.sections.length - 1];
    out.copy(s.matrix).multiply(this.shift.makeTranslation(0, 0, -(s.centre ?? 0)));
    return true;
  }

  /** podrobný vůz lanovky místo běžného; vrací, jestli se kreslí */
  funicular(node: THREE.Object3D, on: boolean): boolean { return showFineFunicular(node, on); }

  /** svítilny a poloha krajního článku; null, když vůz kreslí běžná dávka */
  lampSpot(node: THREE.Object3D, end: 'head' | 'tail'): { spot: LampSpot; matrix: THREE.Matrix4 } | null {
    const d = this.drawn.get(node);
    if (!d || d.frame !== this.frame) return null;
    const s = d.sections[end === 'head' ? 0 : d.sections.length - 1], key = s.key, spot = this.cars.lampSpots.get(key)?.[end];
    return spot ? { spot, matrix: s.matrix } : null;
  }

  /** uzavřené články vozu, ve kterém je kamera (cestující, revizor i řidič) */
  dryRoom(room: DryRoom): void {
    for (const d of this.drawn.values()) if (d.frame === this.frame) {
      room.begin();
      for (const s of d.sections) room.add(s.matrix, dryCoach(s.spec));
      if (room.end()) return;
    }
  }

  draws(node: THREE.Object3D): boolean { return this.drawn.get(node)?.frame === this.frame; }

  private draw(car: Car, camera: THREE.Vector3, dark: number, dt: number): void {
    const kinds = this.kinds(car);
    if (!kinds || !kinds.every((k) => COACH_PARTS[k])) return;
    const stopped = car.dwell > 1.5 && car.speed < 0.05 && car.stoppedAt >= 0, was = this.doors.get(car) ?? 0;
    const open = THREE.MathUtils.clamp(was + (stopped ? dt : -dt) / 1.4, 0, 1);
    this.doors.set(car, open);
    const l = this.lamps, track = car.line.track;
    l.doors = open; l.speed = car.speed * 3.6;
    const nodes = car.extra ? [car.mesh, ...car.extra] : [car.mesh], tram = car.kind === 'tram';
    // tramvaje nemají zadní kola na nápravách: jejich otočením se naklání jízdní páka na pultu
    const roll = (car.s / 0.48) % (Math.PI * 2), lever = (car.lever ?? 0) * LEVER.swing;
    let offset = 0;
    for (const [k, node] of nodes.entries()) {
      const len = car.partLengths?.[k] ?? car.partLen, front = car.s - offset;
      offset += len + car.gap;
      if (!node.visible || node.position.distanceToSquared(camera) > (COACH_REACH + len / 2) ** 2) continue;
      const parts = COACH_PARTS[kinds[k]], seat = tram ? seatOf(node) : undefined;
      trainLamps(l, k, nodes.length, dark, car.dwell > 0 || car.speed < 0.05);
      // boční a výškové vyrovnání uzlu (trolej, vedení vozu hráčem) platí i pro články
      const [mx, mz] = track.sample(THREE.MathUtils.clamp(front - len / 2, 0, track.length));
      const under = tram && this.host.under(track, front - len / 2);
      const ox = node.position.x - mx, oz = node.position.z - mz, oy = node.position.y - this.host.height(seat ? node.position.x : mx, seat ? node.position.z : mz, node.position.y + 3, tram, under);
      let d = this.drawn.get(node);
      if (!d) {
        const sections = parts.map((p): Section => ({ key: p.key, spec: COACHES[p.key], matrix: new THREE.Matrix4() }));
        this.drawn.set(node, d = { sections, signs: k === 0 ? this.makeSigns(car, sections) : [], plate: 1 + (car.mesh.id * 7919) % 989, frame: 0, cabin: cabinOf(sections) });
        node.userData.ultraCabin = d.cabin;
      }
      d.cabin.light = coachLight(dark, false);
      let ok = true;
      for (const [i, part] of parts.entries()) {
        d.sections[i].centre = len / 2 - (part.from + part.to) / 2;
        const a = THREE.MathUtils.clamp(front - part.from, 0, track.length), b = THREE.MathUtils.clamp(front - part.to, 0, track.length), size = part.to - part.from;
        let [ax, az, ah] = track.sample(a), [bx, bz] = track.sample(b);
        if (seat) {
          // tramvaj stojí na podvozcích: článek má střed i směr z usazení, konce se dopočítají
          const p = seat.poses[i], c = seat.plan.sections[i], m = len / 2 - (part.from + part.to) / 2 - (c.z0 + c.z1) / 2, sin = Math.sin(p.h), cos = Math.cos(p.h);
          ah = p.h;
          ax = p.x - ox + sin * (m + size / 2); az = p.z - oz + cos * (m + size / 2);
          bx = p.x - ox + sin * (m - size / 2); bz = p.z - oz + cos * (m - size / 2);
        }
        const run = Math.hypot(ax - bx, az - bz);
        const yaw = run > size * 0.5 ? Math.atan2(ax - bx, az - bz) : ah;
        // konce dílu mohou být na opačných stranách hrany podjezdu: rozhoduje se pro každý vzorek zvlášť
        const ya = this.host.height(ax + ox, az + oz, node.position.y + 3, tram, tram && this.host.under(track, a)), yb = this.host.height(bx + ox, bz + oz, node.position.y + 3, tram, tram && this.host.under(track, b));
        // u konce trati stojí vůz celý na poslední souřadnici
        const cx = run > size * 0.5 ? (ax + bx) / 2 : node.position.x - ox, cz = run > size * 0.5 ? (az + bz) / 2 : node.position.z - oz;
        const pitch = THREE.MathUtils.clamp(Math.atan2(ya - yb, size), -0.14, 0.14);
        const s = d.sections[i].matrix.compose(this.p.set(cx + ox, (ya + yb) / 2 + oy, cz + oz), this.q.setFromEuler(this.e.set(-pitch, yaw, 0, 'YXZ')), this.one);
        const dx = camera.x - cx - ox, dz = camera.z - cz - oz, along = Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)), off = Math.max(0, along - size / 2);
        const d2 = off * off + (dx * Math.cos(yaw) - dz * Math.sin(yaw)) ** 2 + (camera.y - node.position.y - 1.5) ** 2;
        l.snow = 0; l.cabin = coachLight(dark, !!car.cabView && k + i === 0);
        ok = this.source.add(part.key, s, coachPaint(kinds[k]), d2, d.plate, roll, 0, undefined, l, true, tram ? lever : roll, this.near.source(part.key, d2, performance.now())) && ok;
      }
      if (!ok) continue;
      d.frame = this.frame;
      for (const s of d.signs) { s.matrix.multiplyMatrices(d.sections[s.userData.section as number].matrix, s.userData.at as THREE.Matrix4); s.matrixWorldNeedsUpdate = true; }
    }
  }

  private makeSigns(car: Car, sections: readonly Section[]): THREE.Mesh[] {
    const c = sections[0].spec, last = sections.length - 1, rear = sections[last].spec;
    const front = this.host.sign(car, c.front?.signW ?? SIGN_W, 0.29), out = [front];
    front.userData.at = new THREE.Matrix4().makeTranslation(0, c.front?.sign ?? c.roof - 0.4, signZ(c));
    if (!car.historic && car.kind !== 'train') {
      const side = this.host.sign(car, 1.3, 0.2), t = ((c.top + 0.14 - c.belt) / (c.roof - c.belt)) ** 1.6;
      side.userData.at = new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-(c.w / 2 - c.tumble * t + 0.012), c.top + 0.17, c.half - 4.2);
      out.push(side);
    }
    for (const s of out) s.userData.section = 0;
    if (rear.rear?.sign) {
      const number = this.host.sign(car, rear.rear.signW ?? 0.56, 0.29, true);
      number.userData.at = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, rear.rear.sign, -rearSignZ(rear));
      number.userData.section = last; out.push(number);
    }
    for (const s of out) { s.matrixAutoUpdate = false; this.signs.add(s); }
    return out;
  }
}

const dry = new Map<Section['spec'], THREE.Matrix4>();
function dryCoach(c: Section['spec']): THREE.Matrix4 {
  let box = dry.get(c);
  if (!box) dry.set(c, box = dryBox(c.w / 2 - 0.02, c.sill, c.roof, -c.half - (c.joint?.[1] ?? 0), c.half + (c.joint?.[0] ?? 0)));
  return box;
}

/** místa k sezení i stání ve všech článcích vozu a místo řidiče */
export function cabinOf(sections: readonly Section[]): UltraCabin {
  const v = new THREE.Vector3(), first = sections[0].spec;
  const seats = sections.flatMap((s) => coachSeats(s.spec, true).map((p) => ({ ...p, turn: 0, s })));
  // nejdřív místa u dveří ve všech článcích, pak ulička
  const stands = sections.flatMap((s) => coachPlaces(s.spec).map((p) => ({ ...p, y: s.spec.floor, s }))).sort((a, b) => a.order - b.order);
  const heading = (s: Section) => Math.atan2(s.matrix.elements[8], s.matrix.elements[10]);
  return {
    seats: seats.length, stands: stands.length, light: 0,
    front: { matrix: sections[0].matrix, floor: first.floor, half: first.half },
    seatPitch: (slot) => -Math.asin(seats[slot].s.matrix.elements[9]),
    place(slot, standing, out, lift = 0) {
      const { x, y, z, turn, s } = (standing ? stands : seats)[slot];
      out.copy(v.set(x, y + lift, z).applyMatrix4(s.matrix));
      return heading(s) + turn;
    },
    grip: (slot, by, moving) => (by ? gripTurned(stands[slot].s.spec, stands[slot], by, moving) : stands[slot].grip),
    beside(slot, standing, taken, out) {
      const at = (standing ? stands : seats)[slot], { x, z, turn, s } = at;
      const spot = besidePassenger(x, z, turn, s.spec.half, standing, taken.map((i) => stands[i]).filter((o) => o !== at && o.s === s));
      out.copy(v.set(spot.x, s.spec.floor, spot.z).applyMatrix4(s.matrix));
      return heading(s) + spot.turn;
    },
    driver(out) {
      if (!first.front?.sign && !first.deck && first.w < 2.7) return false;
      out.copy(v.set(driverX(first), first.floor, first.half - 1.15).applyMatrix4(sections[0].matrix));
      return heading(sections[0]);
    },
  };
}
