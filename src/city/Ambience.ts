import type { RoadRec, PoiRec, AreaRec } from '../data/types';
import type { AudioFx } from '../audio/AudioFx';
import type { Terrain } from '../world/Terrain';
import { smoothstep } from '../core/util';
import { pointInArea } from '../world/Terrain';
import { KAMPA_MILL_WHEEL } from '../world/kampaMillWheel';
import { toLocal } from '../geo/proj';
import { GridIndex, bboxOf } from './spatial';
import { thunderDelay, thunderGain, thunderLength } from './storm';
import type { SoundPoint } from '../audio/soundCaptions';
import { soundOut } from '../audio/mixer';
import { SAMPLES } from '../audio/sampleList';
import { SampleLoops } from '../audio/sampleLoops';
import { classifySpace, enclosure, occlusion, occlusionFilter, predelayOf, probeWall, SPACE_REACH, type RayDistance, type SpaceKind } from '../audio/space';
import { BIRDS, birdRates, noBirds, type BirdName } from './birdChoir';
import { WORLD_SOUNDS } from '../audio/worldSoundList';
import { CITY_LOOPS, silentLoops, marketLevel, MARKET_REACH, soundscape, sourcePan, type CityLoop } from './soundscape';
import { ambienceMix, type AmbientEnv, type AmbientCtx, type AmbientLevels } from './ambienceMix';

interface Seg { ax: number; az: number; bx: number; bz: number; w: number }
interface Pt { x: number; z: number }

const TRAFFIC_W: Record<string, number> = {
  trunk: 1.4, trunk_link: 0.8, primary: 1.1, primary_link: 0.6, secondary: 0.8, secondary_link: 0.5,
  tertiary: 0.55, tertiary_link: 0.4, unclassified: 0.25, residential: 0.12,
};
const CROWD_ROADS = new Set(['pedestrian', 'living_street', 'footway', 'steps']);
const CROWD_POI = new Set(['shop', 'mall', 'cafe', 'restaurant', 'pub', 'bar', 'fast_food', 'museum', 'attraction', 'theatre', 'church', 'historic', 'information']);
const GREEN = new Set(['park', 'forest', 'cemetery', 'vineyard', 'orchard', 'scrub']);

function segDist(x: number, z: number, s: Seg): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
  return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

const [MILL_X, MILL_Z] = toLocal(KAMPA_MILL_WHEEL.lat, KAMPA_MILL_WHEEL.lon);
/** Lopatky kola na Čertovce šplouchají: do 6 m naplno, ve 45 m už zvuk splyne s řekou. */
export function millSplash(x: number, z: number): number {
  return Math.max(0, Math.min(1, (45 - Math.hypot(x - MILL_X, z - MILL_Z)) / 39));
}

/** Sonda okolí: indexy silnic, pěších míst a zeleně po dlaždicích. */
export class AmbientProbe {
  private traffic = new GridIndex<Seg>(60);
  private crowdSegs = new GridIndex<Seg>(40);
  private crowdPts = new GridIndex<Pt>(60);
  private green = new GridIndex<AreaRec>(120);
  private squares = new GridIndex<AreaRec>(120);
  private playgrounds = new GridIndex<Pt>(120);

  constructor(private terrain: Terrain) {}

  addChunk(key: string, roads: RoadRec[], pois: PoiRec[], areas: AreaRec[]): void {
    this.removeChunk(key);
    for (const r of roads) {
      if (r.tunnel) continue;
      const tw = TRAFFIC_W[r.t];
      const crowd = CROWD_ROADS.has(r.t);
      if (!tw && !crowd) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const s: Seg = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], w: tw ?? 1 };
        const x0 = Math.min(s.ax, s.bx), x1 = Math.max(s.ax, s.bx), z0 = Math.min(s.az, s.bz), z1 = Math.max(s.az, s.bz);
        (tw ? this.traffic : this.crowdSegs).add(key, s, x0, z0, x1, z1);
      }
    }
    for (const p of pois) if (CROWD_POI.has(p.k)) this.crowdPts.add(key, { x: p.x, z: p.z }, p.x, p.z);
    for (const a of areas) {
      const b = bboxOf(a.p);
      if (GREEN.has(a.k)) this.green.add(key, a, b[0], b[1], b[2], b[3]);
      else if (a.k === 'square' || a.k === 'plaza') this.squares.add(key, a, b[0], b[1], b[2], b[3]);
      else if (a.k === 'playground') { const at = { x: (b[0] + b[2]) / 2, z: (b[1] + b[3]) / 2 }; this.playgrounds.add(key, at, at.x, at.z); }
    }
  }

  removeChunk(key: string): void {
    this.traffic.removeChunk(key);
    this.crowdSegs.removeChunk(key);
    this.crowdPts.removeChunk(key);
    this.green.removeChunk(key);
    this.squares.removeChunk(key);
    this.playgrounds.removeChunk(key);
  }

  /** nejbližší dětské hřiště v doslechu */
  playgroundNear(x: number, z: number): Pt | null {
    let best: Pt | null = null, min = PLAYGROUND_REACH;
    for (const p of this.playgrounds.query(x, z, PLAYGROUND_REACH)) { const d = Math.hypot(p.x - x, p.z - z); if (d < min) { min = d; best = p; } }
    return best;
  }

  measure(x: number, z: number, out: AmbientEnv): AmbientEnv {
    let traffic = 0;
    for (const s of this.traffic.query(x, z, 160)) {
      const d = segDist(x, z, s);
      if (d < 160) traffic = Math.max(traffic, s.w / (1 + (d / 22) ** 2));
    }
    let crowd = 0;
    for (const s of this.crowdSegs.query(x, z, 35)) if (segDist(x, z, s) < 35) crowd += 0.035;
    for (const p of this.crowdPts.query(x, z, 70)) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 70 * 70) crowd += 0.05;
    for (const a of this.squares.query(x, z, 0)) if (pointInArea(x, z, a)) { crowd += 0.45; break; }
    let park = 0;
    for (const a of this.green.query(x, z, 0)) if (pointInArea(x, z, a)) { park = a.k === 'cemetery' ? 0.7 : 1; break; }
    // řeka: podíl vody v soustředných kruzích
    let water = 0;
    const rings: [number, number][] = [[20, 0.5], [55, 0.32], [110, 0.18]];
    for (const [r, wgt] of rings) {
      let n = 0;
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; if (this.terrain.isWater(x + Math.cos(a) * r, z + Math.sin(a) * r)) n++; }
      water += Math.min(1, (n / 10) * 2.2) * wgt;
    }
    if (this.terrain.isWater(x, z)) water = 1;
    water = Math.max(water, millSplash(x, z));
    out.traffic = Math.min(1, traffic);
    out.crowd = Math.min(1, crowd);
    out.park = park;
    out.water = Math.min(1, water);
    return out;
  }
}

interface Layer { gain: GainNode; max: number; filter?: BiquadFilterNode }

/** která nahrávka zastoupí kterou syntetickou vrstvu a jaký díl z vrstvy zůstane */
const REPLACED: readonly [layer: string, loops: readonly CityLoop[], rest: number][] = [
  ['traffic', ['cityDay'], 0.15], ['crowd', ['crowd'], 0], ['river', ['quay'], 0.1], ['rain', ['rainLight', 'rainHeavy'], 0], ['wind', ['windBare'], 0.25],
];
const MARKET_RADIUS = 30;
const MARKET_GAIN = 0.8;
/** nejvíc současně znějících úderů na trhu */
const MAX_HITS = 3;
const OPEN_AIR = 18_000, THROUGH_WALL = 650;
type Out = 'city' | 'vehicles' | 'people';

const SYNTH_BIRDS: ReadonlySet<BirdName> = new Set(['blackbird', 'chaffinch', 'redstart', 'greatTit', 'sparrow', 'robin']);
/** aktivita zvířat z faunaCalendar */
export interface AmbientFauna { gull: number; dog: number }
const NO_FAUNA: AmbientFauna = { gull: 0, dog: 0 };
const PLAYGROUND_REACH = 80;

/** napojení na svět: paprsky proti stěnám, výška uší a podloubí */
export interface AmbientSpace { ray: RayDistance; ear: () => number; covered: (x: number, z: number) => boolean;
  /** metry od uší k nejbližší střeše nad hlavou, 0 = volné nebe */ roofHeight?: (x: number, z: number) => number }

/** Do filtru se za běhu přidávají mono vrstvy i stereo nahrávky. Změna počtu kanálů by mohla lupnout a Firefox na ni upozorňuje. */
function fixStereo(filter: BiquadFilterNode): void {
  filter.channelCount = 2;
  filter.channelCountMode = 'explicit';
}

/**
 * Ambient města: nahrávky ulice, davu, řeky, deště a trhu (soundscape.ts) a syntéza, která je zastupuje, dokud nejsou
 * stažené: provoz, ruch a kroky, Vltava, vítr, déšť a tramvaje. Ptáky, hřiště a vzdálený štěkot rozmisťuje do okolí přes audio.world. Plynulé přechody přes setTargetAtTime, události (cvrlikání, kroky, zvonek) se plánují řídce.
 */
export class Ambience {
  readonly probe: AmbientProbe;
  readonly env: AmbientEnv = { traffic: 0, crowd: 0, water: 0, park: 0, height: 0, tram: 0 };
  levels: AmbientLevels = { traffic: 0, crowd: 0, steps: 0, river: 0, birds: 0, wind: 0, rain: 0, tram: 0 };
  private ctx: AudioContext | null = null;
  /** napojení nastavuje CityLife a Game; bez něj hraje ambient bez dozvuku a bez trhu */
  space: AmbientSpace | null = null;
  underground: () => boolean = () => false;
  /** hráč sedí v autě nebo ve voze MHD: déšť bubnuje do střechy */
  vehicleRoof: () => boolean = () => false;
  /** sloky ptáků za sekundu podle druhu (čtou je testy) */
  readonly birds = noBirds();
  /** jak živé je nejbližší dětské hřiště 0–1 */
  kidsNear = 0;
  private playground: Pt | null = null;
  /** střed otevřeného vánočního trhu, jinak null */
  market: () => SoundPoint | null = () => null;
  /** hlasitost trhu 0–1 před zakrytím zdmi */
  marketNear = 0;
  /** hlasitosti nahrávek (čtou je testy) */
  readonly loopLevels: Record<CityLoop, number> = silentLoops();
  private bus: GainNode | null = null;
  private buses: Partial<Record<Out, GainNode>> = {};
  private wall: BiquadFilterNode | null = null;
  private wallShut = false;
  private loops: SampleLoops | null = null;
  private walls: number[] = new Array<number>(8).fill(SPACE_REACH);
  private wallIndex = 0;
  private wallTimer = 0;
  private covered = false;
  private candidate: SpaceKind = 'open';
  private marketNodes: { filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  private marketAt: SoundPoint = { x: 0, z: 0 };
  private hits = 0;
  private targets = new Map<AudioParam, number>();
  private bedSampled = false;
  private sounding = Object.fromEntries(CITY_LOOPS.map((id) => [id, false])) as Record<CityLoop, boolean>;
  private rainNoted = false;
  private marketNoted = false;
  private layers: Record<string, Layer> = {};
  private white: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private probeTimer = 0;
  /** díl syntetické vrstvy, který hraje vedle nahrávky */
  private stand: Record<string, number> = {};
  private eventTimer = 0;
  private bellCooldown = 0;

  constructor(private audio: AudioFx, terrain: Terrain) {
    this.probe = new AmbientProbe(terrain);
  }

  private noise(c: AudioContext, kind: 'white' | 'pink' | 'brown', sec = 4): AudioBuffer {
    const len = Math.floor(c.sampleRate * sec);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'pink') { b0 = 0.997 * b0 + w * 0.029591; b1 = 0.985 * b1 + w * 0.032534; b2 = 0.95 * b2 + w * 0.048056; d[i] = (b0 + b1 + b2 + w * 0.05) * 1.6; }
      else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    }
    // plynulá smyčka: krátké prolnutí konce a začátku
    const fade = Math.min(2048, len >> 4);
    for (let i = 0; i < fade; i++) { const t = i / fade; d[len - fade + i] = d[len - fade + i] * (1 - t) + d[i] * t; }
    return buf;
  }

  private init(c: AudioContext): void {
    this.ctx = c;
    for (const name of ['city', 'vehicles', 'people'] as const) {
      const g = this.buses[name] = c.createGain();
      g.gain.value = 0;
      if (name === 'city') {
        // Uvnitř budovy je město slyšet jen skrz zeď a okno: tišeji a bez výšek.
        const wall = this.wall = c.createBiquadFilter();
        wall.type = 'lowpass'; wall.frequency.value = OPEN_AIR; wall.Q.value = 0.5;
        fixStereo(wall);
        g.connect(wall).connect(soundOut(c, name));
      } else g.connect(soundOut(c, name));
    }
    this.bus = this.buses.city!;
    if (this.audio.samples) this.loops = new SampleLoops(this.audio.samples);
    this.white = this.noise(c, 'white', 2);
    const pink = this.noise(c, 'pink', 5), brown = (this.brown = this.noise(c, 'brown', 5));
    const layer = (name: string, buf: AudioBuffer, max: number, filters: [BiquadFilterType, number, number][]) => {
      const src = c.createBufferSource();
      src.buffer = buf; src.loop = true;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      let node: AudioNode = src;
      let first: BiquadFilterNode | undefined;
      for (const [type, f, q] of filters) {
        const bq = c.createBiquadFilter();
        bq.type = type; bq.frequency.value = f; bq.Q.value = q;
        node.connect(bq); node = bq;
        first ??= bq;
      }
      const g = c.createGain(); g.gain.value = 0;
      node.connect(g).connect(this.bus!);
      src.start(0, Math.random() * buf.duration);
      this.layers[name] = { gain: g, max, filter: first };
    };
    layer('traffic', brown, 0.16, [['lowpass', 520, 0.5]]);
    layer('crowd', pink, 0.07, [['bandpass', 650, 0.6], ['lowpass', 2200, 0.5]]);
    layer('river', pink, 0.06, [['bandpass', 1100, 0.35], ['highpass', 250, 0.5]]);
    layer('wind', this.white, 0.07, [['bandpass', 420, 1.4], ['lowpass', 1400, 0.5]]);
    layer('rain', this.white, 0.06, [['highpass', 1300, 0.4], ['lowpass', 7500, 0.4]]);
    layer('tram', brown, 0.12, [['lowpass', 180, 0.8]]);
  }

  /** Plynulý přechod jen při skutečné změně; opakovaná automatizace v každém snímku zdržuje hlavní i zvukové vlákno. */
  private glide(param: AudioParam, value: number, seconds: number, step = 0.0005): void {
    const last = this.targets.get(param);
    if (last !== undefined && Math.abs(last - value) < step && (value !== 0 || last === 0)) return;
    this.targets.set(param, value);
    param.setTargetAtTime(value, this.ctx!.currentTime, seconds);
  }

  /** hlasitost vrstev a plánování událostí */
  update(dt: number, inside: boolean, c: AmbientCtx, x: number, z: number, trams: { x: number; z: number; speed: number }[], birdsong: number, corvidLevel = 0, fauna: AmbientFauna = NO_FAUNA): void {
    this.probeTimer -= dt;
    if (this.probeTimer <= 0) {
      this.probeTimer = 0.5;
      this.probe.measure(x, z, this.env);
      let tram = 0;
      for (const t of trams) {
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < 120) tram = Math.max(tram, Math.min(1, Math.abs(t.speed) / 9 + 0.15) / (1 + (d / 22) ** 2));
        if (d < 70 && Math.abs(t.speed) > 2 && this.bellCooldown <= 0 && Math.random() < 0.08) {
          this.bellCooldown = 6 + Math.random() * 10;
          const vol = 0.1 / (1 + (d / 25) ** 2) * this.audio.ambientVolume;
          this.audio.tramBell(inside ? undefined : t, vol);
        }
      }
      this.env.tram = tram;
      this.levels = ambienceMix(this.env, c, birdsong);
      this.updatePlace(inside, c, x, z);
      this.updateNature(c, fauna, x, z);
      this.audio.samples?.trim();
    }
    this.probeSpace(dt, inside, x, z);
    const world = this.audio.world;
    world.outdoors = !inside && !this.underground();
    world.ray = this.space?.ray ?? null;
    world.update();
    this.bellCooldown -= dt;
    const ac = this.audio.context;
    if (!ac) return;
    if (!this.ctx) this.init(ac);
    const now = ac.currentTime;
    const master = this.audio.muted ? 0 : this.audio.ambientVolume * (inside ? 0.1 : 1);
    for (const bus of Object.values(this.buses)) this.glide(bus.gain, this.underground() ? 0 : master, 0.6);
    if (this.wall && this.wallShut !== inside) {
      this.wallShut = inside;
      this.wall.frequency.setTargetAtTime(inside ? THROUGH_WALL : OPEN_AIR, now, 0.25);
    }
    const L = this.levels;
    this.playSamples(ac, master > 0.001 && !this.underground());
    for (const [name, layer] of Object.entries(this.layers)) {
      const lv = (L[name as keyof AmbientLevels] ?? 0) * (this.stand[name] ?? 1);
      this.glide(layer.gain.gain, lv * layer.max, 1.2);
    }
    // poryvy větru: pomalé ladění pásma
    const w = this.layers.wind;
    if (w?.filter && Math.random() < dt * 0.5) w.filter.frequency.setTargetAtTime(260 + Math.random() * 520 * (0.5 + L.wind), now, 1.5);
    if (master < 0.01 || inside) return;
    // řídké události
    this.eventTimer -= dt;
    if (this.eventTimer > 0) return;
    this.eventTimer = 0.1;
    const p = (rate: number) => Math.random() < rate * 0.1;
    if (corvidLevel > 0 && p(corvidLevel * .33) && (Math.random() < 0.4 || !this.around('jackdaw', x, z, 15, 45))) this.caw(ac, now, corvidLevel);
    this.sing(ac, now, x, z, p);
    if (this.kidsNear > 0 && this.playground && p(this.kidsNear * 0.45))
      world.play('kids', this.playground.x + Math.random() * 12 - 6, world.earY, this.playground.z + Math.random() * 12 - 6, 0.5 + Math.random() * 0.5);
    // Občasný štěkot odněkud ze sousedních ulic; psi poblíž mají vlastní zvuk na svém místě.
    if (p(0.012 * fauna.dog * (1 - this.env.traffic))) this.around(Math.random() < 0.5 ? 'dogMedium' : 'dogSmall', x, z, 45, 90);
    if (p(L.steps * 4)) this.step(ac, now, L.steps);
    if (p(L.traffic * L.traffic * 0.5 * this.env.traffic)) this.carPass(ac, now, this.env.traffic);
    if (p(L.rain * 6)) this.drip(ac, now);
    if (this.marketNear > 0.25 && p(this.marketNear * 1.1)) this.marketHit(ac, now);
  }

  private updateNature(c: AmbientCtx, fauna: AmbientFauna, x: number, z: number): void {
    birdRates(c, this.env, fauna.gull, this.birds);
    const at = this.playground = this.probe.playgroundNear(x, z);
    // Hřiště žije odpoledne a přes den za sucha a nad pěti stupni.
    this.kidsNear = at ? smoothstep(8.5, 10, c.hour) * (1 - smoothstep(18, 19.5, c.hour)) * smoothstep(2, 14, c.temp) * (1 - smoothstep(0.02, 0.15, c.rain + c.snow)) : 0;
  }

  private sing(c: AudioContext, now: number, x: number, z: number, p: (rate: number) => boolean): void {
    for (const name of BIRDS) {
      if (!p(this.birds[name]) || this.around(name, x, z, 10, 40)) continue;
      // Do stažení nahrávky zpívá syntéza; noční druhy a racek náhradu nemají.
      if (SYNTH_BIRDS.has(name) && !this.audio.samples.get(WORLD_SOUNDS[name].sample)) this.chirp(c, now);
    }
  }

  /** Zvuk na náhodném místě v okolí, výš než chodci. */
  private around(name: BirdName | 'jackdaw' | 'dogSmall' | 'dogMedium', x: number, z: number, near: number, far: number): boolean {
    const a = Math.random() * Math.PI * 2, d = near + Math.random() * (far - near);
    return this.audio.world.play(name, x + Math.cos(a) * d, this.audio.world.earY + 5, z + Math.sin(a) * d, 0.6 + Math.random() * 0.4);
  }

  /** Jeden paprsek za 60 ms: celá sonda osmi směrů trvá půl sekundy a snímek nezdrží. */
  private probeSpace(dt: number, inside: boolean, x: number, z: number): void {
    const s = this.space;
    if (!s) return;
    this.wallTimer -= dt;
    if (this.wallTimer > 0) return;
    this.wallTimer = 0.06;
    if (!inside) this.walls[this.wallIndex] = probeWall(s.ray, x, z, s.ear(), this.wallIndex);
    this.wallIndex = (this.wallIndex + 1) % 8;
    if (this.wallIndex) return;
    this.covered = !inside && s.covered(x, z);
    const kind = classifySpace({ walls: this.walls, covered: this.covered, inside, underground: this.underground() });
    // Dozvuk se mění, až když se dvě kola sondy shodnou; průchod kolem sloupu ho nepřepíná.
    if (kind === this.candidate) this.audio.mixer?.setSpace(kind, predelayOf(kind, this.walls));
    this.candidate = kind;
  }

  private updatePlace(inside: boolean, c: AmbientCtx, x: number, z: number): void {
    const at = inside ? null : this.market();
    this.marketNear = 0;
    if (at) {
      const d = Math.hypot(at.x - x, at.z - z);
      this.marketNear = marketLevel(d, c);
      this.marketAt.x = at.x - x; this.marketAt.z = at.z - z;
      if (d < MARKET_REACH) this.placeMarket(at, x, z, d);
    }
    soundscape(this.env, c, this.levels, { enclosure: enclosure(this.walls), covered: this.covered, market: this.marketNear, vehicle: this.vehicleRoof() }, this.loopLevels);
    this.noteCaptions(inside, c, at);
  }

  private placeMarket(at: SoundPoint, x: number, z: number, d: number): void {
    const n = this.marketNodes, c = this.ctx, s = this.space;
    if (!n || !c) return;
    const f = occlusionFilter(s && d > MARKET_RADIUS ? occlusion(s.ray, { x, z }, at, s.ear(), 14) : 0);
    n.filter.frequency.setTargetAtTime(f.cutoff, c.currentTime, 0.5);
    n.gain.gain.setTargetAtTime(f.gain, c.currentTime, 0.5);
  }

  /** Titulek hlásí začátek trvalého zvuku jednou; znovu až po jeho odeznění. */
  private noteCaptions(inside: boolean, c: AmbientCtx, at: SoundPoint | null): void {
    const captions = this.audio.captions;
    if (!captions.enabled) { this.rainNoted = this.marketNoted = false; return; }
    if (inside) return;
    if (c.rain < 0.05) this.rainNoted = false;
    else if (c.rain > 0.2 && !this.rainNoted) { this.rainNoted = true; captions.emit('rain', 'caption.rain', performance.now()); }
    if (this.marketNear < 0.1) this.marketNoted = false;
    else if (at && this.marketNear > 0.3 && !this.marketNoted) {
      this.marketNoted = true;
      captions.emit('market', 'caption.market', performance.now(), { source: { x: at.x, z: at.z } });
    }
  }

  private playSamples(c: AudioContext, audible: boolean): void {
    const loops = this.loops;
    if (!loops) return;
    const sounding = this.sounding;
    for (const id of CITY_LOOPS) sounding[id] = loops.set(c, this.bus!, id, audible ? this.loopLevels[id] : 0);
    for (const [layer, ids, rest] of REPLACED) {
      // Vrstva ustoupí, až hrají všechny nahrávky, které mají být v tu chvíli slyšet.
      const wanted = ids.filter((id) => this.loopLevels[id] >= 0.015);
      this.stand[layer] = wanted.length && wanted.every((id) => sounding[id]) ? rest : 1;
    }
    const bed = sounding.cityDay || sounding.cityNight;
    if (bed !== this.bedSampled) { this.bedSampled = bed; this.audio.setSampledBed(bed); }
    const near = audible ? this.marketNear : 0;
    if (near > 0 && !this.marketNodes) {
      const filter = c.createBiquadFilter(), gain = c.createGain(), pan = c.createStereoPanner();
      filter.type = 'lowpass'; filter.frequency.value = 16_000; filter.Q.value = 0.4;
      fixStereo(filter);
      filter.connect(gain).connect(pan).connect(this.bus!);
      this.marketNodes = { filter, gain, pan };
    }
    if (!this.marketNodes) return;
    loops.set(c, this.marketNodes.filter, 'market', near * MARKET_GAIN);
    if (near > 0) this.glide(this.marketNodes.pan.pan, sourcePan(this.marketAt.x, this.marketAt.z, this.audio.yaw, MARKET_RADIUS), 0.1, 0.01);
  }

  /** Cinknutí hrnku, talíř nebo kleště od některého ze stánků kolem. */
  private marketHit(c: AudioContext, now: number): void {
    const buffer = this.hits < MAX_HITS ? this.audio.samples?.get('marketHits') : null, marks = SAMPLES.marketHits.marks!;
    if (!buffer || !this.marketNodes) return;
    const r = Math.random(), list = marks[r < 0.6 ? 'glass' : r < 0.85 ? 'plate' : 'tongs'];
    const [start, length] = list[Math.floor(Math.random() * list.length)];
    const s = c.createBufferSource(), g = c.createGain(), pan = c.createStereoPanner();
    s.buffer = buffer;
    s.playbackRate.value = 0.94 + Math.random() * 0.12;
    g.gain.value = (0.02 + 0.07 * Math.random() ** 2) * this.marketNear;
    pan.pan.value = Math.random() * 1.6 - 0.8;
    s.connect(g).connect(pan).connect(this.marketNodes.filter);
    this.hits++;
    s.onended = () => { this.hits--; s.disconnect(); g.disconnect(); pan.disconnect(); };
    s.start(now, start, length);
  }

  /** hrom: u blízkého blesku ostré prásknutí, u vzdáleného tlumené dunění, zpožděné podle rychlosti zvuku */
  thunder(dist: number, source?: SoundPoint): void {
    if (this.audio.captions.enabled) {
      this.audio.captions.emit('thunder', 'caption.thunder', performance.now(), {
        source, delay: thunderDelay(dist) * 1000, duration: thunderLength(dist) * 1000,
      });
    }
    const c = this.ctx;
    if (!c || !this.white || this.audio.muted) return;
    const t0 = c.currentTime + thunderDelay(dist), len = thunderLength(dist), peak = 0.5 * thunderGain(dist);
    const s = c.createBufferSource(); s.buffer = this.brown; s.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.max(160, 1400 - dist * 0.25), t0);
    lp.frequency.exponentialRampToValueAtTime(90, t0 + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.05 + dist / 12000);
    // dunění ve vlnách, jak doráží zvuk z různých částí blesku
    for (let t = 0.7; t < len - 0.6; t += 0.4 + Math.random() * 0.7) g.gain.linearRampToValueAtTime(peak * (1 - t / len) * (0.35 + Math.random() * 0.65), t0 + t);
    g.gain.linearRampToValueAtTime(0, t0 + len);
    s.connect(lp).connect(g).connect(this.bus!);
    s.onended = () => { s.disconnect(); lp.disconnect(); g.disconnect(); };
    s.start(t0, Math.random() * 4); s.stop(t0 + len + 0.1);
    if (dist > 1800) return;
    const crack = c.createBufferSource(); crack.buffer = this.white;
    const hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1800; hp.Q.value = 0.5;
    const cg = c.createGain();
    this.env1(cg, t0, 0.16 * (1 - dist / 1800), 0.005, 0.5);
    crack.connect(hp).connect(cg).connect(this.bus!);
    crack.onended = () => { crack.disconnect(); hp.disconnect(); cg.disconnect(); };
    crack.start(t0, Math.random(), 0.6);
  }

  private env1(g: GainNode, t: number, peak: number, attack: number, dur: number): void {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  }

  /** Chraplavý klesající hlas ve stejné sběrnici jako ostatní prostředí. */
  private caw(c: AudioContext, t: number, level: number) {
    const o = c.createOscillator(), bp = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(158 + Math.random()*32, t);
    o.frequency.exponentialRampToValueAtTime(102, t+.31);
    bp.type = 'bandpass'; bp.frequency.value = 980; bp.Q.value = 1.2;
    this.env1(g, t, .055 * level + .001, .045, .34);
    o.connect(bp).connect(g).connect(this.bus!);
    o.onended = () => { o.disconnect(); bp.disconnect(); g.disconnect(); };
    o.start(t); o.stop(t+.36);
  }

  /** ptačí cvrlikání: krátké FM tóny v trylku */
  private chirp(c: AudioContext, now: number): void {
    // Kos: měkká flétna, vrabec: krátké štěbetnutí, sýkora: pravidelné dvojtóny.
    const species = Math.floor(Math.random() * 3);
    const n = [3, 2, 4][species], base = [1850, 3600, 4400][species] * (0.93 + Math.random() * 0.14);
    const duration = [0.18, 0.065, 0.10][species];
    const pan = c.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
    pan.connect(this.bus!);
    let remaining = n;
    for (let i = 0; i < n; i++) {
      const t = now + 0.02 + i * (duration + 0.045);
      const o = c.createOscillator(), g = c.createGain();
      o.type = species === 1 ? 'triangle' : 'sine';
      const pitch = base * (species === 2 ? (i % 2 ? 0.72 : 1) : 0.9 + Math.random() * 0.2);
      o.frequency.setValueAtTime(pitch, t);
      o.frequency.exponentialRampToValueAtTime(pitch * [1.32, 0.72, 0.98][species], t + duration * 0.8);
      this.env1(g, t, 0.018, 0.008, duration);
      o.connect(g).connect(pan);
      o.onended = () => { o.disconnect(); g.disconnect(); if (--remaining === 0) pan.disconnect(); };
      o.start(t); o.stop(t + duration + 0.02);
    }
  }

  /** krok na dlažbě: krátký šumový impulz */
  private step(c: AudioContext, now: number, lv: number): void {
    const s = c.createBufferSource(); s.buffer = this.white;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 1400; bp.Q.value = 1.2;
    const g = c.createGain();
    const pan = c.createStereoPanner(); pan.pan.value = Math.random() * 1.4 - 0.7;
    this.env1(g, now, 0.012 + 0.012 * lv * Math.random(), 0.004, 0.06);
    s.connect(bp).connect(g).connect(pan).connect(this.buses.people!);
    s.onended = () => { s.disconnect(); bp.disconnect(); g.disconnect(); pan.disconnect(); };
    s.start(now, Math.random() * 1.5, 0.08);
  }

  /** projíždějící auto: šumový nádech s posunem pásma */
  private carPass(c: AudioContext, now: number, near: number): void {
    const s = c.createBufferSource(); s.buffer = this.white; s.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(300, now);
    bp.frequency.linearRampToValueAtTime(700, now + 1.2);
    bp.frequency.linearRampToValueAtTime(260, now + 2.6);
    const g = c.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.03 * near, now + 1.2);
    g.gain.linearRampToValueAtTime(0, now + 2.8);
    const pan = c.createStereoPanner();
    const dir = Math.random() < 0.5 ? -1 : 1;
    pan.pan.setValueAtTime(-0.8 * dir, now);
    pan.pan.linearRampToValueAtTime(0.8 * dir, now + 2.6);
    s.connect(bp).connect(g).connect(pan).connect(this.buses.vehicles!);
    s.onended = () => { s.disconnect(); bp.disconnect(); g.disconnect(); pan.disconnect(); };
    s.start(now, Math.random()); s.stop(now + 2.9);
  }

  /** kapka deště na plechu nebo dlažbě */
  private drip(c: AudioContext, now: number): void {
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    const f = 1800 + Math.random() * 2500;
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(f * 0.6, now + 0.03);
    this.env1(g, now, 0.006, 0.002, 0.04);
    o.connect(g).connect(this.bus!);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(now); o.stop(now + 0.05);
  }
}
