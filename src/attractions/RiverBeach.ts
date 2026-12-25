// Žluté lázně (#1123): letní areál u Vltavy. Mobiliář jde do společné dávky mobiliáře (žádný další draw call),
// návštěvníci na lehátkách do sdíleného `game.people`. Mimo sezónu zůstávají jen pevné vybavení bez lehátek a slunečníků.
import type { GameCtx } from '../core/ctx';
import type { Seat, SeatWeather } from '../city/seatLogic';
import { seatKey } from '../city/seatLogic';
import type { SeatSource } from '../city/SeatedPeople';
import { FURN_DRAW_M, FURN_NEAR_M, footSegs, type MergeMesh, type MergeSource, type StreetFurniture } from '../city/StreetFurniture';
import { FURN, FURN_FOOT, furnitureMeshes, type FurnKind } from '../city/furnitureModels';
import { POST_HALF, netModel } from '../city/pitchModels';
import type { Seg } from '../world/Collision';
import { ColorGeo } from '../vehicles/colorGeo';
import { formatKc } from '../core/util';
import { t, type TKey } from '../i18n';
import {
  ALONG, BOOTH, BOOTH_HALF, CABINS, COURTS, FENCE_H, KIDS, KIOSKS, KIOSK_HALF, LOUNGERS, LOUNGER_SEAT, NET, PIER, PLAY, POOLS, SHOWERS, STAIRS,
  TABLES, TABLE_TENNIS, beachPoint, beachUv, inRiverBeach, loungerOccupancy, pierHeight, pierSteps, riverBeachSeason, stairHeight, stairSteps,
  type StairStep,
} from './riverBeachLogic';
import { cabinsModel, fenceModel, kioskModel, mergeMesh as mesh, pierModel, playTowerModel, poolModel, sandpitModel, swingModel } from './riverBeachModels';
import { stallGoods } from './holesovice';

interface BeachDeps {
  furniture: StreetFurniture;
  weather: () => SeatWeather;
  isOpen: () => boolean;
  hasTicket: () => boolean;
  onBuy: (key: TKey) => void;
}
/** pevný kus: hrubá a podrobná podoba podle vzdálenosti, `when` = jen v sezóně */
interface Prop { x: number; y: number; z: number; h: number; far: MergeMesh; near: MergeMesh; when?: 'season' | 'winter' }
interface Item { x: number; y: number; z: number; h: number }

const WOOD = '#b98d58', CLOTH = '#e9c23c', METAL = '#9aa3a6', CONCRETE = '#b3aea3';

/** Dřevěné lehátko: sedák, zvednuté opěradlo a čtyři nohy; hlava v −z, nohy k +z. */
function loungerModel(parasol: boolean, near: boolean): MergeMesh {
  const kit = new ColorGeo();
  kit.box(0.62, 0.05, 1.25, 0, LOUNGER_SEAT - 0.03, 0.36, CLOTH);
  kit.box(0.62, 0.05, 0.78, 0, LOUNGER_SEAT + 0.22, -0.55, CLOTH, 0.72);
  if (near) {
    for (const x of [-0.33, 0.33]) {
      kit.box(0.05, 0.07, 1.95, x, LOUNGER_SEAT - 0.06, 0, WOOD);
      for (const z of [-0.8, 0.8]) kit.box(0.05, LOUNGER_SEAT - 0.08, 0.05, x, (LOUNGER_SEAT - 0.08) / 2, z, WOOD);
    }
  }
  if (parasol) {
    kit.cyl(0.025, 2.3, near ? 6 : 3, 0.75, 1.15, -0.35, WOOD, 'y', 0.025, true);
    kit.cyl(1.25, 0.42, 8, 0.75, 2.28, -0.35, '#f1e7cb', 'y', 0.05, true);
    kit.cyl(1.25, 0.02, 8, 0.75, 2.07, -0.35, '#d9cdae');
  }
  return mesh(kit);
}

function showerModel(): MergeMesh {
  const kit = new ColorGeo();
  kit.box(1.1, 0.06, 1.1, 0, 0.05, 0.35, CONCRETE);
  kit.cyl(0.045, 2.25, 6, 0, 1.15, 0, METAL);
  kit.box(0.05, 0.05, 0.42, 0, 2.24, 0.2, METAL);
  kit.cyl(0.09, 0.05, 8, 0, 2.19, 0.4, METAL);
  kit.box(0.09, 0.05, 0.06, 0, 1.1, 0.06, '#c9543d');
  return mesh(kit);
}

/** Pokladna: žlutá dřevěná bouda s okénkem do +z; mimo provoz má spuštěnou roletu. */
function boothModel(open: boolean): MergeMesh {
  const kit = new ColorGeo(), [hx, hz, top] = BOOTH_HALF, wall = '#e3bb3f', trim = '#f5efdc';
  kit.box(hx * 2, 1.35, hz * 2, 0, 0.375, 0, wall);
  kit.box(hx * 2, 1.5, 0.1, 0, 1.75, -hz + 0.05, wall);
  for (const s of [-1, 1]) {
    kit.box(0.1, 1.5, hz * 2, s * (hx - 0.05), 1.75, 0, wall);
    kit.box(0.35, 1.5, 0.1, s * (hx - 0.175), 1.75, hz - 0.05, wall);
    kit.box(0.09, 2.8, 0.09, s * hx, 1.1, hz, trim);
  }
  kit.box(hx * 2 - 0.5, 0.06, 0.45, 0, 1.08, hz + 0.05, trim);
  if (open) kit.box(hx * 2 - 0.7, 0.05, 0.75, 0, 2.42, hz + 0.3, trim, 0.35);
  else kit.box(hx * 2 - 0.7, 1.4, 0.05, 0, 1.78, hz - 0.03, '#cfc4a4');
  kit.box(hx * 2 + 0.6, 0.12, hz * 2 + 0.6, 0, top, 0, '#8d5a3c', 0.06);
  return mesh(kit);
}

/** Schodiště do vody s bočními zídkami a zábradlím; souřadnice světa od horní hrany. */
function stairsModel(steps: readonly StairStep[], top: number, level: number): MergeMesh {
  const kit = new ColorGeo(), { dx, dz, half, tread } = STAIRS, ry = Math.atan2(dx, dz);
  for (const { s, y } of steps) {
    const c = s + tread / 2;
    kit.box(half * 2, 0.7, tread + 0.01, dx * c, y - top - 0.35, dz * c, CONCRETE, 0, ry);
  }
  const at = (s: number, side: number, y: number): [number, number, number] => [dx * s - dz * side, y, dz * s + dx * side];
  // Zábradlí končí kousek pod hladinou, aby se ho plavec mohl chytit.
  const wet = steps.findIndex(p => p.y < level - 0.4), last = steps[wet < 0 ? steps.length - 1 : wet];
  for (const side of [-half + 0.08, half - 0.08]) {
    const posts = [steps[0], steps[Math.floor(steps.indexOf(last) / 2)], last];
    posts.forEach((p, i) => {
      const s = p.s + tread / 2, y = p.y - top;
      kit.bar(at(s, side, y - 0.05), at(s, side, y + 0.95), 0.05, METAL);
      const next = posts[i + 1];
      if (next) kit.bar(at(s, side, y + 0.95), at(next.s + tread / 2, side, next.y - top + 0.95), 0.05, METAL);
    });
  }
  return mesh(kit);
}

export class RiverBeach implements MergeSource, SeatSource {
  dirty = true;
  private season = false;
  private open = false;
  private occupancy = 0;
  private checkT = 0;
  private inside = false;
  private readonly loungers: (Item & { parasol: boolean; seat: Seat; key: number })[];
  private readonly courts: (Item & { model: MergeMesh })[];
  private readonly showers: Item[];
  private readonly booth: Item;
  private readonly stairs: { y: number; model: MergeMesh };
  private readonly props: Prop[] = [];
  private readonly kiosks: Item[];
  private readonly models = {
    lounger: [false, true].map(near => [false, true].map(parasol => loungerModel(parasol, near))),
    booth: [false, true].map(boothModel), kiosk: [false, true].map(kioskModel), shower: showerModel(),
  };
  private rest: { item: Item; view: { firstPerson: boolean; distance: number; height: number; follow: boolean; pitch: number } } | null = null;

  constructor(private readonly ctx: GameCtx, private readonly deps: BeachDeps) {
    const { terrain, collision } = ctx;
    const ground = <T extends { x: number; z: number }>(p: T) => ({ ...p, y: terrain.heightAt(p.x, p.z) });
    this.loungers = LOUNGERS.map(p => ({
      ...ground(p), key: seatKey(p.x, p.z, 420),
      seat: { x: p.x - Math.sin(p.h) * 0.12, z: p.z - Math.cos(p.h) * 0.12, heading: p.h, top: LOUNGER_SEAT, pose: 'lie', dress: 'swim' },
    }));
    this.showers = SHOWERS.map(ground);
    this.booth = ground(BOOTH);
    this.kiosks = KIOSKS.map(ground);

    const segs: Seg[] = [];
    this.courts = COURTS.map(p => {
      const c = Math.cos(p.h), s = Math.sin(p.h);
      const at = (lx: number, lz: number) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
      const height = (lx: number, lz: number) => { const q = at(lx, lz); return terrain.heightAt(q.x, q.z); };
      const half = NET.width / 2, left = height(-half, 0), right = height(half, 0), y = (left + right) / 2;
      for (const [side, base] of [[-half, left], [half, right]] as const) {
        const q = at(side, 0);
        segs.push(...footSegs(q.x, q.z, p.h, POST_HALF, POST_HALF, base - 0.3, base + NET.height));
      }
      // Modré vymezovací pásky 16 × 8 m kopírují svah písku po čtyřech metrech.
      const kit = new ColorGeo();
      const line = (ax: number, az: number, bx: number, bz: number) => {
        const n = Math.round(Math.hypot(bx - ax, bz - az) / 4);
        const point = (i: number): [number, number, number] => {
          const lx = ax + (bx - ax) * i / n, lz = az + (bz - az) * i / n;
          return [lx, height(lx, lz) - y + 0.02, lz];
        };
        for (let i = 0; i < n; i++) kit.bar(point(i), point(i + 1), 0.05, '#2f62a8');
      };
      for (const e of [-1, 1]) { line(-4, e * 8, 4, e * 8); line(e * 4, -8, e * 4, 8); }
      const net = netModel(NET.width, NET.height, 1, right - left, 0), tape = mesh(kit);
      const join = (a: Float32Array, b: Float32Array) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
      return { ...p, y, model: { pos: join(net.pos, tape.pos), nrm: join(net.nrm, tape.nrm), col: join(net.col, tape.col), verts: net.verts + tape.verts } };
    });
    for (const p of this.showers) segs.push(...footSegs(p.x, p.z, p.h, 0.06, 0.06, p.y - 0.3, p.y + 2.2));
    const [hx, hz, top] = BOOTH_HALF, b = this.booth;
    segs.push(...footSegs(b.x, b.z, b.h, hx, hz, b.y - 0.4, b.y + top));
    this.furnish(segs);
    collision.addSegs('garden:river-beach', segs);

    const level = terrain.waterLevelNear(STAIRS.x + STAIRS.dx * 12, STAIRS.z + STAIRS.dz * 12);
    const topY = terrain.heightAt(STAIRS.x, STAIRS.z) + 0.05;
    const steps = stairSteps(topY, level, s => {
      const x = STAIRS.x + STAIRS.dx * s, z = STAIRS.z + STAIRS.dz * s;
      return terrain.water.pool(x, z) ? level - 2.5 : Math.max(...[-STAIRS.half, 0, STAIRS.half].map(k => terrain.heightAt(x - STAIRS.dz * k, z + STAIRS.dx * k)));
    });
    this.stairs = { y: topY, model: stairsModel(steps, topY, level) };
    collision.sportSurfaces.push((x, z) => stairHeight(steps, x, z));
    const deck = pierSteps(level, v => Math.max(...[-PIER.half, 0, PIER.half].map(d => { const p = beachPoint(PIER.u + d, v); return terrain.heightAt(p.x, p.z); })));
    const pier = pierModel(deck, deck[0].y);
    this.props.push({ ...beachPoint(PIER.u, PIER.v), y: deck[0].y, h: ALONG, near: pier, far: pier });
    collision.sportSurfaces.push((x, z) => pierHeight(deck, x, z));
    deps.furniture.addSource(this);
    ctx.time.onDay.push(() => this.setSeason());
    this.setSeason();
  }

  /** Stoly, dětský koutek, převlékárny a jejich kolize. */
  private furnish(segs: Seg[]): void {
    const { terrain } = this.ctx, height = (u: number, v: number) => { const p = beachPoint(u, v); return terrain.heightAt(p.x, p.z); };
    const place = (p: { x: number; z: number; h: number }, near: MergeMesh, far = near, when?: Prop['when']): Prop => {
      const prop = { x: p.x, z: p.z, h: p.h, y: terrain.heightAt(p.x, p.z), near, far, when };
      this.props.push(prop);
      return prop;
    };
    const block = (p: { x: number; z: number; h: number }, hx: number, hz: number, top: number) => {
      const y = terrain.heightAt(p.x, p.z);
      segs.push(...footSegs(p.x, p.z, p.h, hx, hz, y - 0.4, y + top));
    };
    const detail = furnitureMeshes(0), rough = furnitureMeshes(1);
    const furn = (kind: FurnKind, p: { x: number; z: number; h: number }, when?: Prop['when']) => {
      const i = FURN.indexOf(kind), [hx, hz, top] = FURN_FOOT[kind];
      place(p, detail[i], rough[i], when);
      if (!when) block(p, hx, hz, top);
    };
    for (const p of TABLES) { furn('picnic_table', p); furn('parasol', p, 'season'); }
    for (const p of TABLE_TENNIS) furn('table_tennis', p);
    for (const p of this.kiosks) block(p, KIOSK_HALF[0], KIOSK_HALF[1], KIOSK_HALF[2]);
    place(CABINS, cabinsModel());
    block(CABINS, CABINS.count * CABINS.width / 2, CABINS.depth / 2, CABINS.height);
    place(PLAY.tower, playTowerModel());
    block(PLAY.tower, 0.8, 0.8, 1.4);
    place(PLAY.swing, swingModel());
    place(PLAY.sandpit, sandpitModel());
    for (const pool of POOLS) {
      // horní hrana v úrovni nejvyššího rohu, na dolní straně vznikne nízká zídka
      const y = Math.max(...[-1, 1].flatMap(a => [-1, 1].map(b => height(pool.u + a * pool.hu, pool.v + b * pool.hv)))) + 0.06;
      const p = { ...beachPoint(pool.u, pool.v), h: ALONG };
      for (const when of ['season', 'winter'] as const) place(p, poolModel(pool, when === 'season'), undefined, when).y = y;
      this.ctx.collision.sportSurfaces.push((x, z) => {
        const [u, v] = beachUv(x, z);
        return Math.abs(u - pool.u) <= pool.hu && Math.abs(v - pool.v) <= pool.hv ? y : undefined;
      });
    }
    // plot kopíruje terén po sloupcích asi 2,5 m od sebe
    const { u0, u1, v0, v1, gate } = KIDS, o = beachPoint(u0, v0), base = height(u0, v0);
    const run = (au: number, av: number, bu: number, bv: number) => {
      const n = Math.max(1, Math.round(Math.hypot(bu - au, bv - av) / 2.5));
      const at = (i: number) => [au + (bu - au) * i / n, av + (bv - av) * i / n] as const;
      for (let i = 0; i < n; i++) {
        const [pu, pv] = at(i), [qu, qv] = at(i + 1), p = beachPoint((pu + qu) / 2, (pv + qv) / 2), y = height((pu + qu) / 2, (pv + qv) / 2);
        segs.push(...footSegs(p.x, p.z, ALONG, Math.abs(qu - pu) / 2 + 0.05, Math.abs(qv - pv) / 2 + 0.05, y - 0.6, y + FENCE_H));
      }
      return Array.from({ length: n + 1 }, (_, i) => { const [u, v] = at(i); return [u0 - u, height(u, v) - base, v - v0] as const; });
    };
    const runs = [run(u0, v0, u1, v0), run(u1, v0, u1, v1), run(u1, v1, gate[1], v1), run(gate[0], v1, u0, v1), run(u0, v1, u0, v0)];
    this.props.push({ ...o, y: base, h: ALONG, near: fenceModel(runs, true), far: fenceModel(runs, false) });
  }

  private buySnack(kiosk: Item): void {
    const { hud, economy, audio, player } = this.ctx;
    const here = () => this.open && this.ctx.canTravel && Math.hypot(player.pos.x - kiosk.x, player.pos.z - kiosk.z) < 5;
    if (!here()) return;
    hud.dialog(t('market.stall.snacks'), `<p>${t('market.offer.snacks')}</p>`, stallGoods('snacks', this.ctx.time.today.m).map(item => ({
      label: t('interior.item', { label: t(item.key), price: formatKc(item.price) }),
      action: () => {
        if (!here()) return;
        const label = t(item.key);
        if (!economy.spend(item.price, label)) { hud.notify(t('places.noMoney'), 'bad'); return; }
        audio.coin();
        hud.notify(t('interior.bought', { label, price: formatKc(item.price) }), 'good');
        this.deps.onBuy(item.key);
      },
    })));
  }

  get resting(): boolean { return this.rest !== null; }

  private setSeason(): void {
    const season = riverBeachSeason(this.ctx.time.today.m);
    if (season === this.season) return;
    this.season = season;
    this.dirty = true;
  }

  update(dt: number): void {
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 1;
      this.setSeason();
      const open = this.deps.isOpen();
      if (open !== this.open) { this.open = open; this.dirty = true; }
      this.occupancy = loungerOccupancy(this.ctx.time.today, this.ctx.time.hours, this.deps.weather());
    }
    if (this.rest) { this.updateRest(dt); return; }
    const { player } = this.ctx, p = player.pos;
    const inside = this.ctx.outdoors && player.mode === 'foot' && inRiverBeach(p.x, p.z);
    if (inside && !this.inside && this.open && !this.deps.hasTicket()) this.ctx.hud.notify(t('beach.needTicket'), 'info', 6000);
    this.inside = inside;
    if (!inside || !this.season || !this.open || !this.ctx.canTravel || player.swimming) return;
    for (const k of this.kiosks) {
      const d = Math.hypot(k.x + Math.sin(k.h) * 2 - p.x, k.z + Math.cos(k.h) * 2 - p.z);
      if (d < 2) this.ctx.offerInteraction({ key: 'KeyE', dist: d, label: t('market.stall.snacks'), action: () => this.buySnack(k) });
    }
    let best: Item | null = null, dist = 1.5;
    for (const l of this.loungers) {
      const d = Math.hypot(l.x - p.x, l.z - p.z);
      if (d < dist && !this.taken(l)) { best = l; dist = d; }
    }
    const item = best;
    if (item) this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('beach.lounger'), action: () => this.lieDown(item) });
  }

  /** Sedí na lehátku někdo? Postavy vznikají ze stejných míst, stačí se podívat do seznamu sedících. */
  occupied: (key: number) => boolean = () => false;
  private taken(l: { key: number }): boolean { return this.occupied(l.key); }

  private lieDown(item: Item): void {
    const { player, rig, hud } = this.ctx;
    if (this.rest || !this.ctx.canTravel || !this.open) return;
    if (!this.deps.hasTicket()) { hud.notify(t('beach.needTicket'), 'bad'); return; }
    this.rest = { item, view: { firstPerson: rig.firstPerson, distance: rig.targetDistance, height: rig.height, follow: rig.follow, pitch: rig.pitch } };
    player.mode = 'cutscene';
    player.vel.set(0, 0, 0);
    player.speed = 0;
    // Póza 'lounge' má počátek na sedáku jako 'sit'.
    player.pos.set(item.x - Math.sin(item.h) * 0.12, item.y + LOUNGER_SEAT, item.z - Math.cos(item.h) * 0.12);
    player.heading = item.h;
    player.avatar.animate(1, 0, 'lounge');
    player.sync();
    rig.firstPerson = false;
    rig.setMode(4.5, 1.3, false);
    rig.yaw = item.h;
    rig.pitch = 0.12;
    rig.target.copy(player.pos);
    rig.snap();
    hud.notify(t('beach.resting'), 'good', 5000);
  }

  private updateRest(dt: number): void {
    const { player } = this.ctx;
    if (player.mode !== 'cutscene') { this.rest = null; return; }
    player.avatar.animate(dt, 0, 'lounge');
    this.ctx.offerInteraction({ key: 'KeyE', dist: -1, label: t('beach.standUp'), action: () => this.standUp() });
    if (!this.open) { this.ctx.hud.notify(t('beach.closing'), 'info', 6000); this.standUp(); }
  }

  private standUp(): void {
    const rest = this.rest;
    if (!rest) return;
    this.rest = null;
    const { player, rig } = this.ctx, { item, view } = rest;
    player.mode = 'foot';
    player.spawn(item.x + Math.sin(item.h) * 1.35, item.z + Math.cos(item.h) * 1.35, item.h);
    rig.firstPerson = view.firstPerson;
    rig.setMode(view.distance, view.height, view.follow);
    rig.pitch = view.pitch;
    rig.target.copy(player.pos);
    rig.snap();
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const r = FURN_DRAW_M + margin;
    // Celý areál najednou: daleko od něj se nic neprochází.
    if (Math.hypot(cx - this.booth.x, cz - this.booth.z) > r + 160) return;
    const near = (p: { x: number; z: number }) => { const d = Math.hypot(p.x - cx, p.z - cz); return d <= r ? d : Infinity; };
    for (const c of this.courts) if (near(c) < Infinity) add(c.model, c.x, c.y, c.z, c.h);
    for (const s of this.showers) if (near(s) < Infinity) add(this.models.shower, s.x, s.y, s.z, s.h);
    if (near(this.booth) < Infinity) add(this.models.booth[+this.open], this.booth.x, this.booth.y, this.booth.z, this.booth.h);
    for (const k of this.kiosks) if (near(k) < Infinity) add(this.models.kiosk[+this.open], k.x, k.y, k.z, k.h);
    for (const p of this.props) {
      if (p.when && (p.when === 'season') !== this.season) continue;
      const d = near(p);
      if (d < Infinity) add(d < FURN_NEAR_M * 1.5 ? p.near : p.far, p.x, p.y, p.z, p.h);
    }
    if (near(STAIRS) < Infinity) add(this.stairs.model, STAIRS.x, this.stairs.y, STAIRS.z, 0);
    if (!this.season) return;
    for (const l of this.loungers) {
      const d = near(l);
      if (d < Infinity) add(this.models.lounger[+(d < FURN_NEAR_M)][+l.parasol], l.x, l.y, l.z, l.h);
    }
  }

  forEachSeat(x: number, z: number, r: number, cb: (seat: Seat, key: number, y: number, p: number) => void): void {
    if (!this.season || !this.occupancy || Math.hypot(x - this.booth.x, z - this.booth.z) > r + 130) return;
    for (const l of this.loungers) {
      if (this.rest?.item === l || Math.hypot(x - l.x, z - l.z) > r + 1) continue;
      cb(l.seat, l.key, l.y, this.occupancy);
    }
  }
}
