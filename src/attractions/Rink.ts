import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { RINK_SITES } from './rinkSites';
import { RINK_SEASON, rinkFrozen, rinkInSeason, rinkOpen, rinkSessions, iceWear, kidsOnIce, skaterCount, spectatorCount, type RinkId } from './rinkSchedule';
import { boothLight, rinkLights, RINK_LIGHT_H, rinkModel, rinkWalls, skateFrameGeometry, RINK_GATE, RINK_RAMP } from './rinkModel';
import { createIce, type RinkIce } from './rinkIce';
import { laneBank, laneLength, lanePoint, LANE_SWAY, MAX_FRAMES, PAIR_GAP, rinkLanes, skaterSlots, spectatorSpots, type RinkLane, type SkaterSlot, type SpectatorSpot } from './rinkCrowd';
import { applyLampLight } from '../world/lampLight';
import { temporarySiteAt } from '../world/temporarySites';
import type { MergeSource, MergeMesh } from '../city/StreetFurniture';
import { generatePerson, type DressWeather, type PersonLook } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { handHoldOffset } from '../people/archetypes';
import { PART, STATE } from '../people/rig';
import { hhmm } from './calendar';
import { clamp, formatKc, hash01 } from '../core/util';
import { t } from '../i18n';

const DRAW_M = 100, BUILD_M = 125, RELEASE_M = 150;
/** lidé na ledě a u mantinelu; od středu plochy, na Letné je k rohu 24 m */
const PEOPLE_M = 80, MAX_VIEW_H = 90;
const PASS_S = 2 * 3600;
const _m = new THREE.Matrix4();

/** boty bruslí: černé, bílé a šedé */
const BOOTS = [0x1b1c1f, 0xe9e9e6, 0x1b1c1f, 0x3a4350, 0xe9e9e6];
interface Skater extends SkaterSlot { id: number; look: PersonLook; /** druhý z dvojice stojí o tolik vpředu (m) */ ahead: number; /** odstup od dráhy kvůli hráči (m) */ dodge: number }
interface Spectator extends SpectatorSpot { id: number }

export class Rink implements MergeSource {
  dirty = false;
  until = -1;
  private wasOn = false;
  private model: MergeMesh | null = null;
  private height = 0;
  private rampY = 0;
  private skaters: Skater[] = [];
  private spectators: Spectator[] = [];
  /** místa diváků ověřená proti kolizi a terénu; null = ještě se neověřila */
  private spots: SpectatorSpot[] | null = null;
  private kids = true;
  /** ujetá doba (s); poloha v dráze se počítá z ní, dvě postavy se proto nerozejdou ani po hodinách */
  private clock = 0;
  private lanes: RinkLane[];
  private ice: RinkIce;
  private frames: THREE.InstancedMesh;
  /** rozsvícená svítidla nad ledem a pultem (v noci je zapíná pouliční osvětlení); null = zavřeno */
  onLights: ((lamps: { x: number; y: number; z: number; head: number; power: number; warm: boolean }[] | null) => void) | null = null;
  private lit = false;
  /** led se postavil nebo zmizel */
  onChange: (() => void) | null = null;
  private site;
  private c: number;
  private s: number;
  private w: number;
  private l: number;
  readonly booth: { x: number; z: number };

  constructor(private a: Attractions, readonly id: RinkId) {
    this.site = RINK_SITES[id];
    this.c = Math.cos(this.site.heading);
    this.s = Math.sin(this.site.heading);
    this.w = this.site.width / 2;
    this.l = this.site.length / 2;
    this.booth = this.world(-this.w - 2.45, 2.8);
    this.lanes = rinkLanes(this.w);
    // Led i hrazdičky vznikají hned a skryté, aby se jejich shadery připravily při načítání.
    this.ice = createIce(this.w, this.l, `rink-ice-${id}`);
    this.ice.mesh.rotation.y = this.site.heading;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
    applyLampLight(mat, 'object');
    this.frames = new THREE.InstancedMesh(skateFrameGeometry(), mat, MAX_FRAMES);
    this.frames.name = `rink-frames-${id}`;
    this.frames.count = 0;
    this.frames.frustumCulled = this.frames.visible = false;
    a.ctx.scene.add(this.ice.mesh, this.frames);
  }

  get title(): string { return t(this.site.title); }
  get season(): boolean { return rinkInSeason(this.id, this.a.day); }
  get open(): boolean { return rinkOpen(this.id, this.a.day, this.a.hour, this.a.deps.dress?.()?.temp ?? 0); }
  get built(): boolean { return this.model !== null; }
  get center(): { x: number; z: number } { return this.site.center; }
  get skaterN(): number { return this.skaters.length; }
  get spectatorN(): number { return this.spectators.length; }
  get frameN(): number { return this.frames.count; }
  get hasEntry(): boolean {
    const now = this.a.ctx.time.abs;
    return this.until > now && now >= this.until - PASS_S;
  }

  private world(x: number, z: number): { x: number; z: number } {
    return { x: this.center.x + x * this.c + z * this.s, z: this.center.z - x * this.s + z * this.c };
  }

  floorAt(x: number, z: number): number | undefined {
    if (!this.built) return;
    const dx = x - this.center.x, dz = z - this.center.z;
    if (Math.abs(dx) > 25 || Math.abs(dz) > 25) return;
    const u = dx * this.c - dz * this.s, v = dx * this.s + dz * this.c;
    if (Math.abs(u) <= this.w + 1e-6 && Math.abs(v) <= this.l + 1e-6) return this.height;
    if (u < -this.w && u >= -this.w - RINK_RAMP && Math.abs(v) <= RINK_GATE) {
      return this.height + this.rampY * (-this.w - u) / RINK_RAMP;
    }
  }

  /** kudy v sezóně nevedou trasy chodců: led, mantinel, nájezd a pokladna i s místem pro diváky */
  blocks(x: number, z: number): boolean {
    return this.season && !!temporarySiteAt(x, z, 0, (kind) => kind === 'rink')?.name.startsWith(`rink-${this.id}`);
  }

  private inside(x: number, z: number): boolean {
    const dx = x - this.center.x, dz = z - this.center.z;
    return Math.abs(dx * this.c - dz * this.s) < this.w && Math.abs(dx * this.s + dz * this.c) < this.l;
  }

  private build(): void {
    const { terrain, collision } = this.a.ctx;
    const ground = (x: number, z: number) => { const p = this.world(x, z); return terrain.heightAt(p.x, p.z); };
    let top = -Infinity, bottom = Infinity;
    // Rovný led nad podkladem. Vzorky po max. 2 m pokryjí i hrany DMR a sklon náměstí.
    const nx = Math.ceil(this.w), nz = Math.ceil(this.l);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const y = ground(this.w * (2 * i / nx - 1), this.l * (2 * j / nz - 1));
      top = Math.max(top, y); bottom = Math.min(bottom, y);
    }
    // Nad pruhy přechodu: leží 7,5 cm nad terénem a shader silnic je opticky zvedá o dalších 5,5 cm.
    const y = this.height = top + 0.15;
    const bx = -this.w - 4.1, bz = 2.8, by = ground(bx, bz);
    this.rampY = Math.min(0, ground(-this.w - RINK_RAMP, 0) + 0.04 - y);
    this.model = rinkModel(this.w, this.l, this.site.accent, y - bottom + 0.09, this.rampY, by - y);
    collision.addSegs(`rink:${this.id}`, rinkWalls(this.site, y, bottom, by));
    this.ice.mesh.position.set(this.center.x, y, this.center.z);
    this.ice.mesh.updateMatrixWorld();
    this.spots = null;
    this.dirty = true;
    this.onChange?.();
  }

  collect(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]): void {
    const { x, z } = this.center;
    if (this.model && Math.hypot(x - cx, z - cz) <= DRAW_M + margin) add(this.model, x, this.height, z, this.site.heading);
  }

  hoursText(): string {
    const hours = rinkSessions(this.id, this.a.day);
    if (!hours.length) return t('rink.offSeason');
    const slots = hours.map((h) => `${hhmm(h.open)}–${hhmm(h.close)}`).join(', ');
    return t('rink.openToday', { hours: slots }) + ' ' + (
      !rinkFrozen(this.a.deps.dress?.()?.temp ?? 0) ? t('rink.thaw')
        : t(this.open ? 'attr.open' : 'attr.closed')
    );
  }

  private atDesk(): boolean {
    const { canTravel, player } = this.a.ctx, p = player.pos;
    return canTravel && this.built && Math.hypot(p.x - this.booth.x, p.z - this.booth.z) < 3.2
      && Math.abs(p.y - this.height) < 2;
  }

  buy(): void {
    const { ctx } = this.a, { entry, rental } = RINK_SEASON[this.id], total = entry + rental;
    const opts = this.open && this.atDesk() && !this.hasEntry ? [{ label: t('rink.buy', { price: formatKc(total) }), action: () => {
      // Dialog mohl zůstat otevřený přes přestávku, oblevu nebo přesun.
      if (!this.open || !this.atDesk() || this.hasEntry) return;
      if (!ctx.economy.spend(total, this.title)) { ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
      this.until = ctx.time.abs + PASS_S;
      ctx.audio.coin();
      ctx.hud.notify(t('rink.skatesOn'), 'good', 6000);
    } }] : [];
    ctx.hud.dialog(this.title, `<p>${this.hoursText()}</p><p>${t('rink.prices', { price: formatKc(entry), skates: formatKc(rental) })}</p>${this.hasEntry ? `<p>${t('rink.paid')}</p>` : ''}`, opts);
  }

  /** Volá se před fyzikou hráče i při přechodu mezi exteriérem a interiérem. */
  skating(): boolean {
    const { ctx } = this.a, p = ctx.player.pos;
    const onIce = this.built && this.season && ctx.canTravel && Math.abs(p.y - this.height) < 0.45 && this.inside(p.x, p.z);
    const on = onIce && this.hasEntry && this.open;
    if (this.wasOn && onIce && !this.hasEntry) ctx.hud.notify(t('rink.expired'), 'info');
    this.wasOn = on;
    return on;
  }

  /** kreslí se ledová plocha, která v Ultra zrcadlí? */
  get iceVisible(): boolean { return this.ice.mesh.visible; }

  update(dt: number): void {
    const { ctx } = this.a, p = ctx.player.pos, cam = ctx.camera.position;
    const dist = Math.hypot(cam.x - this.center.x, cam.z - this.center.z);
    const nearby = dist < BUILD_M && cam.y - ctx.terrain.heightAt(cam.x, cam.z) < 70;
    const season = this.season;
    if (!this.model && nearby && season && this.a.ready(this.center.x, this.center.z, 45)) this.build();
    if (this.model && (!season || dist > RELEASE_M)) {
      this.model = null;
      ctx.collision.removeTile(`rink:${this.id}`);
      this.dirty = true;
      if (!season) this.onChange?.();
    }
    this.ice.mesh.visible = this.built && dist < DRAW_M + 10 && cam.y - this.height < MAX_VIEW_H;
    if (this.ice.mesh.visible) this.ice.wear.value = iceWear(rinkSessions(this.id, this.a.day), this.a.hour);
    this.updatePeople(dt, this.built && dist < PEOPLE_M);
    const lit = this.built && this.open;
    if (lit !== this.lit) {
      this.lit = lit;
      const booth = boothLight(this.w), by = ctx.terrain.heightAt(this.booth.x, this.booth.z);
      this.onLights?.(lit ? [
        ...rinkLights(this.w, this.l).map(({ u, v }) => ({ ...this.world(u, v), y: this.height, head: RINK_LIGHT_H - 0.05, power: 0.267, warm: false })),
        { ...this.world(booth.u, booth.v), y: by, head: 2.3, power: 0.824, warm: true },
      ] : null);
    }
    const { rental, entry } = RINK_SEASON[this.id];
    if (this.atDesk()) ctx.offerInteraction({
      key: 'KeyE', label: t('rink.desk', { name: this.title, price: formatKc(entry + rental) }),
      dist: Math.hypot(p.x - this.booth.x, p.z - this.booth.z), action: () => this.buy(),
    });
  }

  private updatePeople(dt: number, near: boolean): void {
    const people = this.a.deps.people;
    if (!people) return;
    const w = near ? this.a.deps.dress?.() : null, dress = w ?? { temp: 0 };
    const n = near && this.open ? skaterCount(this.id, this.a.hour, w?.rain ?? 0, w?.snow ?? 0) : 0;
    const kids = kidsOnIce(this.a.hour);
    if (kids !== this.kids) { this.clear(people); this.kids = kids; }
    while (this.skaters.length > n) people.remove(this.skaters.pop()!.id);
    if (this.skaters.length < n) for (const [i, slot] of skaterSlots(this.w, n, kids).entries()) {
      if (i < this.skaters.length) continue;
      const look = generatePerson(1029 + i * 31, dress, slot.kind);
      look.palette[PART.SHOES] = BOOTS[i % BOOTS.length]; look.palette[PART.SOLE] = 0xc9cfd4;
      const id = people.add(look, this.center.x, this.height, this.center.z, 0, STATE.SKATE), k: Skater = { ...slot, id, look, ahead: 0, dodge: 0 };
      if (slot.frame) people.setPush(id);
      const mate = slot.pair ? this.skaters[i - 1] : undefined;
      if (mate) {
        // druhý jede po levici prvního tak, aby se dlaně potkaly
        const hand = handHoldOffset(mate.look, look, 'left');
        k.inner = hand.x; k.ahead = hand.z;
        people.holdHands(mate.id, id, 'left');
      }
      this.skaters.push(k);
    }
    this.updateSpectators(people, n ? spectatorCount(n) : 0, dress);
    if (n) this.clock += dt;
    this.moveSkaters(people, dt);
  }

  private clear(people: PeopleRenderer): void {
    for (const { id } of [...this.skaters, ...this.spectators]) people.remove(id);
    this.skaters.length = this.spectators.length = 0;
  }

  private moveSkaters(people: PeopleRenderer, dt: number): void {
    const player = this.a.ctx.player.pos, onIce = this.inside(player.x, player.z) && Math.abs(player.y - this.height) < 1;
    const dx = player.x - this.center.x, dz = player.z - this.center.z;
    const pu = dx * this.c - dz * this.s, pv = dx * this.s + dz * this.c;
    let frames = 0;
    for (const [i, k] of this.skaters.entries()) {
      const lane = this.lanes[k.lane], run = lane.speed * this.clock, partner = k.pair ? this.skaters[i - 1] : this.skaters[i + 1]?.pair ? k : null;
      const s = k.at * laneLength(this.w, this.l, lane.r) + run;
      const here = lanePoint(this.w, this.l, lane.r, s);
      // Hráče objedou po straně, na které už jsou; u mantinelu zbývá jen vnitřní.
      let want = 0;
      if (onIce) {
        const out = [Math.cos(here.heading), -Math.sin(here.heading)];
        const along = (pu - here.u) * Math.sin(here.heading) + (pv - here.v) * Math.cos(here.heading);
        const across = (pu - here.u) * out[0] + (pv - here.v) * out[1] - (partner ? PAIR_GAP / 2 : k.inner), wide = partner ? 1.1 + PAIR_GAP / 2 : 1.1;
        const close = clamp(1 - (Math.abs(along) - 1) / 2.5, 0, 1);
        if (close > 0 && Math.abs(across) < wide) want = (across >= 0 ? across - wide : across + wide) * close;
      }
      k.dodge += (want - k.dodge) * Math.min(1, dt * 5);
      // Místní osa napříč míří doleva od směru jízdy; mantinel je při jízdě proti směru hodin vpravo. Dvojice má
      // společný rytmus a kratší odraz, aby si nejela přes brusle. Skluz vede šikmo na stranu nohy, na které se bruslař veze.
      const n = k.pair ? i - 1 : i, rate = k.frame ? 4.6 : k.lane === 0 ? 4.2 : 0.85 + 0.15 * hash01(n * 13 + 5), phase = run * rate + n * 2.1;
      const skill = k.frame ? 0 : k.lane === 0 ? 0.12 + 0.2 * hash01(n * 7) : k.lane === 1 ? 0.7 : partner ? 0.45 : 1, wave = k.lane === 0 ? 0.03 : LANE_SWAY;
      const sway = k.inner + wave * Math.sin(phase - 0.3) + clamp(k.dodge, -1.5, 1.5);
      const u = clamp(here.u + Math.cos(here.heading) * sway + Math.sin(here.heading) * k.ahead, -this.w + 0.5, this.w - 0.5);
      const v = clamp(here.v - Math.sin(here.heading) * sway + Math.cos(here.heading) * k.ahead, -this.l + 0.5, this.l - 0.5);
      const p = this.world(u, v), turn = here.heading + this.site.heading;
      const h = turn + (partner ? 0 : Math.atan(wave * rate * Math.cos(phase - 0.3)));
      people.setBank(k.id, laneBank(this.w, this.l, lane.r, s, lane.speed));
      people.setTransform(k.id, p.x, this.height, p.z, h);
      people.setGait(k.id, phase, skill);
      if (k.frame && frames < MAX_FRAMES) {
        const ahead = 0.4;
        _m.makeRotationY(h).setPosition(p.x + Math.sin(h) * ahead, this.height, p.z + Math.cos(h) * ahead);
        this.frames.setMatrixAt(frames++, _m);
      }
    }
    this.frames.count = frames;
    this.frames.visible = frames > 0;
    if (frames) this.frames.instanceMatrix.needsUpdate = true;
  }

  /** místa u mantinelu, kde se dá stát a je přes něj vidět; na svahu bývá spodní strana příliš nízko */
  private findSpots(): SpectatorSpot[] {
    const { collision } = this.a.ctx, all = spectatorSpots(this.w, this.l);
    const free = all.map((q) => {
      const p = this.world(q.u, q.v), g = collision.groundAt(p.x, p.z);
      return !g.water && this.height - g.y < 0.6 && g.y - this.height < 1 && !collision.resolve(p.x, p.z, 0.28, g.y, 1.8).hit;
    });
    return all.filter((q, i) => free[i] && free[i ^ 1]);
  }

  private updateSpectators(people: PeopleRenderer, want: number, dress: DressWeather): void {
    if (want && !this.spots) this.spots = this.findSpots();
    const n = Math.min(want, this.spots?.length ?? 0);
    while (this.spectators.length > n) people.remove(this.spectators.pop()!.id);
    while (this.spectators.length < n) {
      const i = this.spectators.length, spot = this.spots![i], p = this.world(spot.u, spot.v);
      const look = generatePerson(4177 + i * 53, dress, this.kids ? spot.kind : 'adult');
      const id = people.add(look, p.x, this.a.ctx.collision.groundAt(p.x, p.z).y, p.z, spot.heading + this.site.heading, STATE.STAND);
      this.spectators.push({ ...spot, id });
    }
    // Každých pár sekund jiná činnost: rozhovor ve dvojici, mávání na bruslaře, potlesk.
    for (const [i, s] of this.spectators.entries()) {
      const talking = s.pair % 3 === 0 && this.spectators.some((o) => o.pair === s.pair && o.second !== s.second);
      const turn = Math.floor(this.clock / (talking ? 5 : 7) + (talking ? s.pair : i) * 0.37), roll = hash01(turn * 19 + i * 7);
      people.setState(s.id, talking ? ((turn % 2 === 0) === s.second ? STATE.TALK : STATE.LISTEN)
        : roll < 0.12 ? STATE.WAVE : roll < 0.2 ? STATE.CLAP : roll < 0.6 ? STATE.WAIT : STATE.STAND);
    }
  }
}
