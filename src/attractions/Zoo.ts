// Zoo Praha (Troja): pokladna se vstupným, areál (cesty a pavilony jsou z OSM, výběhy s ploty a bazény přidává hra),
// instancovaná low-poly zvířata s procedurální animací, upozornění na komentovaná krmení, sedačková lanovka
// a vlastní fotopas Zoo. Bez log a ochranných známek Zoo Praha.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, part, mergeParts, vcMaterial } from './common';
import { SPECIES, speciesGeometry, animalMaterial, type SpeciesId } from './animals';
import { zooHours, zooFeedings, chairliftHours, sealionsClosed, ZOO_PRICES, CHAIRLIFT_PRICE, hhmm, isOpenAt } from './calendar';
import { formatKc, mulberry32, pointInRing, damp, angleDiff } from '../core/util';
import { ZooVisitors } from './zooVisitors';
import { t, loc } from '../i18n';
import { helpKeys } from '../ui/keyLabels';

export interface ZooSave { pass: string[] }

interface Enclosure { sp: SpeciesId; x: number; z: number; r: number; n: number; pool?: 'water' | 'shallow'; fence?: number; label: string; labelEn: string }

// výběhy podle OSM bodů tourism=attraction v areálu Zoo (lokální souřadnice, viz src/geo/proj.ts)
const ENCLOSURES: Enclosure[] = [
  { sp: 'elephant', x: -1110, z: -3505, r: 15, n: 4, pool: 'water', fence: 1.6, label: 'Údolí slonů', labelEn: 'Elephant Valley' },
  { sp: 'giraffe', x: -1125, z: -3650, r: 20, n: 3, fence: 1.6, label: 'Africká savana u Afrického domu', labelEn: 'African savannah by the African House' },
  { sp: 'zebra', x: -1112, z: -3640, r: 17, n: 4, label: 'Africká savana u Afrického domu', labelEn: 'African savannah by the African House' },
  { sp: 'gorilla', x: -1217, z: -3675, r: 9, n: 3, fence: 2.4, label: 'Rezervace Dja', labelEn: 'Dja Reserve' },
  { sp: 'sealion', x: -762, z: -3172, r: 9, n: 4, pool: 'water', fence: 1.2, label: 'expozice lachtanů', labelEn: 'sea lion exhibit' },
  { sp: 'penguin', x: -799, z: -3186, r: 5, n: 8, pool: 'water', fence: 1.1, label: 'Pavilon tučňáků', labelEn: 'Penguin Pavilion' },
  { sp: 'cheetah', x: -1212, z: -3160, r: 8, n: 2, fence: 2.4, label: 'výběh gepardů', labelEn: 'cheetah enclosure' },
  { sp: 'leopard', x: -1323, z: -3604, r: 7, n: 2, fence: 2.8, label: 'výběh levhartů', labelEn: 'leopard enclosure' },
  { sp: 'flamingo', x: -1030, z: -3204, r: 7, n: 10, pool: 'shallow', fence: 1.0, label: 'Ptačí mokřady', labelEn: 'Bird Wetlands' },
  { sp: 'polarbear', x: -849, z: -3342, r: 9, n: 2, pool: 'water', fence: 2.0, label: 'expozice ledních medvědů', labelEn: 'polar bear exhibit' },
  { sp: 'hippo', x: -945, z: -3442, r: 8, n: 2, pool: 'water', fence: 1.4, label: 'výběh hrochů', labelEn: 'hippo enclosure' },
];

/** hlavní vchod u zastávky Zoo Praha – Troja (náměstíčko Chodník slávy) */
const GATE = { x: -712, z: -3255, outX: -698, outZ: -3252 };
/** dolní areál Zoo (konzervativní obrys pro kontrolu vstupenky; horní část za cestou se nekontroluje) */
const ZOO_RING = [-730, -3150, -730, -3330, -800, -3420, -900, -3460, -1000, -3510, -1150, -3560, -1300, -3560, -1440, -3480, -1520, -3330, -1470, -3200, -1300, -3130, -1100, -3125, -800, -3130];
/** sedačková lanovka (OSM aerialway 29293516) */
const LIFT = { ax: -1118, az: -3217, bx: -1117, bz: -3324 };
// Čtyři metry od osy dolní stanice jsou ještě uvnitř budovy OSM 29293514.
const LIFT_EXIT_A = LIFT.ax + 6;
const CENTER = { x: -1050, z: -3380 };

interface Animal { sp: SpeciesId; enc: Enclosure; x: number; z: number; h: number; tx: number; tz: number; idle: number; phase: number; walk: number; speed: number }

export class Zoo {
  readonly pass = new Set<string>();
  private site: LazySite;
  private animals: Animal[] = [];
  private meshes = new Map<SpeciesId, THREE.InstancedMesh>();
  private uTime = { value: 0 };
  private rnd = mulberry32(1931);
  private lastMin = -1;
  private checkT = 0;
  private ejecting = false;
  private chairs: THREE.InstancedMesh | null = null;
  private liftY = { a: 0, b: 0 };
  private chairT = 0;
  /** jízda lanovkou: průběh 0..1, směr */
  private ride: { s: number; up: boolean } | null = null;
  private fare = 0;
  private readonly speciesList = [...new Set(ENCLOSURES.map((e) => e.sp))];
  /** návštěvníci u výběhů (C2c), postavy ve sdíleném `game.people` */
  readonly visitors: ZooVisitors | null = null;

  constructor(private a: Attractions) {
    this.site = new LazySite(CENTER.x, CENTER.z, a.ctx.scene, () => this.build(), 950, 1200, () => { this.animals = []; this.meshes.clear(); this.chairs = null; this.visitors?.clear(); });
    const { people, dress } = a.deps;
    if (people && dress) {
      const col = a.ctx.collision;
      this.visitors = new ZooVisitors(people, ENCLOSURES, dress, (x, z) => col.feetAt(x, z), (x, z) => {
        // ne ve výběhu, ve vodě ani v budově (pavilony z OSM)
        for (const e of ENCLOSURES) if (Math.hypot(x - e.x, z - e.z) < e.r + 0.6) return false;
        const g = col.groundAt(x, z);
        return !g.water && !col.resolve(x, z, 0.35, g.y).hit;
      });
    }
  }

  get built(): boolean { return !!this.site.obj; }
  get riding(): boolean { return !!this.ride; }
  get gate(): { x: number; z: number } { return { x: GATE.x, z: GATE.z }; }
  get liftStations(): { lower: { x: number; z: number }; upper: { x: number; z: number } } {
    const lowA = this.liftY.a <= this.liftY.b;
    const A = { x: LIFT.ax, z: LIFT.az }, B = { x: LIFT.bx, z: LIFT.bz };
    return lowA ? { lower: A, upper: B } : { lower: B, upper: A };
  }
  animalCount(): number { return this.animals.length; }

  // ---------- stavba areálu ----------
  private build(): THREE.Object3D {
    const { collision, scene } = this.a.ctx;
    void scene;
    const root = new THREE.Group();
    root.name = 'zoo';
    const gy = (x: number, z: number) => collision.groundAt(x, z).y;
    const fences: THREE.BufferGeometry[] = [];
    const pools: THREE.BufferGeometry[] = [];
    for (const e of ENCLOSURES) {
      this.relocate(e);
      const y0 = gy(e.x, e.z);
      if (e.pool) pools.push(part(new THREE.CircleGeometry(e.r * (e.pool === 'water' ? 0.55 : 0.75), 20), { color: e.pool === 'water' ? '#3f7fa8' : '#6c9fb5', pos: [e.x, y0 + 0.06, e.z], rot: [-Math.PI / 2, 0, 0] }));
      if (e.fence) {
        const posts = Math.max(10, Math.round((Math.PI * 2 * e.r) / 2.6));
        for (let i = 0; i < posts; i++) {
          const a0 = (i / posts) * Math.PI * 2, a1 = ((i + 1) / posts) * Math.PI * 2;
          const x0 = e.x + Math.cos(a0) * e.r, z0 = e.z + Math.sin(a0) * e.r, x1 = e.x + Math.cos(a1) * e.r, z1 = e.z + Math.sin(a1) * e.r;
          const p0 = gy(x0, z0), p1 = gy(x1, z1);
          fences.push(part(new THREE.BoxGeometry(0.12, e.fence, 0.12), { color: '#5b4632', pos: [x0, p0 + e.fence / 2, z0] }));
          const len = Math.hypot(x1 - x0, z1 - z0), mid = (p0 + p1) / 2, ang = Math.atan2(x1 - x0, z1 - z0);
          for (const hh of [0.35, 0.9]) fences.push(part(new THREE.BoxGeometry(0.06, 0.08, len), { color: '#6e5940', pos: [(x0 + x1) / 2, mid + e.fence * hh, (z0 + z1) / 2], rot: [0, ang, 0] }));
        }
      }
      // zvířata
      for (let i = 0; i < e.n; i++) {
        const a = this.rnd() * Math.PI * 2, rr = Math.sqrt(this.rnd()) * e.r * 0.7;
        const x = e.x + Math.cos(a) * rr, z = e.z + Math.sin(a) * rr;
        this.animals.push({ sp: e.sp, enc: e, x, z, h: this.rnd() * 6.28, tx: x, tz: z, idle: this.rnd() * 4, phase: this.rnd() * 10, walk: 0, speed: SPECIES[e.sp].speed * (0.8 + this.rnd() * 0.4) });
      }
    }
    if (fences.length) { const f = new THREE.Mesh(mergeParts(fences), vcMaterial(0.9)); f.castShadow = true; f.receiveShadow = true; root.add(f); }
    if (pools.length) { const p = new THREE.Mesh(mergeParts(pools), vcMaterial(0.15, { metalness: 0.1 })); p.receiveShadow = true; root.add(p); }
    for (const sp of this.speciesList) {
      const list = this.animals.filter((x) => x.sp === sp);
      const geo = speciesGeometry(sp);
      geo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2));
      const mesh = new THREE.InstancedMesh(geo, animalMaterial(this.uTime, SPECIES[sp].step), list.length);
      mesh.castShadow = true;
      mesh.name = 'zoo:' + sp;
      mesh.frustumCulled = false;
      root.add(mesh);
      this.meshes.set(sp, mesh);
    }
    root.add(this.buildGate(gy));
    root.add(this.buildLift(gy));
    return root;
  }

  /** posune výběh, když by zasahoval do budovy z OSM (pavilony) */
  private relocate(e: Enclosure): void {
    const rings = this.a.deps.buildings.infosNear(e.x, e.z, e.r + 60).map((b) => b.rec.p);
    const free = (x: number, z: number) => {
      for (let k = 0; k <= 8; k++) {
        const px = k === 8 ? x : x + Math.cos((k / 8) * Math.PI * 2) * e.r * 0.85, pz = k === 8 ? z : z + Math.sin((k / 8) * Math.PI * 2) * e.r * 0.85;
        for (const p of rings) if (pointInRing(px, pz, p)) return false;
      }
      return true;
    };
    if (free(e.x, e.z)) return;
    for (let d = 3; d <= 30; d += 3) for (let k = 0; k < 12; k++) {
      const x = e.x + Math.cos((k / 12) * Math.PI * 2) * d, z = e.z + Math.sin((k / 12) * Math.PI * 2) * d;
      if (free(x, z)) { e.x = x; e.z = z; return; }
    }
  }

  private buildGate(gy: (x: number, z: number) => number): THREE.Object3D {
    const y = gy(GATE.x, GATE.z);
    const parts: THREE.BufferGeometry[] = [
      part(new THREE.BoxGeometry(3.2, 2.8, 5.5), { color: '#d9cbb0', pos: [GATE.x - 1.5, y + 1.4, GATE.z - 5] }),
      part(new THREE.BoxGeometry(3.6, 0.3, 6.0), { color: '#4d6b3c', pos: [GATE.x - 1.5, y + 2.95, GATE.z - 5] }),
      part(new THREE.BoxGeometry(0.1, 0.9, 1.6), { color: '#2b3a4a', pos: [GATE.x + 0.12, y + 1.6, GATE.z - 5] }),
      // brána: dva sloupy a nápis bez loga
      part(new THREE.BoxGeometry(0.5, 4.2, 0.5), { color: '#6b5a44', pos: [GATE.x - 0.5, y + 2.1, GATE.z + 3.5] }),
      part(new THREE.BoxGeometry(0.5, 4.2, 0.5), { color: '#6b5a44', pos: [GATE.x - 0.5, y + 2.1, GATE.z - 1.8] }),
      part(new THREE.BoxGeometry(0.3, 0.9, 5.8), { color: '#3f6b35', pos: [GATE.x - 0.5, y + 4.0, GATE.z + 0.85] }),
    ];
    for (let i = 0; i < 3; i++) parts.push(part(new THREE.BoxGeometry(0.8, 1.0, 0.15), { color: '#9aa3ab', pos: [GATE.x - 0.6, y + 0.5, GATE.z - 0.6 + i * 1.4] }));
    const m = new THREE.Mesh(mergeParts(parts), vcMaterial(0.8));
    m.castShadow = true;
    return m;
  }

  private buildLift(gy: (x: number, z: number) => number): THREE.Object3D {
    const g = new THREE.Group();
    this.liftY = { a: gy(LIFT.ax, LIFT.az), b: gy(LIFT.bx, LIFT.bz) };
    const parts: THREE.BufferGeometry[] = [];
    for (const [x, z, y] of [[LIFT.ax, LIFT.az, this.liftY.a], [LIFT.bx, LIFT.bz, this.liftY.b]]) {
      parts.push(part(new THREE.BoxGeometry(6, 0.3, 7), { color: '#8a8f94', pos: [x, y + 0.15, z] }));
      parts.push(part(new THREE.BoxGeometry(6.4, 0.3, 7.4), { color: '#a04030', pos: [x, y + 5.6, z] }));
      for (const sx of [-2.8, 2.8]) for (const sz of [-3.2, 3.2]) parts.push(part(new THREE.BoxGeometry(0.25, 5.4, 0.25), { color: '#55595e', pos: [x + sx, y + 2.85, z + sz] }));
      parts.push(part(new THREE.CylinderGeometry(1.6, 1.6, 0.4, 12), { color: '#33363a', pos: [x, y + 5.0, z] }));
    }
    for (const t of [0.33, 0.66]) {
      const x = LIFT.ax + (LIFT.bx - LIFT.ax) * t, z = LIFT.az + (LIFT.bz - LIFT.az) * t, y = gy(x, z);
      const top = this.liftY.a + (this.liftY.b - this.liftY.a) * t + 5.2;
      parts.push(part(new THREE.BoxGeometry(0.5, top - y, 0.5), { color: '#55595e', pos: [x, (y + top) / 2, z] }));
      parts.push(part(new THREE.BoxGeometry(4.2, 0.25, 0.3), { color: '#55595e', pos: [x, top, z] }));
    }
    const st = new THREE.Mesh(mergeParts(parts), vcMaterial(0.7));
    st.castShadow = true;
    g.add(st);
    // lano
    const pts: number[] = [];
    for (const off of [-1.6, 1.6]) pts.push(LIFT.ax + off, this.liftY.a + 5.0, LIFT.az, LIFT.bx + off, this.liftY.b + 5.0, LIFT.bz);
    const cable = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.LineBasicMaterial({ color: '#222' }));
    g.add(cable);
    // sedačky
    const chairGeo = mergeParts([
      part(new THREE.BoxGeometry(0.06, 1.6, 0.06), { color: '#444', pos: [0, -0.8, 0] }),
      part(new THREE.BoxGeometry(1.2, 0.08, 0.5), { color: '#2e6da4', pos: [0, -1.6, 0] }),
      part(new THREE.BoxGeometry(1.2, 0.5, 0.06), { color: '#2e6da4', pos: [0, -1.35, -0.25] }),
      part(new THREE.BoxGeometry(1.2, 0.04, 0.04), { color: '#444', pos: [0, -1.2, 0.3] }),
    ]);
    // vlastní materiál: sdílený vcMaterial(0.6) kreslí i obyčejné meshe (InstancedMesh potřebuje jiný program)
    this.chairs = new THREE.InstancedMesh(chairGeo, vcMaterial(0.6, { name: 'zoo-chairs' }), 14);
    this.chairs.frustumCulled = false;
    g.add(this.chairs);
    return g;
  }

  // ---------- smyčka ----------
  update(dt: number): void {
    const a = this.a, { player } = a.ctx;
    const p = player.pos;
    this.site.update(p.x, p.z, a.ready);
    if (this.built && this.visitors) this.visitors.update(dt, p.x, p.z, this.isOpen(), a.ctx.time.hours, a.day.m, a.deps.crowdWeather?.() ?? 1);
    if (this.ride) return this.updateRide(dt);
    if (this.built) this.animate(dt);
    if (player.mode !== 'foot') return;
    // pokladna
    const dGate = Math.hypot(p.x - GATE.x, p.z - GATE.z);
    if (dGate < 4) a.ctx.offerInteraction({ key: 'KeyE', label: t('zoo.desk', { price: formatKc(ZOO_PRICES.adult) }), dist: dGate, action: () => this.cashDesk() });
    // lanovka
    if (this.built) for (const [x, z, up] of [[LIFT.ax, LIFT.az, this.liftY.a <= this.liftY.b], [LIFT.bx, LIFT.bz, this.liftY.b < this.liftY.a]] as [number, number, boolean][]) {
      const d = Math.hypot(p.x - x, p.z - z);
      const atExit = x === LIFT.ax && Math.hypot(p.x - LIFT_EXIT_A, p.z - z) < 1.5;
      if (d < 5 || atExit) a.ctx.offerInteraction({ key: 'KeyE', label: t(up ? 'zoo.liftUp' : 'zoo.liftDown', { price: formatKc(CHAIRLIFT_PRICE) }), dist: d, action: () => this.startRide(up) });
    }
    // kontrola vstupenky a zavírací doby
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.3;
      if (Math.hypot(p.x - CENTER.x, p.z - CENTER.z) < 700 && pointInRing(p.x, p.z, ZOO_RING)) this.checkInside();
    }
    this.feedingNotices();
  }

  /** je zoo právě otevřená (v červenci a srpnu lze areál opustit až ve 21 h) */
  isOpen(hour = this.a.hour): boolean { return isOpenAt(zooHours(this.a.day), hour); }

  private checkInside(): void {
    const a = this.a, h = zooHours(a.day), hour = a.hour;
    const ticket = a.hasTicket('zoo');
    let msg = '';
    if (!ticket) msg = t('zoo.noTicket');
    else if (hour < h.open || hour >= h.close + 0.25) msg = t('zoo.closedOut', { from: hhmm(h.open), to: hhmm(h.close) });
    if (!msg || this.ejecting) return;
    this.ejecting = true;
    void a.ctx.fade(() => {
      this.ejecting = false;
      a.ctx.player.spawn(GATE.outX, GATE.outZ, Math.PI / 2);
      a.ctx.rig.target.copy(a.ctx.player.pos);
      a.ctx.rig.snap();
      a.ctx.hud.notify(msg, 'bad', 6000);
    });
  }

  private cashDesk(): void {
    const a = this.a, day = a.day, h = zooHours(day);
    const lift = chairliftHours(day);
    const open = this.isOpen();
    const owned = a.hasTicket('zoo');
    const feeds = zooFeedings(day).map((f) => `${hhmm(f.time)} ${loc(f.label, f.labelEn)} (${loc(f.where, f.whereEn)})`).join('<br>') || t('zoo.noFeedingToday');
    const html = `<p>${t('zoo.openToday', { from: hhmm(h.open), to: hhmm(h.lastEntry ?? h.close) })}${t('zoo.leaveBy', { to: hhmm(h.close) })}. ${open ? '' : t('zoo.closedNow')}</p>
      <p>${t('zoo.prices', { adult: formatKc(ZOO_PRICES.adult), child: formatKc(ZOO_PRICES.child), family: formatKc(ZOO_PRICES.family) })}${owned ? t('zoo.ticketOwned') : ''}</p>
      <p>${t('zoo.lift', { info: lift ? t('zoo.liftInfo', { from: hhmm(lift.open), to: hhmm(lift.close), price: formatKc(CHAIRLIFT_PRICE) }) : t('attr.noRunToday') })}${sealionsClosed(day) ? t('zoo.sealionsClosed') : ''}</p>
      <p style="font-size:13px"><b>${t('zoo.feedings')}</b><br>${feeds}</p>`;
    const opts = open && !owned ? [{ label: t('zoo.buy', { price: formatKc(ZOO_PRICES.adult) }), action: () => {
      // Dialog mohl zůstat otevřený přes zavíračku, nebo už vstupenku mezitím koupil.
      if (!this.isOpen()) { this.cashDesk(); return; }
      if (a.hasTicket('zoo')) return;
      if (a.buyTicket('zoo', ZOO_PRICES.adult, t('zoo.ticketLog'))) a.ctx.hud.notify(t('zoo.welcome', helpKeys(a.ctx.input.bindings)), 'info', 6000); } }] : [];
    a.ctx.hud.dialog(t('zoo.deskTitle'), html, opts);
  }

  private feedingNotices(): void {
    const a = this.a, p = a.ctx.player.pos;
    const min = Math.floor(a.hour * 60);
    if (min === this.lastMin) return;
    const prev = this.lastMin;
    this.lastMin = min;
    if (prev < 0 || min < prev || Math.hypot(p.x - CENTER.x, p.z - CENTER.z) > 800 || !this.isOpen()) return;
    for (const f of zooFeedings(a.day)) {
      const fm = Math.round(f.time * 60);
      const what = { label: loc(f.label, f.labelEn), where: loc(f.where, f.whereEn) };
      if (prev < fm - 10 && min >= fm - 10) a.ctx.hud.notify(t('zoo.feedSoon', what), 'info', 7000);
      else if (prev < fm && min >= fm) { a.ctx.hud.notify(t('zoo.feedNow', what), 'good', 7000); a.ctx.audio.bell(0.08); }
    }
  }

  private animate(dt: number): void {
    this.uTime.value += dt;
    const { collision } = this.a.ctx;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    const idx = new Map<SpeciesId, number>();
    const t = this.uTime.value;
    const sealionsOut = sealionsClosed(this.a.day);
    for (const an of this.animals) {
      const def = SPECIES[an.sp], enc = an.enc;
      if (an.idle > 0) { an.idle -= dt; an.walk = damp(an.walk, 0, 4, dt); }
      else {
        const dx = an.tx - an.x, dz = an.tz - an.z, d = Math.hypot(dx, dz);
        if (d < 0.4) {
          an.idle = 2 + this.rnd() * (def.swims ? 2 : 8);
          const ang = this.rnd() * Math.PI * 2, rr = Math.sqrt(this.rnd()) * enc.r * (def.swims ? 0.45 : 0.75);
          an.tx = enc.x + Math.cos(ang) * rr; an.tz = enc.z + Math.sin(ang) * rr;
        } else {
          const want = Math.atan2(dx, dz);
          an.h += angleDiff(an.h, want) * Math.min(1, dt * 2.5);
          const sp = an.speed * Math.max(0, Math.cos(angleDiff(an.h, want)));
          an.x += Math.sin(an.h) * sp * dt; an.z += Math.cos(an.h) * sp * dt;
          an.walk = damp(an.walk, 1, 4, dt);
        }
      }
      let y = collision.groundAt(an.x, an.z).y;
      if (def.swims) y += -0.2 + Math.sin(t * 1.5 + an.phase) * 0.06;
      const bob = def.swims ? 0 : Math.abs(Math.sin(t * def.step * 0.5 + an.phase)) * 0.04 * an.walk;
      const roll = def.waddle ? Math.sin(t * def.step + an.phase) * 0.18 * an.walk : 0;
      m.compose(v.set(an.x, y + bob, an.z), q.setFromEuler(e.set(0, an.h, roll, 'YXZ')), one);
      const i = idx.get(an.sp) ?? 0;
      idx.set(an.sp, i + 1);
      const mesh = this.meshes.get(an.sp)!;
      mesh.setMatrixAt(i, m);
      const anim = mesh.geometry.getAttribute('aAnim') as THREE.InstancedBufferAttribute;
      anim.setXY(i, an.phase, an.walk);
      if (an.sp === 'sealion') mesh.visible = !sealionsOut;
    }
    for (const mesh of this.meshes.values()) { mesh.instanceMatrix.needsUpdate = true; (mesh.geometry.getAttribute('aAnim') as THREE.InstancedBufferAttribute).needsUpdate = true; }
    this.updateChairs(dt);
  }

  // ---------- lanovka ----------
  private chairPos(s: number, side: number, out: THREE.Vector3): THREE.Vector3 {
    // s 0..1 od A k B; side = −1 / +1 (lano)
    const x = LIFT.ax + (LIFT.bx - LIFT.ax) * s + side * 1.6, z = LIFT.az + (LIFT.bz - LIFT.az) * s;
    const y = this.liftY.a + (this.liftY.b - this.liftY.a) * s + 5.0 - Math.sin(s * Math.PI) * 0.8;
    return out.set(x, y, z);
  }

  private updateChairs(dt: number): void {
    const ch = this.chairs;
    if (!ch) return;
    const running = !!chairliftHours(this.a.day) && isOpenAt(chairliftHours(this.a.day), this.a.hour);
    if (running) this.chairT += dt * 0.02;
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const yaw = Math.atan2(LIFT.bx - LIFT.ax, LIFT.bz - LIFT.az);
    for (let i = 0; i < 14; i++) {
      const up = i < 7;
      const s = ((i % 7) / 7 + this.chairT) % 1;
      this.chairPos(up ? s : 1 - s, up ? 1 : -1, v);
      m.compose(v, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), up ? yaw : yaw + Math.PI), one);
      ch.setMatrixAt(i, m);
    }
    ch.instanceMatrix.needsUpdate = true;
  }

  /** pád simulace během jízdy lanovkou: jízdné zpět (jen jednou) */
  refund(): void {
    if (!this.ride || !this.fare) return;
    this.a.ctx.economy.earn(this.fare, t('ui.crashRefund'));
    this.fare = 0;
  }

  private startRide(up: boolean): void {
    const a = this.a, hrs = chairliftHours(a.day);
    if (!hrs) { a.ctx.hud.notify(t('zoo.liftNotToday'), 'bad', 5000); return; }
    if (!isOpenAt(hrs, a.hour)) { a.ctx.hud.notify(t('zoo.liftHours', { from: hhmm(hrs.open), to: hhmm(hrs.close) }), 'bad'); return; }
    if (!a.ctx.economy.spend(CHAIRLIFT_PRICE, t('zoo.liftLog'))) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
    a.ctx.audio.coin();
    const lowA = this.liftY.a <= this.liftY.b;
    // s jde vždy od A k B; jízda nahoru = od nižší stanice
    const fromA = up === lowA;
    this.ride = { s: fromA ? 0 : 1, up: fromA };
    this.fare = CHAIRLIFT_PRICE;
    a.ctx.player.mode = 'cutscene';
    a.ctx.rig.setMode(7, 1.2, false);
    a.ctx.hud.notify(t(up ? 'zoo.liftRideUp' : 'zoo.liftRideDown'), 'info', 4000);
  }

  private updateRide(dt: number): void {
    const a = this.a, r = this.ride!;
    const len = Math.hypot(LIFT.bx - LIFT.ax, LIFT.bz - LIFT.az);
    r.s += ((r.up ? 1 : -1) * dt * 4) / len;
    const v = this.chairPos(Math.min(1, Math.max(0, r.s)), r.up ? 1 : -1, new THREE.Vector3());
    const pl = a.ctx.player;
    pl.pos.set(v.x, v.y - 1.55, v.z);
    pl.heading = Math.atan2(LIFT.bx - LIFT.ax, LIFT.bz - LIFT.az) + (r.up ? 0 : Math.PI);
    pl.sync();
    // hráč sedí na sedáku (počátek postavy = sedák, tyč před ním); sedačka pod ním, jinak by visel ve vzduchu
    pl.avatar.animate(dt, 0, 'sit');
    const ch = this.chairs;
    if (ch) {
      ch.setMatrixAt(r.up ? 0 : 7, new THREE.Matrix4().compose(v, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pl.heading), new THREE.Vector3(1, 1, 1)));
      ch.instanceMatrix.needsUpdate = true;
    }
    a.ctx.rig.target.set(v.x, v.y - 1.6, v.z);
    if (this.built) this.animate(0);
    if (r.s >= 1 || r.s <= 0) {
      const end = r.s >= 1 ? { x: LIFT.bx + 4, z: LIFT.bz } : { x: LIFT_EXIT_A, z: LIFT.az };
      this.ride = null;
      a.ctx.player.mode = 'foot';
      a.ctx.player.spawn(end.x, end.z, pl.heading);
      a.ctx.rig.setMode(6, 1.7, false);
      a.ctx.hud.notify(t('zoo.liftExit'), 'info');
    }
  }

  // ---------- fotopas Zoo ----------
  /** fotka foťákem: zvíře ve středu záběru do 80 m; true = snímek zpracován */
  photograph(cam: THREE.PerspectiveCamera): boolean {
    if (!this.built) return false;
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    let best: { an: Animal; score: number } | null = null;
    const to = new THREE.Vector3();
    for (const an of this.animals) {
      if (!this.meshes.get(an.sp)?.visible || (an.sp === 'sealion' && sealionsClosed(this.a.day))) continue;
      to.set(an.x - cam.position.x, this.a.ctx.collision.groundAt(an.x, an.z).y + 1 - cam.position.y, an.z - cam.position.z);
      const d = to.length();
      if (d > 80 || d < 1.5) continue;
      const ang = fwd.angleTo(to.normalize()), tol = Math.max(0.07, Math.min(0.35, 7 / d));
      if (ang > tol) continue;
      const score = ang / tol + d / 80;
      if (!best || score < best.score) best = { an, score };
    }
    if (!best) return false;
    const { hud, economy, audio } = this.a.ctx;
    const def = SPECIES[best.an.sp];
    const name = loc(def.name, def.nameEn);
    if (this.pass.has(def.id)) { hud.notify(t('zoo.photoAlready', { name }), 'info'); return true; }
    this.pass.add(def.id);
    economy.earn(80, t('zoo.photoLog', { name }));
    audio.coin();
    hud.notify(t('zoo.photo', { name, done: this.pass.size, total: this.speciesList.length }), 'good', 5000);
    if (this.pass.size === this.speciesList.length) economy.earn(500, t('zoo.photoComplete'));
    return true;
  }

  passProgress(): { done: number; total: number } { return { done: this.speciesList.filter((s) => this.pass.has(s)).length, total: this.speciesList.length }; }

  passHtml(): string {
    return `<p style="font-size:13px">${t('zoo.passIntro', helpKeys(this.a.ctx.input.bindings))}</p>` +
      this.speciesList.map((s) => { const e = ENCLOSURES.find((x) => x.sp === s)!; return `<div class="row ${this.pass.has(s) ? 'done' : ''}"><span>${this.pass.has(s) ? '✅' : '⬜'} ${loc(SPECIES[s].name, SPECIES[s].nameEn)}</span><span style="font-size:11px">${loc(e.label, e.labelEn)}</span></div>`; }).join('');
  }

  serialize(): ZooSave { return { pass: [...this.pass] }; }
  load(d: ZooSave): void { if (Array.isArray(d.pass)) for (const id of d.pass) if (typeof id === 'string') this.pass.add(id); }
}
