import * as THREE from 'three';
import { logical, physical } from '../settings/bindings';
import type { GameCtx } from '../core/ctx';
import { clamp, hash01 } from '../core/util';
import { tileKey, tileOf, TILE_SIZE } from '../data/worldCodec.mjs';
import { speechLang, t } from '../i18n';
import { BODIES } from '../people/archetypes';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { JOINT, STATE } from '../people/rig';
import { inHusMonument } from '../world/landmarkRules';
import { temporarySiteAt } from '../world/temporarySites';
import type { MergeSource } from './StreetFurniture';
import { Snowballs, SNOWBALL_GRAVITY, type Snowball, type Thrower } from './Snowballs';
import { snowmanModel } from './snowmanModels';
import { snowballDensity, snowmanTier, snowSeason, winterCandidate, winterLawn, WINTER_COVER } from './winterParkLogic';
import type { Weather } from './Weather';

const FREEZE_R = 30, SNOWMAN_R = 120, NEAR_R = 42, PARTY_R = 78, PARTY_SPREAD = 2.7;
const MAX_MAN = 16, MAX_PARTIES = 2;
const THROW_TIME = 0.62, RELEASE = 0.55;
const V = () => new THREE.Vector3();

type Site = ReturnType<typeof winterCandidate> & { y: number; park: boolean };
interface Snowman { site: Site; tier: number }
interface Party { site: Site; people: PlacedPerson[]; next: number; turn: number; action: Toss | null; reply: PlacedPerson | null }
interface Toss { from: PlacedPerson; target: PlacedPerson | 'player'; time: number }

/** Sněhuláci se připojí k mobiliáři; samostatnou dávku mají jen právě letící koule a jejich rozpad. */
export class WinterPark implements MergeSource {
  dirty = false;
  readonly stats = { snowmen: 0, groups: 0, active: 0, playerThrows: 0, playerHits: 0, replies: 0, hits: 0 };
  private readonly newTiles = new Set<string>();
  private playing = false;
  private allowInput = false;
  private readonly cache = new Map<string, Site | null>();
  private readonly men = new Map<number, Snowman>();
  private readonly parties: Party[] = [];
  private readonly people: PeopleGroup;
  private readonly balls: Snowballs;
  private readonly start = V();
  private readonly target = V();
  private readonly direction = V();
  private scanIn = 0;
  private cooldown = 0;
  private time = 0;
  private center = { x: NaN, z: NaN };
  private readonly game: GameCtx;
  private readonly maxParties: number;

  constructor(game: GameCtx, private readonly weather: Weather, people: PeopleRenderer, fewerDraws: boolean) {
    this.game = game;
    this.maxParties = fewerDraws ? 1 : MAX_PARTIES;
    this.people = new PeopleGroup(people, () => ({ temp: weather.temp, snow: weather.p.snow, snowCover: weather.snowCover, month: game.time.today.m }));
    this.people.seasonal = true;
    this.balls = new Snowballs(game);
    const reset = () => { this.cache.clear(); this.scanIn = 0; };
    game.world.onTileLoaded.push((tile) => { this.newTiles.add(tile.key); reset(); });
    game.world.onTileUnloaded.push(reset);
  }

  get participants(): readonly PlacedPerson[] { return this.people.list; }
  get snowmen(): readonly Snowman[] { return [...this.men.values()].filter((m) => m.tier > 0); }

  private lawn(x: number, z: number, r: number): boolean | null {
    const { world, collision } = this.game;
    const home = world.tiles.get(tileKey(...tileOf(x, z)));
    if (!home || !home.data.areas.some((a) => a.k === 'park' || a.k === 'grass')) return null;
    const near = [home.data], widen = r + 15;
    for (let i = Math.floor((x - widen) / TILE_SIZE); i <= Math.floor((x + widen) / TILE_SIZE); i++) {
      for (let j = Math.floor((z - widen) / TILE_SIZE); j <= Math.floor((z + widen) / TILE_SIZE); j++) {
        const tile = world.tiles.get(tileKey(i, j));
        if (tile && tile !== home) near.push(tile.data);
      }
    }
    const kind = winterLawn(x, z, r, home.data, near);
    if (!kind || inHusMonument(x, z, r) || temporarySiteAt(x, z, r)) return null;
    const ground = collision.groundAt(x, z);
    if (ground.water || ground.bridge || Math.abs(ground.y - this.game.terrain.heightAt(x, z)) > 0.2) return null;
    // Voda je v globální masce, nikoli v seznamu ploch dlaždice. Ověřit i okolí postav.
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const edge = collision.groundAt(x + Math.cos(a) * r, z + Math.sin(a) * r);
      if (edge.water || edge.bridge) return null;
    }
    return kind === 'park';
  }

  private site(i: number, j: number, step: number, r: number): Site | null {
    const key = `${step}:${i}:${j}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    let site: Site | null = null;
    for (let a = 0; a < 3; a++) {
      const p = winterCandidate(i, j, step, a), { x, z } = p;
      const park = this.lawn(x, z, r);
      if (park === null) continue;
      const { terrain } = this.game, y = terrain.heightAt(x, z);
      const offsets = [[r, 0], [-r, 0], [0, r], [0, -r]];
      if (offsets.some(([dx, dz]) => Math.abs(terrain.heightAt(x + dx, z + dz) - y) > r * 0.26)) continue;
      site = { ...p, y, park };
      break;
    }
    this.cache.set(key, site);
    return site;
  }

  private *around(x: number, z: number, range: number, step: number, clearance: number) {
    for (let i = Math.floor((x - range) / step); i <= Math.floor((x + range) / step); i++) {
      for (let j = Math.floor((z - range) / step); j <= Math.floor((z + range) / step); j++) {
        const site = this.site(i, j, step, clearance);
        if (!site) continue;
        const d = Math.hypot(site.x - x, site.z - z);
        if (d <= range) yield { site, d };
      }
    }
  }

  private scan(cover: number, daylight: boolean): void {
    const { player, time } = this.game;
    const { x, z } = player.pos;
    const jump = !(Math.hypot(x - this.center.x, z - this.center.z) < 70);
    const previous = this.center;
    this.center = { x, z };
    const locked = (site: Site, d: number) => !jump && d < FREEZE_R && !this.newTiles.has(tileKey(...tileOf(site.x, site.z)));
    const alreadyNear = (site: Site, spread = 0) => Math.hypot(previous.x - site.x, previous.z - site.z) < FREEZE_R + spread;
    const t = time.today, day = Math.floor(Date.UTC(t.y, t.m - 1, t.d) / 86_400_000);
    if (cover >= 0.07 || this.men.size) {
      const season = snowSeason(cover, cover >= 0.07 ? this.weather.snowHistory(time.live) : []);
      const keep = new Set<number>();
      const spots = [...this.around(x, z, SNOWMAN_R + 18, 24, 0.95)].sort((a, b) => a.d - b.d);
      let count = 0;
      for (const { site, d } of spots) {
        const old = this.men.get(site.seed);
        // Zapamatujeme i prázdné místo. Nově načtená dlaždice se posoudí hned, jako lavičky.
        const same = old && old.site.x === site.x && old.site.z === site.z && old.site.y === site.y;
        const frozen = locked(site, d) && (same || alreadyNear(site));
        let tier = frozen ? (same ? old.tier : 0) : snowmanTier(season, site.seed, day, time.hours);
        if (tier && count >= MAX_MAN) tier = 0;
        if (tier) count++;
        keep.add(site.seed);
        if (old?.tier !== tier || (tier && !same)) this.dirty ||= !!(tier || old?.tier);
        this.men.set(site.seed, { site, tier });
      }
      for (const [seed, man] of this.men) if (!keep.has(seed)) {
        this.dirty ||= man.tier > 0;
        this.men.delete(seed);
      }
      // Mimo zimu nedržet kandidáty jen kvůli nulovým stupňům (rozmrzlý kus u hráče dočasně zůstane).
      if (!count && cover < 0.07) this.men.clear();
      this.stats.snowmen = count;
    }

    const weekend = t.wd === 0 || t.wd === 6, density = (park: boolean) => snowballDensity(cover, this.weather.temp, time.hours, weekend, daylight, park);
    const period = Math.floor(time.hours / 2);
    const present = (s: Site) => hash01(s.seed ^ Math.imul(day * 12 + period, 0x9e3779b1)) < density(s.park);
    for (let i = this.parties.length - 1; i >= 0; i--) {
      const p = this.parties[i], d = Math.hypot(x - p.site.x, z - p.site.z);
      const valid = !this.newTiles.size || this.lawn(p.site.x, p.site.z, 4) !== null;
      if (valid && (locked(p.site, d - PARTY_SPREAD) || (d <= PARTY_R + 12 && this.playing && present(p.site)))) continue;
      for (const member of p.people) this.people.remove(member);
      this.parties.splice(i, 1);
    }
    if (this.parties.length < this.maxParties && density(true) > 0) {
      const sites = [...this.around(x, z, PARTY_R, 40, 4.0)].sort((a, b) => a.d - b.d);
      for (const { site, d } of sites) {
        if (this.parties.length === this.maxParties) break;
        if ((locked(site, d - PARTY_SPREAD) && alreadyNear(site, PARTY_SPREAD)) || !present(site) || this.parties.some((p) => Math.hypot(p.site.x - site.x, p.site.z - site.z) < 24)) continue;
        if (this.snowmen.some((m) => Math.hypot(m.site.x - site.x, m.site.z - site.z) < 4.8)) continue;
        this.spawnParty(site);
      }
    }
    this.stats.groups = this.playing ? this.parties.length : 0;
    this.newTiles.clear();
    if (this.cache.size > 420) this.cache.clear();
  }

  private spawnParty(site: Site): void {
    const n = this.maxParties === 1 ? 2 : 3;
    const h = hash01(site.seed ^ 0x8723) * Math.PI * 2;
    const people = Array.from({ length: n }, (_, i) => {
      const a = h + i * (Math.PI * 2 / n), x = site.x + Math.sin(a) * PARTY_SPREAD, z = site.z + Math.cos(a) * PARTY_SPREAD;
      return this.people.spawn({ seed: site.seed ^ Math.imul(i + 1, 0x85ebca6b), x, z,
        y: this.game.terrain.heightAt(x, z), heading: a + Math.PI, kind: i === 0 ? 'adult' : 'child' });
    });
    this.parties.push({ site, people, next: this.time + 0.5 + hash01(site.seed) * 2, turn: 0, action: null, reply: null });
  }

  private collectModels(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3], shadow: boolean): void {
    const k = NEAR_R + margin / 2;
    for (const { site: s, tier } of this.men.values()) {
      if (!tier) continue;
      const d = Math.hypot(s.x - cx, s.z - cz);
      if ((d < k) !== shadow || d > SNOWMAN_R + margin / 2) continue;
      const shape = Math.floor(hash01(s.seed ^ 0x5442) * 3);
      const scarf = Math.floor(hash01(s.seed ^ 0xf0f0) * 4);
      add(snowmanModel(shape, scarf, tier, !shadow), s.x, s.y, s.z, hash01(s.seed ^ 0xae02) * 6.283185);
    }
  }

  collect(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]): void {
    this.collectModels(cx, cz, margin, add, true);
  }

  collectUnshadowed(cx: number, cz: number, margin: number, add: Parameters<MergeSource['collect']>[3]): void {
    this.collectModels(cx, cz, margin, add, false);
  }

  private canThrow(): boolean {
    const { player, canTravel, input } = this.game;
    return this.allowInput && this.playing && this.game.outdoors && canTravel && player.onGround && !player.swimming && !player.skating && !input.uiOpen;
  }

  private nearParty(): boolean {
    const { x, z } = this.game.player.pos;
    return this.parties.some((p) => Math.hypot(p.site.x - x, p.site.z - z) < 17);
  }

  get throwKey(): string {
    return physical(this.game.input.bindings, 'KeyJ');
  }

  get showPrompt(): boolean {
    const { input } = this.game;
    return !input.touchMode && this.canThrow() && this.nearParty() && logical(input.bindings, this.throwKey) === 'KeyJ';
  }

  update(dt: number, daylight: boolean, allowInput: boolean): void {
    const { camera, terrain, outdoors, player, input, time } = this.game;
    const cover = this.weather.winterCover(time.live);
    const winter = cover >= 0.07 || this.men.size || this.parties.length || this.balls.active;
    this.allowInput = allowInput;
    if (!outdoors || (winter && camera.position.y - terrain.heightAt(camera.position.x, camera.position.z) > 80)) {
      this.playing = false;
      if (this.men.size) { this.dirty = true; this.men.clear(); }
      this.stats.snowmen = this.stats.groups = this.stats.active = 0;
      this.people.clear();
      this.parties.length = 0;
      this.balls.clear();
      this.center = { x: NaN, z: NaN };
      this.scanIn = 0;
      return;
    }
    const playing = daylight && cover >= WINTER_COVER;
    if (this.playing !== playing) {
      this.scanIn = 0;
      if (!playing) {
        this.balls.clear();
        // U hráče skupinku nesmazat; za tmy nebo bez sněhu už nehází.
        for (const p of this.parties) {
          if (p.action) this.people.setState(p.action.from, STATE.STAND);
          p.action = p.reply = null;
        }
      }
      this.playing = playing;
    }
    if ((this.scanIn -= dt) <= 0) {
      this.scanIn = 0.55;
      if (winter) this.scan(cover, daylight);
      else {
        this.center.x = player.pos.x; this.center.z = player.pos.z;
        this.newTiles.clear();
      }
    }
    if (!winter) return;
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (input.pressed('KeyJ') && this.cooldown === 0 && this.canThrow() && this.nearParty()) this.playerThrow();

    if (this.playing) for (const p of this.parties) this.play(p, dt);
    this.people.update(dt);
    this.balls.update(dt, this.hitPerson);
    this.stats.active = this.balls.active;
  }

  private playerThrow() {
    const { camera, player } = this.game;
    this.cooldown = 0.8;
    this.stats.playerThrows++;
    camera.getWorldDirection(this.direction);
    this.start.copy(player.pos).addScaledVector(this.direction, 0.40);
    this.start.y = player.pos.y + 1.36;
    // Lehká asistence míření: jen úzký kužel uprostřed pohledu, nikoli libovolný kolemjdoucí.
    let best = 0.988, aimed: PlacedPerson | null = null;
    for (const p of this.people.list) {
      this.target.set(p.x - this.start.x, p.y + p.look.height * 0.71 - this.start.y, p.z - this.start.z);
      const d = this.target.length(), cos = this.direction.dot(this.target) / d;
      if (d < 17 && cos > best) { best = cos; aimed = p; }
    }
    if (aimed) this.launchAt(this.start, this.chest(aimed), 'player');
    else this.balls.add(this.start, this.direction.multiplyScalar(15), 1.7, 'player');
  }

  private play(p: Party, dt: number): void {
    const pl = this.game.player.pos;
    if (!p.action && this.time >= p.next) {
      const reply = p.reply && this.canThrow() && Math.hypot(p.reply.x - pl.x, p.reply.z - pl.z) < 18;
      const i = p.turn++ % p.people.length;
      const from = reply ? p.reply! : p.people[i], target = reply ? 'player' : p.people[(i + 1) % p.people.length];
      p.reply = null;
      p.action = { from, target, time: 0 };
      this.people.setState(from, STATE.THROW);
      this.people.people.setGait(from.id, 0, 0);
    }
    const a = p.action;
    if (!a) return;
    const goal = this.chest(a.target), prev = a.time;
    a.from.heading = Math.atan2(goal.x - a.from.x, goal.z - a.from.z);
    a.time += dt;
    this.people.people.setGait(a.from.id, Math.min(1, a.time / THROW_TIME), 0);
    if (prev < RELEASE * THROW_TIME && a.time >= RELEASE * THROW_TIME) {
      const body = BODIES[a.from.look.body];
      this.people.people.posePoint(a.from.id, JOINT.R_FOREARM, [-0.28, body.height * 0.49, 0], this.start);
      if (a.target !== 'player' || this.canThrow()) {
        this.launchAt(this.start, goal, a.from);
        if (a.target === 'player') this.stats.replies++;
      }
    }
    if (a.time >= THROW_TIME) {
      this.people.setState(a.from, STATE.STAND);
      p.action = null;
      p.next = this.time + (p.reply ? 0.35 : 1.7 + hash01(p.site.seed ^ p.turn) * 2.8);
    }
  }

  private chest(target: PlacedPerson | 'player'): THREE.Vector3 {
    if (target === 'player') {
      const p = this.game.player.pos;
      return this.target.set(p.x, p.y + 1.15, p.z);
    }
    return this.target.set(target.x, target.y + target.look.height * 0.71, target.z);
  }

  private launchAt(start: THREE.Vector3, end: THREE.Vector3, from: Thrower): void {
    const s = clamp(start.distanceTo(end) / 13, 0.34, 1.25);
    this.direction.subVectors(end, start).multiplyScalar(1 / s);
    this.direction.y += 0.5 * SNOWBALL_GRAVITY * s;
    this.balls.add(start, this.direction, s + 0.45, from);
  }

  private readonly hitPerson = (f: Snowball, old: THREE.Vector3): boolean => {
    const dx = f.pos.x - old.x, dz = f.pos.z - old.z, d2 = dx * dx + dz * dz;
    const hits = (p: THREE.Vector3, r: number) => {
      const a = d2 ? clamp(((p.x - old.x) * dx + (p.z - old.z) * dz) / d2, 0, 1) : 0;
      return Math.hypot(p.x - old.x - a * dx, p.z - old.z - a * dz) < r &&
        Math.abs(p.y - old.y - (f.pos.y - old.y) * a) < r * 1.4;
    };
    if (f.from !== 'player' && this.game.canTravel && hits(this.chest('player'), 0.40)) {
      this.stats.hits++;
      return true;
    }
    for (const p of this.parties) for (const member of p.people) {
      if (member === f.from || !hits(this.chest(member), 0.33)) continue;
      this.stats.hits++;
      if (p.action?.from !== member) {
        this.people.setState(member, STATE.CLAP);
        this.people.after(member, 0.95, () => {
          if (member.state === STATE.CLAP) this.people.setState(member, STATE.STAND);
        });
      }
      if (f.from === 'player') {
        this.stats.playerHits++;
        this.game.hud.notify(t('winter.laugh'));
        this.game.audio.say(t('winter.cheer'), speechLang());
        p.reply = member;
        p.next = this.time + 1;
      }
      return true;
    }
    return false;
  };
}
