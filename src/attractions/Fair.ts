// Matějská pouť na Výstavišti (sezónně podle calendar.ts): ruské kolo, kolotoč s koníky, řetízkový kolotoč,
// stánky a dav. Jízdy za peníze jsou krátké scény s kamerou na atrakci. Ceny jízd jsou herní odhad.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, part, mergeParts, vcMaterial, makeCrowd, type Crowd } from './common';
import { matejskaRange, matejskaHours, inRange, isOpenAt, hhmm } from './calendar';
import { formatKc, mulberry32 } from '../core/util';
import { Synth, KALAMAJKA } from './music';
import { t } from '../i18n';
import { Carousel } from './Carousel';
import { CAROUSEL, CHARIOT_SEAT, horseRider } from './carouselModel';
import { FerrisWheel } from './FerrisWheel';
import { GONDOLA, WHEEL } from './wheelModel';
import { SwingRide } from './SwingRide';
import { SWING } from './swingModel';
import { FairStalls } from './FairStalls';
import { FairRiders, type RiderSeat } from './FairRiders';
import type { BodyKind } from '../people/archetypes';
import { ultraMode } from '../render/ultraMode';
import type { Seg } from '../world/Collision';
import { fairPerson } from './fairPerson';
import { coasterPose, FAIR_CAROUSEL_RIDE_SECONDS, FAIR_SWING_RIDE_SECONDS, FAIR_WHEEL_RIDE_SECONDS, FAIR_CENTER, FAIR_COASTER_CENTER, FAIR_RIDES, fairStalls, FAIR_COASTER_PRICE, FAIR_COASTER_RADIUS_X, FAIR_COASTER_RADIUS_Z, FAIR_COASTER_RIDE_SECONDS } from './fairLogic';

const C = FAIR_CENTER;

/** název atrakce v jazyce rozhraní */
const rideName = (r: { id: 'wheel' | 'carousel' | 'swing' | 'coaster' }): string => t(`fair.${r.id}`);

interface Ride { id: 'wheel' | 'carousel' | 'swing' | 'coaster'; price: number; x: number; z: number; obj?: THREE.Object3D }

/** Generic compact family-coaster loop on a separate clearing southwest of the main fair area. */
const COASTER_CENTER = FAIR_COASTER_CENTER;

const CAROUSEL_KEY = 'fair-carousel', WHEEL_KEY = 'fair-wheel', SWING_KEY = 'fair-swing', STALL_KEY = 'fair-stalls';

/** obvod natočeného obdélníku jako zábrana pro chodce; `u` napříč, `v` dopředu */
function boxSegs(x: number, z: number, heading: number, u: [number, number], v: [number, number], base: number, top: number): Seg[] {
  const c = Math.cos(heading), s = Math.sin(heading);
  const p = [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
  return p.map(([ax, az], i) => { const [bx, bz] = p[(i + 1) % 4]; return { ax, az, bx, bz, base, top, id: -1, temporary: true }; });
}

/** kolotoče dobrzdí před koncem jízdy (s) */
const brakeSeconds = (r: Ride): number => (r.id === 'swing' ? 8 : 5);

export class Fair {
  private site: LazySite;
  readonly rides: Ride[] = [
    { id: 'wheel', price: 150, ...FAIR_RIDES.wheel },
    { id: 'carousel', price: 80, ...FAIR_RIDES.carousel },
    { id: 'swing', price: 100, ...FAIR_RIDES.swing },
    { id: 'coaster', price: FAIR_COASTER_PRICE, x: COASTER_CENTER.x, z: COASTER_CENTER.z - FAIR_COASTER_RADIUS_Z },
  ];
  private wheel: FerrisWheel | null = null;
  private stalls: FairStalls | null = null;
  private riders: FairRiders | null = null;
  private carousel: Carousel | null = null;
  /** světla atrakcí a stánků pro mapu osvětlení, null = zhasnuto */
  onLights: ((lamps: { x: number; y: number; z: number; head: number; power: number; halo?: number }[] | null) => void) | null = null;
  private lit = false;
  private swing: SwingRide | null = null;
  private coasterTrain: THREE.InstancedMesh | null = null;
  private coasterGroundY = 0;
  private coasterProgress = 0;
  private readonly coasterMatrix = new THREE.Matrix4();
  private readonly coasterPosition = new THREE.Vector3();
  private readonly coasterScale = new THREE.Vector3(1, 1, 1);
  private readonly coasterEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly coasterRotation = new THREE.Quaternion();
  private fare = 0;
  private riding: { ride: Ride; t: number; len: number; previousYaw: number; previousPitch: number; horse: number; gondola: number; ending?: boolean } | null = null;
  private synth: Synth | null = null;
  private announced = '';
  private crowd: Crowd | null = null;

  constructor(private a: Attractions) {
    this.site = new LazySite(C.x, C.z, a.ctx.scene, () => this.build(), 800, 1000, () => {
      this.wheel = this.carousel = this.swing = this.stalls = null;
      this.riders?.clear();
      this.riders = null;
      this.coasterTrain = null;
      this.crowd = null;
      for (const key of [CAROUSEL_KEY, WHEEL_KEY, SWING_KEY, STALL_KEY]) a.ctx.collision.removeTile(key);
      this.light(false);
    });
  }

  /** pouť v kalendáři (atrakce stojí celé období) */
  get season(): boolean { const r = matejskaRange(this.a.day.y); return inRange(this.a.day, r.from, r.to); }
  /** atrakce jezdí (otevírací doba) */
  get open(): boolean { return isOpenAt(matejskaHours(this.a.day), this.a.hour); }
  get built(): boolean { return !!this.site.obj; }
  get rideActive(): boolean { return !!this.riding; }

  private build(): THREE.Object3D {
    const gy = (x: number, z: number) => this.a.ctx.collision.groundAt(x, z).y;
    const root = new THREE.Group();
    root.name = 'matejska';
    const rnd = mulberry32(224);
    // ruské kolo
    const w = this.rides[0], wy = gy(w.x, w.z);
    const wheel = new FerrisWheel(w.x, wy, w.z);
    root.add(wheel.object);
    this.wheel = wheel;
    w.obj = wheel.object;
    const { collision } = this.a.ctx;
    // nástupiště se schody, patky nohou a budka obsluhy
    collision.addSegs(WHEEL_KEY, [
      ...boxSegs(w.x, w.z, 0, [-6.4, 6.4], [-WHEEL.deckZ, WHEEL.deckZ], wy - 0.6, wy + WHEEL.deckY + 1),
      ...[-1, 1].flatMap((i) => [-1, 1].flatMap((j) => boxSegs(w.x + i * 7.4, w.z + j * 3.1, 0, [-0.65, 0.65], [-0.5, 0.5], wy - 0.6, wy + 3))),
      ...boxSegs(w.x + 8.9, w.z, 0, [-0.92, 0.92], [-0.92, 0.92], wy - 0.6, wy + 2.7),
    ]);
    // kolotoč s koníky
    const c = this.rides[1], cy = gy(c.x, c.z);
    const car = new Carousel(c.x, cy, c.z);
    root.add(car.object);
    this.carousel = car;
    c.obj = car.object;
    // na podlahu se vstupuje jen při jízdě: obvod schodu zastaví chodce, kameře nebrání
    const edge: Seg[] = [], corner = (i: number) => { const e = (i / 24) * Math.PI * 2; return [c.x + Math.cos(e) * CAROUSEL.stepR, c.z + Math.sin(e) * CAROUSEL.stepR]; };
    for (let i = 0; i < 24; i++) {
      const [ax, az] = corner(i), [bx, bz] = corner(i + 1);
      edge.push({ ax, az, bx, bz, base: cy - 0.6, top: cy + CAROUSEL.floorY, id: -1, temporary: true });
    }
    this.a.ctx.collision.addSegs(CAROUSEL_KEY, edge);
    // řetízkový kolotoč
    const s = this.rides[2], sy = gy(s.x, s.z);
    // vchod v ohradě míří do středu pouti
    const gateAt = Math.atan2(-(C.z - s.z), C.x - s.x), sw = new SwingRide(s.x, sy, s.z, gateAt);
    root.add(sw.object);
    this.swing = sw;
    s.obj = sw.object;
    const rail = (i: number) => { const e = gateAt + SWING.gate + (i / 30) * (Math.PI * 2 - 2 * SWING.gate); return [s.x + Math.cos(e) * SWING.fenceR, s.z - Math.sin(e) * SWING.fenceR]; };
    // vchod zavírá obsluha, dovnitř se jde jen na jízdu
    collision.addSegs(SWING_KEY, Array.from({ length: 31 }, (_, i): Seg => { const [ax, az] = rail(i), [bx, bz] = rail((i + 1) % 31); return { ax, az, bx, bz, base: sy - 0.6, top: sy + 1.1, id: -1, temporary: true }; }));
    this.buildCoaster(root, gy);
    // stánky a dav
    const crowd: number[][] = [], places = fairStalls().map((p) => ({ ...p, y: gy(p.x, p.z) }));
    const stalls = new FairStalls(places);
    root.add(stalls.object);
    this.stalls = stalls;
    collision.addSegs(STALL_KEY, places.flatMap((p) => boxSegs(p.x, p.z, p.heading, [-1.62, 1.62], [-1.12, 1.4], p.y - 0.6, p.y + 2.4)));
    // prodavač stojí na podlaze stánku za pultem
    for (const [i, p] of places.entries()) {
      const u = i % 2 ? 0.45 : -0.45, v = 0.1, c = Math.cos(p.heading), s = Math.sin(p.heading);
      crowd.push([p.x + u * c + v * s, p.y + 0.12, p.z - u * s + v * c, p.heading]);
    }
    const taken = (x: number, z: number) => (Math.abs(x - w.x) < 10.5 && Math.abs(z - w.z) < 4.2)
      || places.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6);
    for (let i = 0; i < 140; i++) {
      const ang = rnd() * Math.PI * 2, r = 8 + rnd() * 34;
      const x = C.x + Math.cos(ang) * r, z = C.z + Math.sin(ang) * r * 0.75;
      if (this.rides.some((rd) => Math.hypot(rd.x - x, rd.z - z) < (rd.id === 'wheel' ? 0 : rd.id === 'swing' ? SWING.fenceR + 0.6 : 8)) || taken(x, z)) continue;
      crowd.push([x, gy(x, z), z, rnd() * 6.28]);
    }
    this.crowd = makeCrowd(crowd, rnd, this.a.crowdOpts({ clap: 0.04, person: fairPerson }));
    root.add(this.crowd);
    const { people } = this.a.deps;
    if (people) this.riders = new FairRiders(people, this.riderSeats(wheel, car, sw));
    return root;
  }

  /** kdo se veze: gondoly s jedním až třemi lidmi, některé prázdné, v každém kočárku dva, většina sedaček */
  private riderSeats(wheel: FerrisWheel, carousel: Carousel, swing: SwingRide): RiderSeat[] {
    const seats: RiderSeat[] = [], rnd = mulberry32(1123), kids: BodyKind = 'child';
    for (let i = 0; i < WHEEL.gondolas; i++) {
      const n = Math.floor(rnd() * 4);
      for (let k = 0; k < n; k++) {
        const a = [Math.PI / 2, Math.PI * 1.5, Math.PI][k];
        seats.push({ at: (out) => wheel.seat(i, a, out), seed: 5200 + i * 31 + k * 7, kind: k === 2 ? kids : undefined, drop: GONDOLA.seat - GONDOLA.floor - 0.025, gondola: i });
      }
    }
    for (let i = 0; i < 2; i++) for (const side of [-1, 1]) seats.push({ at: (out) => carousel.bench(i, side, out), seed: 5900 + i * 13 + side, kind: side > 0 ? kids : 'adult', drop: CHARIOT_SEAT - 0.15 });
    // na koních hlavně děti; hráč nastupuje na volného
    carousel.mounts.forEach((_, i) => { const kind = horseRider(i); if (kind) seats.push({ at: (out) => carousel.saddle(i, out), horse: i, seed: 7300 + i * 19, kind, drop: 0 }); });
    // na řetízcích se vozí skoro všechna místa
    for (let i = 0; i < SWING.seats; i++) if (i % 5 !== 3) seats.push({ at: (out) => swing.seat(i, out), lean: () => swing.lean(i), swing: i, seed: 6100 + i * 17, kind: i % 4 === 1 ? kids : undefined, drop: 0.45 });
    return seats;
  }

  /** Build one unbranded coaster, merging its supports and crossbars into a single mesh. */
  private buildCoaster(root: THREE.Group, groundAt: (x: number, z: number) => number): void {
    const center = COASTER_CENTER;
    this.coasterGroundY = groundAt(center.x, center.z);
    this.coasterProgress = 0;
    const segments = 144;
    const leftRail: THREE.Vector3[] = [], rightRail: THREE.Vector3[] = [];
    const structure: THREE.BufferGeometry[] = [];
    const ties: THREE.BufferGeometry[] = [];

    for (let i = 0; i < segments; i++) {
      const progress = i / segments;
      const pose = coasterPose(progress, center.x, center.z, this.coasterGroundY);
      const sideX = Math.cos(pose.yaw) * 0.62, sideZ = -Math.sin(pose.yaw) * 0.62;
      leftRail.push(new THREE.Vector3(pose.x + sideX, pose.y, pose.z + sideZ));
      rightRail.push(new THREE.Vector3(pose.x - sideX, pose.y, pose.z - sideZ));

      if (i % 3 === 0) {
        ties.push(part(new THREE.BoxGeometry(1.7, 0.16, 0.28), {
          color: i % 6 === 0 ? '#3d4d59' : '#596874',
          pos: [pose.x, pose.y - 0.12, pose.z],
          rot: [-pose.pitch, pose.yaw, pose.bank],
        }));
      }
      if (i % 8 === 0) {
        const top = pose.y - 0.34;
        const width = 2.8;
        const px = Math.cos(pose.yaw), pz = -Math.sin(pose.yaw);
        for (const side of [-1, 1]) {
          const x = pose.x + px * side * 1.08, z = pose.z + pz * side * 1.08;
          const bottom = groundAt(x, z);
          const height = Math.max(0.5, top - bottom);
          structure.push(part(new THREE.BoxGeometry(0.22, height, 0.22), {
            color: '#52626d', pos: [x, bottom + height / 2, z],
          }));
        }
        structure.push(part(new THREE.BoxGeometry(width, 0.22, 0.28), {
          color: '#465762', pos: [pose.x, top - 0.12, pose.z], rot: [0, pose.yaw, 0],
        }));
      }
    }

    const curve = (points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, true, 'centripetal');
    const rails = mergeParts([
      part(new THREE.TubeGeometry(curve(leftRail), segments, 0.14, 6, true), { color: '#263b49' }),
      part(new THREE.TubeGeometry(curve(rightRail), segments, 0.14, 6, true), { color: '#344c5b' }),
    ]);
    const railMesh = new THREE.Mesh(rails, vcMaterial(0.48, { metalness: 0.35 }));
    railMesh.name = 'coaster-rails';
    railMesh.castShadow = true;
    root.add(railMesh);

    // Platform, access steps and side guardrails at the low station.
    const station = coasterPose(0, center.x, center.z, this.coasterGroundY);
    const base = this.coasterGroundY;
    structure.push(part(new THREE.BoxGeometry(5.2, 0.42, 4.6), {
      color: '#343c43', pos: [station.x, base + 1.72, station.z],
    }));
    structure.push(part(new THREE.BoxGeometry(0.14, 0.85, 4.4), {
      color: '#e5c15b', pos: [station.x - 2.45, base + 2.32, station.z],
    }));
    structure.push(part(new THREE.BoxGeometry(0.14, 0.85, 4.4), {
      color: '#e5c15b', pos: [station.x + 2.45, base + 2.32, station.z],
    }));
    for (let i = 0; i < 5; i++) {
      const height = 0.34 + i * 0.28;
      structure.push(part(new THREE.BoxGeometry(1.6, height, 0.56), {
        color: i % 2 ? '#68747b' : '#858b8e',
        pos: [station.x, base + height / 2, station.z + 2.45 + i * 0.52],
      }));
    }

    const structureMesh = new THREE.Mesh(mergeParts(structure), vcMaterial(0.72));
    structureMesh.name = 'coaster-supports';
    structureMesh.castShadow = true;
    root.add(structureMesh);
    const tiesMesh = new THREE.Mesh(mergeParts(ties), vcMaterial(0.78));
    tiesMesh.name = 'coaster-ties';
    tiesMesh.castShadow = true;
    root.add(tiesMesh);

    const carParts: THREE.BufferGeometry[] = [];
    carParts.push(part(new THREE.BoxGeometry(1.55, 0.36, 2.0), { color: '#28343b', pos: [0, -0.5, 0] }));
    carParts.push(part(new THREE.BoxGeometry(1.62, 0.62, 1.52), { color: '#c6443d', pos: [0, -0.18, 0] }));
    carParts.push(part(new THREE.BoxGeometry(1.3, 0.12, 0.8), { color: '#343c43', pos: [0, 0.19, 0] }));
    for (const x of [-0.39, 0.39]) {
      carParts.push(part(new THREE.BoxGeometry(0.09, 0.55, 0.12), { color: '#e3b749', pos: [x, 0.37, -0.1] }));
      carParts.push(part(new THREE.SphereGeometry(0.2, 7, 5), { color: '#c99e78', pos: [x, 0.83, -0.1] }));
      carParts.push(part(new THREE.SphereGeometry(0.23, 7, 5), { color: '#477b83', pos: [x, 0.39, -0.12], scale: [0.85, 1.2, 0.85] }));
    }
    carParts.push(part(new THREE.BoxGeometry(1.32, 0.1, 0.12), { color: '#d8dfe0', pos: [0, 0.24, 0.34] }));
    const trainGeo = mergeParts(carParts);
    const train = new THREE.InstancedMesh(trainGeo, vcMaterial(0.62), 4);
    train.name = 'coaster-train';
    train.count = 4;
    train.frustumCulled = true;
    train.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(center.x, this.coasterGroundY + 5.2, center.z),
      Math.hypot(FAIR_COASTER_RADIUS_X + 4, FAIR_COASTER_RADIUS_Z + 4, 9),
    );
    train.castShadow = true;
    train.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(train);
    this.coasterTrain = train;
    this.positionCoasterTrain(0);
  }

  /** Place the four small cars separately so the train follows the curve instead of bending as one rigid block. */
  private positionCoasterTrain(progress: number): void {
    const train = this.coasterTrain;
    if (!train) return;
    for (let i = 0; i < train.count; i++) {
      const pose = coasterPose(progress - i * 0.018, COASTER_CENTER.x, COASTER_CENTER.z, this.coasterGroundY);
      this.coasterPosition.set(pose.x, pose.y, pose.z);
      this.coasterEuler.set(-pose.pitch, pose.yaw, pose.bank, 'YXZ');
      this.coasterRotation.setFromEuler(this.coasterEuler);
      this.coasterMatrix.compose(this.coasterPosition, this.coasterRotation, this.coasterScale);
      train.setMatrixAt(i, this.coasterMatrix);
    }
    train.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    const a = this.a, p = a.ctx.player.pos;
    const season = this.season;
    // po skoku hodin pouť skončí, až hráč dojede: bez atrakce by zůstal viset ve scéně jízdy
    this.site.update(p.x, p.z, a.ready, season || !!this.riding);
    if (!this.built) return;
    a.tickCrowd(this.crowd, dt);
    const open = this.open;
    if (open || this.riding) {
      if (this.coasterTrain && !this.riding) {
        this.coasterProgress = (this.coasterProgress + dt / FAIR_COASTER_RIDE_SECONDS) % 1;
        this.positionCoasterTrain(this.coasterProgress);
      }
    }
    const view = { camera: a.ctx.camera.position, open, night: a.night, ultra: ultraMode.active };
    this.carousel?.update(dt, view);
    this.wheel?.update(dt, view);
    this.swing?.update(dt, view);
    this.stalls?.update(dt, view);
    const mine = this.riding?.ride.id;
    this.riders?.update(open || !!this.riding, Math.hypot(view.camera.x - C.x, view.camera.z - C.z), a.deps.dress?.() ?? { temp: 8, month: a.day.m }, (s) => (mine === 'wheel' && s.gondola === this.riding!.gondola) || (mine === 'carousel' && s.horse === this.riding!.horse) || (mine === 'swing' && s.swing === this.riding!.horse));
    this.light(open && a.night > 0.05);
    if (this.riding) return this.updateRide(dt);
    if (a.ctx.player.mode !== 'foot') return;
    const dc = Math.hypot(p.x - C.x, p.z - C.z);
    if (dc < 60 && this.announced !== `${a.today}`) {
      this.announced = `${a.today}`;
      const h = matejskaHours(a.day);
      a.ctx.hud.notify(h ? (h.entry > 0 ? t('fair.todayWeekend', { from: hhmm(h.open), to: hhmm(h.close), price: formatKc(h.entry) }) : t('fair.todayFree', { from: hhmm(h.open), to: hhmm(h.close) })) : t('fair.closedToday'), 'info', 6000);
    }
    for (const r of this.rides) {
      const d = Math.hypot(p.x - r.x, p.z - r.z) - (r.id === 'wheel' ? 5 : r.id === 'swing' ? SWING.fenceR : 7.5);
      if (d < 3) a.ctx.offerInteraction({ key: 'KeyE', label: t('fair.ride', { name: rideName(r), price: formatKc(r.price) }), dist: Math.max(0, d), action: () => this.startRide(r) });
    }
  }

  /** pád simulace během jízdy: peníze zpět (jen jednou) */
  refund(): void {
    if (!this.riding || !this.fare) return;
    this.a.ctx.economy.earn(this.fare, t('ui.crashRefund'));
    this.fare = 0;
  }

  startRide(r: Ride): void {
    const a = this.a;
    if (!a.ctx.canTravel || this.riding) return;
    if (!this.built || !this.open) { a.ctx.hud.notify(t('fair.notRunning'), 'bad'); return; }
    if (!a.ctx.economy.canSpend(r.price)) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
    void a.ctx.fade(() => {
      if (!a.ctx.outdoors || a.ctx.player.mode !== 'foot' || this.riding) return;
      if (!this.built || !this.open) { a.ctx.hud.notify(t('fair.notRunning'), 'bad'); return; }
      if (!a.ctx.economy.spend(r.price, t('fair.log', { name: rideName(r) }))) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
      this.riding = { ride: r, t: 0, len: r.id === 'wheel' ? FAIR_WHEEL_RIDE_SECONDS : r.id === 'coaster' ? FAIR_COASTER_RIDE_SECONDS : r.id === 'carousel' ? FAIR_CAROUSEL_RIDE_SECONDS : FAIR_SWING_RIDE_SECONDS, horse: 0, gondola: 0,
        previousYaw: a.ctx.rig.yaw, previousPitch: a.ctx.rig.pitch };
      this.fare = r.price;
      if (r.id === 'coaster') {
        this.coasterProgress = 0;
        this.positionCoasterTrain(0);
      }
      a.ctx.player.mode = 'cutscene';
      a.ctx.audio.coin();
      a.ctx.player.setVisible(r.id === 'carousel' || r.id === 'swing');
      a.ctx.rig.setMode(4, 0.6, false);
      if (r.id === 'carousel' && this.carousel) this.mount(this.carousel);
      if (r.id === 'swing' && this.swing) this.mount(this.swing);
      a.ctx.rig.firstPerson = r.id === 'wheel' || r.id === 'coaster';
      if (r.id === 'wheel' && this.wheel) {
        this.riding.gondola = this.wheel.lowest();
        this.wheel.run = true;
        a.ctx.rig.setMode(4, 0, false);
        a.ctx.rig.yaw = 0.2; a.ctx.rig.pitch = 0.05;
        this.wheel.eye(this.riding.gondola, a.ctx.rig.target);
        a.ctx.rig.snap();
      }
      const ac = a.ctx.audio.context;
      if (ac && !a.ctx.audio.muted) { this.synth = new Synth(ac); this.synth.loop(KALAMAJKA, 4, 0.18, 'square', 0.12); this.synth.setVolume(a.ctx.audio.volumes.effects * 0.5); }
    });
  }

  private updateRide(dt: number): void {
    const a = this.a, rd = this.riding!;
    rd.t += dt;
    const v = new THREE.Vector3();
    if (rd.ride.id === 'coaster' && this.coasterTrain) {
      this.coasterProgress = Math.min(1, rd.t / rd.len);
      this.positionCoasterTrain(this.coasterProgress);
      const pose = coasterPose(this.coasterProgress, COASTER_CENTER.x, COASTER_CENTER.z, this.coasterGroundY);
      v.set(pose.x, pose.y + 0.15, pose.z);
      a.ctx.rig.yaw = pose.yaw;
      // CameraRig's first-person pitch uses positive angles to look down.
      a.ctx.rig.pitch = -pose.pitch;
    } else if (rd.ride.id === 'wheel' && this.wheel) {
      this.wheel.eye(rd.gondola, v);
    } else if (rd.ride.id === 'carousel' && this.carousel) {
      this.rideHorse(dt, this.carousel, rd, v);
    } else if (rd.ride.id === 'swing' && this.swing) this.rideHorse(dt, this.swing, rd, v);
    a.ctx.rig.target.copy(v);
    if ((rd.ride.id === 'carousel' || rd.ride.id === 'swing') && !rd.ending && rd.t < rd.len - brakeSeconds(rd.ride)) {
      a.ctx.offerInteraction({ key: 'KeyF', label: t('fair.leave'), dist: -1000, action: () => { rd.t = Math.max(rd.t, rd.len - brakeSeconds(rd.ride)); } });
    }
    if (rd.ride.id === 'wheel' && !rd.ending) a.ctx.offerInteraction({ key: 'KeyF', label: t('fair.leaveWheel'), dist: -1000, action: () => { rd.t = rd.len; } });
    if (rd.t >= rd.len && !rd.ending) {
      rd.ending = true;
      this.synth?.stop();
      this.synth = null;
      void a.ctx.fade(() => {
        if (this.riding !== rd) return;
        this.riding = null;
        if (this.wheel) this.wheel.run = null;
        a.ctx.player.mode = 'foot';
        a.ctx.player.setVisible(true);
        a.ctx.rig.firstPerson = false;
        a.ctx.rig.yaw = rd.previousYaw;
        a.ctx.rig.pitch = rd.previousPitch;
        const r = rd.ride;
        if (r.id === 'carousel' && this.carousel) this.dismount(this.carousel, rd.horse);
        else if (r.id === 'swing' && this.swing) {
          this.swing.run = null;
          const h = Math.atan2(C.x - r.x, C.z - r.z), d = SWING.fenceR + 0.8;
          a.ctx.player.onGround = true;
          a.ctx.player.spawn(r.x + Math.sin(h) * d, r.z + Math.cos(h) * d, h);
        }
        else a.ctx.player.spawn(r.x + 10, r.z + 4, 0);
        a.ctx.rig.setMode(6, 1.7, false);
        a.ctx.rig.target.copy(a.ctx.player.pos);
        a.ctx.rig.snap();
      });
    }
  }

  private light(on: boolean): void {
    if (on === this.lit) return;
    this.lit = on;
    if (!on) return this.onLights?.(null);
    const c = this.rides[1], y = this.carousel?.object.position.y ?? 0, w = this.rides[0], wy = this.wheel?.object.position.y ?? 0;
    this.onLights?.([
      ...Array.from({ length: 8 }, (_, i) => {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        return { x: c.x + Math.cos(a) * CAROUSEL.rimR, y, z: c.z + Math.sin(a) * CAROUSEL.rimR, head: CAROUSEL.rimY, power: 0.353 };
      }),
      ...Array.from({ length: 6 }, (_, i) => {
        const e = (i / 6) * Math.PI * 2, q = this.rides[2];
        return { x: q.x + Math.cos(e) * SWING.rimR, y: this.swing?.object.position.y ?? 0, z: q.z + Math.sin(e) * SWING.rimR, head: SWING.rimY, power: 0.471 };
      }),
      ...[-1, 1].flatMap((i) => [-1, 1].map((j) => ({ x: w.x + i * 3, y: wy, z: w.z + j * 3.4, head: 1.2, power: 0.294 }))),
      ...(this.stalls?.places ?? []).map((p) => ({ x: p.x + Math.sin(p.heading) * 1.9, y: p.y, z: p.z + Math.cos(p.heading) * 1.9, head: 2.15, power: 0.294, halo: 0 })),
    ]);
  }

  /** hráč se posadí na nejbližšího koně nebo sedačku, atrakce se rozjede z klidu */
  private mount(on: Carousel | SwingRide): void {
    const { player, rig } = this.a.ctx, rd = this.riding!, horse = on instanceof Carousel;
    on.speed = 0; on.run = true;
    rd.horse = on instanceof Carousel ? on.nearest(player.pos.x, player.pos.z, new Set(on.mounts.flatMap((_, i) => (horseRider(i) ? [i] : [])))) : on.nearest(player.pos.x, player.pos.z);
    player.vel.set(0, 0, 0); player.speed = 0; player.skating = false; player.swimming = false;
    // pohled zvenku a trochu zezadu, město se točí za jezdcem
    player.heading = this.seatOf(on, rd.horse, player.pos);
    rig.yaw = player.heading + (horse ? 1 : 0.75); rig.pitch = horse ? 0.1 : 0.02;
    rig.setMode(horse ? 3.4 : 4, 0.5, false);
    rig.target.copy(player.pos);
    rig.snap();
  }

  private seatOf(on: Carousel | SwingRide, i: number, out: THREE.Vector3): number { return on instanceof Carousel ? on.saddle(i, out) : on.seat(i, out); }

  private rideHorse(dt: number, on: Carousel | SwingRide, rd: NonNullable<Fair['riding']>, seat: THREE.Vector3): void {
    const { player, rig } = this.a.ctx, before = player.heading;
    on.run = rd.t < rd.len - brakeSeconds(rd.ride);
    player.heading = this.seatOf(on, rd.horse, seat);
    player.pos.copy(seat);
    player.onGround = false;
    player.avatar.animate(dt, 0, on instanceof Carousel ? 'horse' : 'sit');
    player.sync();
    // sedačka na řetízcích veze i s náklonem ke středu
    if (on instanceof SwingRide) player.avatar.root.rotation.z = -on.lean(rd.horse);
    rig.yaw += Math.atan2(Math.sin(player.heading - before), Math.cos(player.heading - before));
  }

  /** sesednutí na zem u schodu, čelem ke kolotoči */
  private dismount(carousel: Carousel, horse: number): void {
    const { player } = this.a.ctx, c = carousel.object.position, p = new THREE.Vector3();
    carousel.saddle(horse, p);
    const l = Math.hypot(p.x - c.x, p.z - c.z), x = (p.x - c.x) / l, z = (p.z - c.z) / l, r = CAROUSEL.stepR + 0.8;
    carousel.run = null;
    player.onGround = true;
    player.spawn(c.x + x * r, c.z + z * r, Math.atan2(-x, -z));
  }
}
