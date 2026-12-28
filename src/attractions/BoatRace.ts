import { addImpact, cleanDrive, settleRating } from '../missions/rating';
// Závod motorových člunů na Vltavě: přihláška u půjčovny lodí na Slovanském ostrově, start nad Šítkovským jezem
// u Jiráskova mostu, trasa s bójkami proti proudu pod Palackého a Železničním mostem k obrátce pod Vyšehradem
// a zpět. Celá trasa leží v jednom úseku hladiny (jez se nepřeplouvá, #31). Tři soupeři (AI), časomíra, odměna
// podle pořadí. Trasa se staví z osy řeky (nejširší vodní úsek v řezu), takže sedí na data OSM.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { at } from './common';
import { bakeProxy, boatModel, proxyKey } from '../vehicles/models';
import { Vehicle } from '../vehicles/Vehicles';
import { formatKc, mulberry32, angleDiff, Polyline } from '../core/util';
import { t, fmtNum } from '../i18n';

/** pořadí v závodě (1.–4. místo; en řadové číslovky) */
const placeLabel = (n: number): string => t(`race.place.${Math.min(4, Math.max(1, n)) as 1 | 2 | 3 | 4}`);

/** kiosek půjčovny na Slovanském ostrově */
const KIOSK = at(50.07905, 14.41175);
/** řezy řekou (z v lokálních metrech): start u Jiráskova mostu (nad Šítkovským jezem) → jih → obrátka pod Vyšehradem */
const Z_START = 1400, Z_TURN = 2350, STEP = 140;
export const RACE_FEE = 200;
const PRIZES = [1500, 800, 400];

interface Rival { name: string; mesh: THREE.Object3D; s: number; speed: number; lane: number; done: number | null }

export class BoatRace {
  best: number | null = null;
  private course: { x: number; z: number }[] | null = null;
  private line: Polyline | null = null;
  private buoys: THREE.InstancedMesh | null = null;
  private rivals: Rival[] = [];
  private boat: Vehicle | null = null;
  /** stav závodu */
  state: 'idle' | 'countdown' | 'racing' | 'finished' = 'idle';
  private fee = 0;
  private t = 0;
  private next = 0;
  private finishOrder: string[] = [];
  private rnd = mulberry32(1897);

  private loss = cleanDrive();
  constructor(private a: Attractions) {
    a.deps.vehicles.onImpact.push((vehicle, speed, property) => {
      if (this.state === 'racing' && this.boat === vehicle) addImpact(this.loss, speed, property);
    });
  }

  get checkpoint(): number { return this.next; }
  get checkpoints(): number { return this.course?.length ?? 0; }
  get time(): number { return this.t; }
  get kiosk(): { x: number; z: number } { return KIOSK; }
  get playerBoat(): Vehicle | null { return this.boat; }

  /** úsek hladiny řeky, ve kterém trasa leží (určí první řez) */
  private pool = 0;
  /** hladina úseku trasy */
  get level(): number { return this.a.ctx.terrain.water.levels[this.pool]; }

  /** osa řeky: v každém řezu z nejširší souvislý úsek vody (v úseku trasy), bod v jeho středu */
  private riverAt(z: number, side: number): { x: number; z: number } | null {
    const mask = this.a.ctx.terrain.water;
    let best: [number, number] | null = null, run0 = NaN, bestPool = 0, runPool = 0;
    for (let x = -1400; x <= 200; x += 4) {
      const pl = mask.pool(x, z);
      if (!Number.isNaN(run0) && pl !== runPool) {
        // změna úseku (jez) ukončí souvislý úsek
        if ((!this.pool || runPool === this.pool) && (!best || x - run0 > best[1] - best[0])) { best = [run0, x]; bestPool = runPool; }
        run0 = NaN;
      }
      const w = pl > 0 && (!this.pool || pl === this.pool);
      if (w && Number.isNaN(run0)) { run0 = x; runPool = pl; }
      if (w && Number.isNaN(run0)) run0 = x;
      if ((!w || x === 200) && !Number.isNaN(run0)) {
        if (!best || x - run0 > best[1] - best[0]) { best = [run0, x]; bestPool = runPool; }
        run0 = NaN;
      }
    }
    if (!best || best[1] - best[0] < 40) return null;
    if (!this.pool) this.pool = bestPool;
    const mid = (best[0] + best[1]) / 2, half = (best[1] - best[0]) / 2;
    return { x: mid + side * half * 0.35, z };
  }

  buildCourse(): boolean {
    const pts: { x: number; z: number }[] = [];
    for (let z = Z_START; z <= Z_TURN; z += STEP) { const p = this.riverAt(z, -1); if (p) pts.push(p); }
    const turn = this.riverAt(Z_TURN + 60, 0);
    if (turn) pts.push(turn);
    for (let z = Z_TURN; z >= Z_START; z -= STEP) { const p = this.riverAt(z, 1); if (p) pts.push(p); }
    if (pts.length < 8) return false;
    this.course = pts;
    this.line = new Polyline(pts.flatMap((p) => [p.x, p.z]));
    return true;
  }

  private kioskOffer(): void {
    const a = this.a, p = a.ctx.player.pos;
    if (a.ctx.player.mode !== 'foot' || this.state !== 'idle') return;
    const d = Math.hypot(p.x - KIOSK.x, p.z - KIOSK.z);
    if (d < 6) a.ctx.offerInteraction({ key: 'KeyE', label: t('race.label', { price: formatKc(RACE_FEE) }), dist: d, action: () => this.dialog() });
  }

  private dialog(): void {
    const a = this.a;
    a.ctx.hud.dialog(t('race.title'), t('race.info') + t('race.prizes', { p1: formatKc(PRIZES[0]), p2: formatKc(PRIZES[1]), p3: formatKc(PRIZES[2]), record: this.best ? t('race.yourRecord', { s: fmtNum(this.best, 1, 1) }) : '' }), [
      { label: t('race.start', { price: formatKc(RACE_FEE) }), action: () => this.start() },
    ]);
  }

  start(): boolean {
    const a = this.a;
    if (!a.ctx.canTravel || this.state !== 'idle') return false;
    if (!this.course && !this.buildCourse()) { a.ctx.hud.notify(t('race.notReady'), 'bad'); return false; }
    if (a.deps.vehicles.tooDrunk()) { a.ctx.hud.notify(t('veh.drunk'), 'bad'); return false; }
    if (!a.ctx.economy.canSpend(RACE_FEE)) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return false; }
    const c = this.course!;
    void a.ctx.fade(() => {
      if (!a.ctx.outdoors || a.ctx.player.mode !== 'foot' || this.state !== 'idle') return;
      if (a.deps.vehicles.tooDrunk()) { a.ctx.hud.notify(t('veh.drunk'), 'bad'); return; }
      if (!a.ctx.economy.spend(RACE_FEE, t('race.feeLog'))) { a.ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
      this.cleanup();
      const s0 = c[0], s1 = c[1];
      const h = Math.atan2(s1.x - s0.x, s1.z - s0.z);
      // hráčův člun (zaplacený) na startu
      const v = new Vehicle('boat', s0.x, s0.z - 25, h, '#d35400', true);
      v.paid = true;
      a.deps.vehicles.addVehicle(v);
      this.loss = cleanDrive();
      this.boat = v;
      a.ctx.player.spawn(s0.x + 3, s0.z - 25, h);
      a.deps.vehicles.enter(v);
      // soupeři
      const names = ['Vltavan', 'Racek', 'Podskalák'];
      this.rivals = names.map((name, i) => {
        // soupeř kreslí jen sloučeného zástupce (1 draw call, geometrie sdílená v cache, úklid jen odebráním ze scény)
        const color = ['#1f4e79', '#117a65', '#7b241c'][i];
        const mesh = bakeProxy(boatModel(color), proxyKey('boat', '', color));
        a.ctx.scene.add(mesh);
        return { name, mesh, s: -10 - i * 6, speed: 9.6 + this.rnd() * 1.1 - i * 0.25, lane: (i - 1) * 7, done: null };
      });
      // bójky (instancované)
      this.buoys = new THREE.InstancedMesh(new THREE.ConeGeometry(0.6, 1.6, 8), new THREE.MeshStandardMaterial({ color: '#ff6d00', emissive: '#ff3d00', emissiveIntensity: 0.6 }), c.length);
      this.buoys.frustumCulled = false;
      c.forEach((p, i) => this.buoys!.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, this.level + 0.6, p.z)));
      a.ctx.scene.add(this.buoys);
      this.state = 'countdown';
      this.fee = RACE_FEE;
      this.t = -3;
      this.next = 0;
      this.finishOrder = [];
      a.deps.setWaypoint({ x: c[0].x, z: c[0].z, keep: true, ownMission: true, get label() { return t('race.buoy', { n: 1 }); } });
    });
    return true;
  }

  /** pád simulace uprostřed závodu: startovné zpět (jen jednou) */
  refund(): void {
    if (!this.fee || (this.state !== 'countdown' && this.state !== 'racing')) return;
    this.a.ctx.economy.earn(this.fee, t('ui.crashRefund'));
    this.fee = 0;
  }

  private cleanup(): void {
    for (const r of this.rivals) this.a.ctx.scene.remove(r.mesh);
    this.rivals = [];
    if (this.buoys) {
      const buoys = this.buoys;
      this.buoys = null;
      this.a.ctx.scene.remove(buoys);
      for (const material of Array.isArray(buoys.material) ? buoys.material : [buoys.material]) material.dispose();
      buoys.geometry.dispose();
      buoys.dispose();
    }
    if (this.boat && this.a.deps.vehicles.current !== this.boat) { this.a.deps.vehicles.removeVehicle(this.boat); this.boat = null; }
  }

  update(dt: number): void {
    this.kioskOffer();
    if (this.state === 'idle') return;
    const a = this.a, c = this.course!, line = this.line!;
    const inBoat = a.deps.vehicles.current === this.boat && !!this.boat;
    if (this.state === 'finished') { if (!inBoat) { this.state = 'idle'; this.cleanup(); a.ctx.hud.setMission(''); } return; }
    if (!inBoat) { a.ctx.hud.notify(t('race.abandoned'), 'bad'); this.state = 'idle'; this.cleanup(); a.ctx.hud.setMission(''); a.deps.setWaypoint(null); return; }
    this.t += dt;
    if (this.state === 'countdown') {
      this.boat!.speed = 0;
      a.ctx.hud.setMission(t('race.countdown', { s: Math.ceil(-this.t) }));
      if (this.t >= 0) { this.state = 'racing'; a.ctx.audio.bell(0.15); a.ctx.hud.notify(t('race.go'), 'good'); }
    }
    // soupeři
    const total = line.length;
    for (const r of this.rivals) {
      if (this.state === 'racing' && r.done === null) {
        const lead = r.s - this.playerProgress();
        const rubber = lead > 60 ? 0.9 : lead < -60 ? 1.08 : 1;
        r.s += r.speed * rubber * dt;
        if (r.s >= total) { r.done = this.t; this.finishOrder.push(r.name); }
      }
      const s = Math.max(0, Math.min(total, r.s));
      const [x, z, h] = line.sample(s);
      const [x2, z2] = line.sample(Math.min(total, s + 1));
      const nx = -(z2 - z), nz = x2 - x, nl = Math.hypot(nx, nz) || 1;
      r.mesh.position.set(x + (nx / nl) * r.lane, this.level + Math.sin(performance.now() / 600 + r.lane) * 0.06, z + (nz / nl) * r.lane);
      r.mesh.rotation.y = h;
    }
    if (this.state !== 'racing') return;
    // bójky hráče
    const bp = this.boat!.pos;
    const cp = c[this.next];
    if (Math.hypot(bp.x - cp.x, bp.z - cp.z) < 22) {
      this.next++;
      a.ctx.audio.bell(0.06);
      if (this.next >= c.length) return this.finish();
      const n = this.next + 1;
      a.deps.setWaypoint({ x: c[this.next].x, z: c[this.next].z, keep: true, ownMission: true, get label() { return t('race.buoy', { n }); } });
    }
    const place = 1 + this.rivals.filter((r) => r.done !== null || r.s > this.playerProgress()).length;
    a.ctx.hud.setMission(t('race.status', { t: fmtNum(this.t, 1, 1), n: this.next + 1, total: c.length, place: placeLabel(place) }));
    void angleDiff;
  }

  /** ujetá vzdálenost hráče podél trasy (k porovnání se soupeři) */
  private playerProgress(): number {
    if (!this.line || !this.boat || !this.course) return 0;
    const before = this.next > 0 ? this.line.cum[this.next - 1] : 0;
    const pr = this.line.project(this.boat.pos.x, this.boat.pos.z);
    return Math.max(before, Math.min(pr.s, this.line.cum[Math.min(this.next, this.line.cum.length - 1)]));
  }

  private finish(): void {
    const a = this.a;
    this.state = 'finished';
    const place = this.finishOrder.length + 1;
    const rating = settleRating({ stars: Math.max(1, 6 - place), pay: PRIZES[place - 1] ?? 0, tip: 0 }, this.loss);
    a.deps.recordRace(rating);
    const prize = rating.pay;
    const rec = this.best === null || this.t < this.best;
    if (rec) this.best = this.t;
    a.deps.setWaypoint(null);
    a.ctx.hud.setMission(t('race.finishMission', { t: fmtNum(this.t, 1, 1), place: placeLabel(place) }));
    a.ctx.hud.notify(t('race.finish', { t: fmtNum(this.t, 1, 1), place: placeLabel(place) }) + (rec ? t('race.newRecord') : ''), 'good', 7000);
    if (prize) a.ctx.economy.earn(prize, t('race.prizeLog', { place: placeLabel(place) }));
    a.ctx.audio.chime();
  }
}
