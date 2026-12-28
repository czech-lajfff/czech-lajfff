import { newYearZone } from '../attractions/newYearZone';
import { Matrix4, Vector3, type Object3D } from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { FURN_KINDS } from '../data/worldCodec.mjs';
import { lodScale } from '../world/viewLod';
import { ultraPeople } from '../people/ultra/ultraFlag';
import { DOG_REACH, dogSpots, type AnimalSpot } from './animalShade';
import { DogBatch } from './dogBatch';
import { dogCoat } from './dogCoats';
import { DogPose, dogHeight, dogStride, stepDogMotion } from './dogPose';
import { DOG_BONES, dogForm } from './dogRig';
import type { NearDog, UltraDogs } from './ultraDogs';
import { groundHolds, groundNear, projectOnPolyline } from './pedLogic';
import { leashDip, leashRing } from './dogLeash';
import { cleanupPose, inDogRun, PICK_UP, stepDogRun, type Dog, type DogMark as Mark, type DogRun } from './dogLogic';
import type { Ped } from './Pedestrians';

type Point = { x: number; z: number };
/** `id` = chodec, který psa vede; pořadí v seznamu se mění */
type DogPosition = { x: number; y: number; z: number; id: number; /** vzdálenost otisků za sebou a velikost tlapky vůči střednímu psovi */ step: number; paw: number };
type Hand = { x: number; y: number; z: number };
const HEAD = DOG_BONES.indexOf('head');
/** nejvyšší rychlost při dobíhání páníčka a při otáčení (m/s, rad/s) */
const CATCH_UP = 3.2, TURN = 6;
/** krok k cíli nejvýš o `max` */
export function toward(d: Pick<Dog, 'x' | 'z'>, x: number, z: number, k: number, max: number) {
  // hodiny se můžou o zlomek ms vrátit; záporný krok na místě by dělil nulou
  if (!(k > 0 && max > 0)) return;
  const dx = (x - d.x) * k, dz = (z - d.z) * k, l = Math.hypot(dx, dz), f = l > max ? max / l : 1;
  d.x += dx * f; d.z += dz * f;
}
const BIN = FURN_KINDS.indexOf('waste_basket');
type RunZone = DogRun & { west: number; east: number; north: number; south: number };

export class Dogs {
  readonly batch = new DogBatch();
  /** Aktuální polohy viditelných psů pro únikovou reakci městské fauny. */
  readonly threats: DogPosition[] = [];
  /** měkké skvrny pod psy v tomto snímku */
  readonly spots: AnimalSpot[] = [];
  private matrix = new Matrix4();
  private threatCount = 0;
  private marks: Mark[] = [];
  private runs: RunZone[];
  private prints = 0;
  private lastX = 0;
  private lastZ = 0;
  private pose = new DogPose();
  private near: NearDog[] = [];
  private ultra: UltraDogs | null = null;
  private ultraLoading = false;
  private ultraWait = 0;
  /** ruka, ve které majitel drží vodítko (levá, pes jde po levici); null = postava se nekreslí */
  hand: ((p: Ped, out: Hand) => boolean) | null = null;
  /** přeloží shadery podrobných psů předem */
  prepare: ((o: Object3D) => Promise<unknown>) | null = null;
  constructor(
    private ctx: GameCtx,
    private lamps: (x: number, z: number) => Point[],
  ) {
    this.runs = (ctx.world.manifest?.dogPlaces?.parks ?? []).map((run) => {
      let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
      for (let i = 0; i < run.p.length; i += 2) {
        west = Math.min(west, run.p[i]); east = Math.max(east, run.p[i]);
        north = Math.min(north, run.p[i + 1]); south = Math.max(south, run.p[i + 1]);
      }
      return { ...run, west, east, north, south };
    });
    ctx.scene.add(this.batch.mesh);
  }

  /** Off-lead play is allowed only inside an OSM area; a point feature has no boundary. */
  private runAt(x: number, z: number) {
    return this.runs.find((run) => x >= run.west && x <= run.east && z >= run.north && z <= run.south && inDogRun(x, z, run));
  }

  /** Jen při další zastávce psa, nikoli každý snímek: skutečné stromy, lampy a koše z okolních dlaždic. */
  private interest(p: Ped, bin: boolean): Point | undefined {
    const range = bin ? 28 : 3;
    let best = bin ? range ** 2 : 2.8 ** 2,
      result: Point | undefined;
    const take = (x: number, z: number) => {
      const ds = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (ds < best && (!bin || projectOnPolyline(p.path.pts, p.path.cum, x, z).d < 1.8)) {
        best = ds;
        result = { x, z };
      }
    };
    for (const tile of this.ctx.world.tilesNear(p.x, p.z, range)) {
      if (bin) {
        const a = tile.data.furn;
        if (a) for (let i = 0; i < a.length; i += 4) if (a[i + 2] === BIN) take(a[i], a[i + 1]);
      } else {
        const a = tile.data.trees;
        for (let i = 0; i < a.length; i += 2) take(a[i], a[i + 1]);
      }
    }
    if (!bin) for (const l of this.lamps(p.x, p.z)) take(l.x, l.z);
    return result;
  }

  private mark(x: number, y: number, z: number, print: boolean) {
    if (this.marks.length >= 64) this.marks.shift();
    this.marks.push({ x, y, z, print, life: print ? 12 : 300 });
  }

  /** Majitel po psovi uklidí. Když ho něco vyruší nebo je už daleko, hromádka zůstane ležet. */
  private cleanUp(p: Ped, dt: number) {
    const d = p.dog!, mark = d.pickup;
    if (!mark) return;
    const lost = !this.marks.includes(mark) || Math.hypot(mark.x - p.x, mark.z - p.z) > 2.2;
    if (d.clean ? (lost && !d.clean.taken) || p.xing || p.fall || p.reaction || p.hazard?.active : lost) {
      d.clean = d.pickup = undefined;
      // vyrušený majitel se hned narovná; pád má vlastní fázi
      if (p.bending) { p.bending = false; if (!p.fall) p.posePhase = undefined; }
      return;
    }
    // čeká se jen na konec čenichání, započatý úklid běží každý snímek
    if ((!d.clean && d.sniff > dt) || p.xing) return;
    d.clean ??= { t: 0, x: mark.x, z: mark.z, taken: false };
    d.clean.t += dt;
    p.pause = Math.max(p.pause, dt + 0.1);
    // pes zatím počká na místě
    d.sniff = Math.max(d.sniff, dt + 0.02);
    const pose = cleanupPose(d.clean.t);
    if (pose.grab && !d.clean.taken) {
      this.marks.splice(this.marks.indexOf(mark), 1);
      d.clean.taken = d.bag = true;
    }
    if (pose.done) d.clean = d.pickup = undefined;
  }

  /** podrobná podoba jen v Ultra; při neúspěchu stažení zůstanou jednoduší psi a za půl minuty se zkusí znovu */
  private syncUltra(dt: number) {
    if (!ultraPeople()) { this.ultra?.dispose(); this.ultra = null; return; }
    if (this.ultra || this.ultraLoading || (this.ultraWait -= dt) > 0) return;
    this.ultraLoading = true;
    void import('./ultraDogs').then(async (m) => {
      const ultra = await m.UltraDogs.load();
      const sample = ultra.warm();
      try { await this.prepare?.(sample); } catch { /* přeloží se při prvním vykreslení */ }
      if (!ultraPeople()) { ultra.dispose(); return; }
      this.ultra = ultra; this.ctx.scene.add(ultra.group);
    }).catch((error: unknown) => { this.ultraWait = 30; console.warn('Podrobní psi se nenačetli', error); }).finally(() => { this.ultraLoading = false; });
  }

  private frame = 0;
  private readonly at: Hand = { x: 0, y: 0, z: 0 };
  private readonly palm: Hand = { x: 0, y: 0, z: 0 };
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  /** Pohyb za snímek, póza a vykreslení; `lead` = pes je na vodítku. Vrací výšku země pod psem. */
  private show(p: Ped, dt: number, x0: number, z0: number, far: boolean, lead: boolean): number {
    const d = p.dog!, form = dogForm(d.shape), m = d.motion, coat = dogCoat(d.shape, d.coat), flat = p.path.bridge || p.xing;
    const c = Math.cos(d.h), s = Math.sin(d.h), ground = (x: number, z: number) => (flat ? p.y : this.ctx.collision.feetAt(x, z, p.y + 0.5));
    // zdálky stačí výška po popojití a rovné tlapky: obrubník pod psem tam není vidět
    const near = groundNear(d.x, d.z, this.ctx.camera.position), reach = form.bones[0][2];
    let y = d.y;
    if (flat || near || !groundHolds(d, d.x, d.z, this.frame + p.id)) { y = d.gy = ground(d.x, d.z); d.gx = d.x; d.gz = d.z; }
    // obrubník: přední a zadní tlapky stojí každé na svém
    const front = near ? Math.max(-0.2, Math.min(0.2, ground(d.x + s * reach, d.z + c * reach) - y)) : 0, back = near ? Math.max(-0.2, Math.min(0.2, ground(d.x - s * reach * 1.4, d.z - c * reach * 1.4) - y)) : 0, k = 1 - Math.exp(-14 * dt);
    m.front += (front - m.front) * k; m.back += (back - m.back) * k;
    stepDogMotion(m, d.shape, Math.hypot(d.x - x0, d.z - z0), dt, d.sniff > 0 && !d.petted, d.sits && !d.play, !!d.play || !!d.petted);
    this.pose.solve(form, m);
    const { batch, ultra } = this, covered = ultra?.pose(d, d.x, y, d.z, d.h, this.pose) ?? false, detailed = ultra?.detailed(d) ?? false;
    if (!covered) {
      const parts = batch.mesh.count;
      batch.animal(d.x, y, d.z, d.h, form, this.pose, coat, d.shape, far);
      // Podrobný pes (`covered`) skvrnu nemá: je jen v Ultra, kde jsou skvrny vypnuté a kontakt dělá stín a zastínění koutů.
      const cam = this.ctx.camera.position;
      if (Math.hypot(d.x - cam.x, y - cam.y, d.z - cam.z) < DOG_REACH) dogSpots(batch.mesh, parts, this.matrix, d.x, y, d.z, d.h, this.spots);
    }
    if (!lead || p.draw?.gone) return y; // majitel se rozplynul těsně u kamery
    const { at, from, to } = this, w = { x: Math.cos(p.h), z: -Math.sin(p.h) };
    if (this.hand?.(p, at)) from.set(at.x, at.y, at.z); else from.set(p.x + 0.27 * w.x, p.y + p.look.height * 0.48, p.z + 0.27 * w.z);
    // ruka v soustavě psa: podle ní se natočí kroužek obojku i průvěs
    const { palm } = this, hx = from.x - d.x, hz = from.z - d.z;
    palm.x = c * hx - s * hz; palm.y = from.y - y; palm.z = s * hx + c * hz;
    leashRing(form, this.pose, palm, at);
    const sag = leashDip(form, this.pose, palm, at);
    to.set(d.x + c * at.x + s * at.z, y + at.y, d.z - s * at.x + c * at.z);
    if (detailed) ultra!.leashes.add(from, to, sag);
    else batch.leash(from, to, sag);
    return y;
  }

  update(peds: readonly Ped[], dt: number, rain: number, temp: number) {
    dt = Math.max(0, dt);
    this.frame++;
    this.syncUltra(dt);
    const { camera, player } = this.ctx,
      pos = player.pos;
    const scale = lodScale(this.ctx.settings.drawDistance);
    this.threatCount = this.spots.length = 0;
    this.batch.begin();
    this.ultra?.leashes.begin();
    // I pes za hranou davu a starší stopy by v tomto pohledu zapnuli celou dávku.
    if (newYearZone(this.ctx.time, camera.position)) {
      this.threats.length = 0;
      this.batch.finish();
      this.ultra?.choose([], dt);
      this.ultra?.leashes.finish();
      return;
    }
    if (this.ultra) {
      this.near.length = 0;
      for (const { dog: d } of peds) if (d && Number.isFinite(d.x)) {
        const dist = Math.hypot(d.x - camera.position.x, d.y - camera.position.y, d.z - camera.position.z);
        if (dist < 20) this.near.push({ key: d, type: d.shape, coat: dogCoat(d.shape, d.coat), dist });
      }
      this.ultra.choose(this.near, dt);
    }
    let nearest: Ped | undefined,
      best = 2;
    for (const p of peds) {
      const d = p.dog;
      if (!d) continue;
      const distance = Math.hypot(p.x - camera.position.x, p.z - camera.position.z, p.y - camera.position.y);
      d.walkLeft -= dt * (rain > 0.2 || temp < 0 ? 2.5 : 1);
      if (distance > 42 * scale) {
        d.x = NaN;
        d.clean = undefined;
        continue;
      }
      const c = Math.cos(p.h),
        s = Math.sin(p.h);
      // u dění stojí pes těsně u nohou a kouká tam, kam jeho člověk
      const watching = !!p.gazeAt && Math.hypot(p.vx, p.vz) < 0.05,
        aside = watching ? 0.5 : 0.79,
        ahead = watching ? 0.12 : 0.64;
      const walkX = p.x + aside * c + ahead * s,
        walkZ = p.z - aside * s + ahead * c;
      // páníček bez platné polohy: pes snímek počká, jinak by výjimka v kolizích shodila celý snímek
      if (!Number.isFinite(walkX + walkZ)) continue;
      if (!Number.isFinite(d.x + d.z)) {
        d.x = walkX;
        d.z = walkZ;
        d.h = p.h;
      }
      const x0 = d.x, z0 = d.z;

      this.cleanUp(p, dt);
      const run = !d.bag && !d.pickup ? this.runAt(p.x, p.z) : undefined;
      if (run) {
        const motion = stepDogRun(d, p, run, dt);
        if (motion) {
          if (motion.holdOwner) p.pause = Math.max(p.pause, dt + 0.02);
          const y = d.y = this.show(p, dt, x0, z0, distance > 20 * scale, false);
          if (motion.ball) {
            const ground = this.ctx.collision.feetAt(motion.ball.x, motion.ball.z, y + 3);
            let ballY = ground + 0.075;
            if (motion.ball.mode === 'flight') {
              const t = motion.ball.progress ?? 0;
              ballY = p.y + 0.78 + (ground + 0.075 - (p.y + 0.78)) * t + Math.sin(Math.PI * t) * 1.15;
            } else if (motion.ball.mode === 'carried') {
              // v tlamě: těsně pod čenichem v aktuální póze
              const { at } = this, { nose, size } = dogForm(d.shape), sn = Math.sin(d.h), cn = Math.cos(d.h);
              this.pose.point(HEAD, [0, nose.at[1] - size.snout * 1.2, nose.at[2]], at);
              motion.ball.x = d.x + cn * at.x + sn * at.z; motion.ball.z = d.z - sn * at.x + cn * at.z; ballY = y + at.y;
            }
            this.batch.ball(motion.ball.x, ballY, motion.ball.z);
          }
          const dist = Math.hypot(d.x - pos.x, d.z - pos.z, y - pos.y);
          if (
            dist < best &&
            !p.xing &&
            this.ctx.collision.rayDistance(pos.x, pos.z, d.x, d.z, y + 0.45) + 0.05 >= Math.hypot(d.x - pos.x, d.z - pos.z)
          ) {
            best = dist;
            nearest = p;
          }
          continue;
        }
      }
      d.play = undefined;
      d.sniff = watching && !d.clean ? 0 : Math.max(0, d.sniff - dt);
      d.timer -= dt;
      if (d.timer <= 0 && !p.xing && !d.pickup && !watching) {
        d.timer = 5 + d.rnd() * 9;
        if (d.bag) {
          d.bin = this.interest(p, true);
          if (d.bin) {
            const dest = projectOnPolyline(p.path.pts, p.path.cum, d.bin.x, d.bin.z);
            p.dir = dest.s >= p.s ? 1 : -1;
          }
        }
        const target =
          this.interest(p, false) ?? peds.find((q) => q !== p && q.dog && Math.hypot(q.x - p.x, q.z - p.z) < 4);
        const dx = (target?.x ?? walkX) - p.x,
          dz = (target?.z ?? walkZ) - p.z;
        const f = Math.min(1, 1.35 / Math.max(0.01, Math.hypot(dx, dz)));
        d.targetX = p.x + dx * f;
        d.targetZ = p.z + dz * f;
        d.heading = Math.atan2(dx, dz);
        d.petted = false;
        d.sniff = 2.4;
        p.pause = Math.max(p.pause, d.sniff);
        if (++d.stops % 4 === 0 && !d.bag) {
          this.mark(d.x, p.y, d.z, false);
          if (d.rnd() < PICK_UP) d.pickup = this.marks[this.marks.length - 1];
        }
      }
      if (d.bin && Math.hypot(p.x - d.bin.x, p.z - d.bin.z) < 2.1) {
        d.bag = false;
        d.bin = undefined;
      }
      if (d.sniff && !p.xing && Number.isFinite(d.targetX + d.targetZ)) {
        toward(d, d.targetX, d.targetZ, Math.min(1, dt * 6), 1.4 * dt);
      } else {
        d.petted = false;
        const speed = Math.hypot(p.vx, p.vz);
        toward(d, walkX, walkZ, Math.min(1, dt * (watching ? 3 : 8)), Math.max(CATCH_UP, speed * 1.5) * dt);
        // cestou zpátky k páníčkovi kouká, kam běží
        const dx = walkX - d.x, dz = walkZ - d.z;
        d.heading = dx * dx + dz * dz > 0.15 ? Math.atan2(dx, dz) : p.h;
      }
      const turn = Math.atan2(Math.sin(d.heading - d.h), Math.cos(d.heading - d.h));
      d.h += Math.max(-TURN * dt, Math.min(TURN * dt, turn));
      const y = d.y = this.show(p, dt, x0, z0, distance > 20 * scale, true), size = dogHeight(dogForm(d.shape));
      const threat = this.threats[this.threatCount] ?? { x: 0, y: 0, z: 0, id: 0, step: 0.22, paw: 1 };
      threat.id = p.id;
      threat.x = d.x;
      threat.y = y + 0.35;
      threat.z = d.z;
      // zadní tlapka v chůzi došlapuje do otisku přední, takže stopy jdou po půl dvojkroku
      threat.step = dogStride(size, d.motion.v) / 2;
      threat.paw = 0.45 + size * 1.1;
      this.threats[this.threatCount++] = threat;
      const gone = p.draw?.gone; // majitel se rozplynul těsně u kamery
      if (d.bag && !gone) this.batch.part(p.x - 0.26 * c, p.y + 0.68, p.z + 0.26 * s, 0.085, 0.13, 0.085, p.h, 0x405e4c);
      const dist = Math.hypot(d.x - pos.x, d.z - pos.z, y - pos.y);
      if (
        dist < best &&
        !p.xing &&
        this.ctx.collision.rayDistance(pos.x, pos.z, d.x, d.z, y + 0.45) + 0.05 >= Math.hypot(d.x - pos.x, d.z - pos.z)
      ) {
        best = dist;
        nearest = p;
      }
    }
    this.threats.length = this.threatCount;
    if (nearest && this.ctx.canTravel && !this.ctx.input.uiOpen) {
      const p = nearest,
        d = p.dog!;
      this.ctx.offerInteraction({
        key: 'KeyE',
        dist: best,
        label: t('dog.pet'),
        action: () => {
          p.pause = d.sniff = 2;
          d.targetX = d.x;
          d.targetZ = d.z;
          d.petted = true;
          this.ctx.hud.notify(t('dog.name', { name: d.name }), 'info');
        },
      });
    }
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.life -= dt * (1 + rain * 20);
      if (m.life <= 0) {
        this.marks.splice(i, 1);
        continue;
      }
      if (Math.hypot(m.x - camera.position.x, m.y - camera.position.y, m.z - camera.position.z) > 22 * scale) continue;
      if (
        !m.print &&
        this.ctx.canTravel &&
        Math.hypot(pos.x - m.x, pos.z - m.z) < 0.29 &&
        Math.abs(pos.y - m.y) < 0.45
      ) {
        this.ctx.audio.squelch();
        this.ctx.hud.notify(t('dog.step'), 'info');
        this.marks.splice(i, 1);
        this.prints = 4;
        this.lastX = pos.x;
        this.lastZ = pos.z;
        continue;
      }
      this.batch.part(m.x, m.y + 0.016, m.z, 0.095, m.print ? 0.016 : 0.068, m.print ? 0.14 : 0.11, 0, 0x513824);
    }
    if (this.prints && this.ctx.canTravel) {
      const ds = Math.hypot(pos.x - this.lastX, pos.z - this.lastZ);
      if (ds > 3) this.prints = 0;
      else if (ds > 0.45) {
        this.mark(pos.x + 0.07 * (this.prints % 2 ? 1 : -1), pos.y, pos.z, true);
        this.prints--;
        this.lastX = pos.x;
        this.lastZ = pos.z;
      }
    }
    this.batch.finish();
    this.ultra?.leashes.finish();
  }
}
