// Stopy v záběru v úrovni Ultra (#1408): sbírá polohy hráče, postav, psů a vozidel a drží okno mapy stop před kamerou. Zapisuje jen
// za sněhu nebo mokra; mapu do textury kreslí odložený modul `ultra/printMap.ts`.
import type * as THREE from 'three';
import { loadLate } from '../core/loadLate';
import { ultraMode } from '../render/ultraMode';
import { bodySize } from '../people/archetypes';
import { STATE, isGait } from '../people/rig';
import { SPAN } from './roofs';
import { GROUND_LAYER, PRINT, PrintLog, type PrintLayer, type Step } from './printLog';
import { stallTrails, treadCell, type Post, type Trail } from './trodden';
import { GreenMap } from './puddles';
import { LITTER, Stir } from './stir';
import type { PrintMap } from './ultra/printMap';
import type { Puffs } from './ultra/puffs';

interface Body { x: number; z: number; y: number }
export interface DrivenBody extends Body { h: number; axle: number; track: number; width: number }
/** hroty holí vlevo a vpravo; `down` = zapíchnutý ve sněhu */
export interface Skier { x: number; z: number; yaw: number; poles: readonly { x: number; z: number; down: boolean }[] }
/** díl upravené stopy: střed, směr a délka (m) */
export interface SkiLane { x: number; z: number; yaw: number; len: number }
export interface PrintSources {
  /** hráč pěšky na zemi, jinak null */
  player: () => Body | null;
  /** hráč na běžkách: místo otisků bot nechává dvě rýhy a vpichy holí (dech zůstává) */
  skis?: () => Skier | null;
  /** strojem upravené lyžařské stopy v načtených dlaždicích; po změně jiné pole */
  lanes?: () => readonly SkiLane[] | null;
  /** směr, kterým hráč hledí */
  facing: () => number;
  /** velikost hráče proti dospělému 1,75 m (`bodySize`) */
  size: () => number;
  /** sáně, na kterých hráč jede */
  sled: () => (Body & { yaw: number }) | null;
  /** vozidlo, které hráč řídí po zemi */
  driven: () => (DrivenBody & { key: unknown; /** svítí světlomety */ lit?: boolean }) | null;
  /** všechny vykreslované postavy (`PeopleRenderer.slots`): chodci, výpravy, fronty, trh, sedící i diváci */
  people: () => { n: number; ids: ArrayLike<number>; x: ArrayLike<number>; y: ArrayLike<number>; z: ArrayLike<number>; heading: ArrayLike<number>; scale: ArrayLike<number>; arch: ArrayLike<number>; state: ArrayLike<number>; hidden: ArrayLike<number>; aboard?: ArrayLike<number>; riders: { has(id: number): boolean } };
  dogs: () => readonly (Body & { id: number; step: number; paw: number })[];
  cars: () => readonly { id: number; x: number; y: number; z: number; h: number; spec: { axleZ: number; track: number; wheelWidth: number } }[];
  height: (x: number, z: number) => number;
  /** výška mostovky v bodě, mimo most null */
  deck: (x: number, z: number) => number | null;
  /** je místo pod střechou? undefined = mapa střech tu ještě není vyplněná */
  roofed?: (x: number, z: number, y: number) => boolean | undefined;
  /** trasy chodců v okolí; null, dokud nejsou postavené */
  trails: (x: number, z: number, radius: number) => Trail[] | null;
  /** sloupy lamp, kmeny a sloupky v okolí, kterým se stopy vyhnou */
  posts?: (x: number, z: number, radius: number) => readonly Post[];
  /** stánky, které právě stojí */
  stalls: () => readonly { x: number; z: number; heading: number }[] | null;
  weather: () => { wet: number; snowCover: number; snow: number; rain: number; temp: number };
  /** spuštěná radlice pluhu: střed břitu, směr a rychlost vozu, půl šířky; zvednutá nebo žádná = null */
  blade?: () => { x: number; y: number; z: number; h: number; speed: number; half: number } | null;
  /** kreslené deštníky (matice, otevření a konce žeber), ze kterých v dešti kape */
  umbrellas?: () => Parameters<Stir['drip']>[3];
  /** vítr (m/s, x a z) a světlo oblohy a Slunce pro obláčky dechu a sněhu; světlo lamp si přidá shader podle místa */
  air: () => { windX: number; windZ: number; light: THREE.Color; /** výška Slunce jako složka y jeho směru */ sunY: number };
  /** malovaná zem kolem kamery (`Terrain.detail`) a spadané listí 0–1 s jeho stářím (`seasons.ts`) */
  ground: () => { painted: Parameters<GreenMap['update']>[0]; litter: number; litterAge: number };
}

/** chodci a auta kladou stopy jen v okolí záběru */
const NEAR = 60;
/** výš nad terénem nebo mostovkou (střecha, schodiště) se stopy nekladou; kdo stojí, musí být u země, jinak je to cestující ve voze */
const LIFT = 0.6, STILL_LIFT = 0.25;
/** mostovka aspoň takhle vysoko nad zemí má pod sebou druhou vrstvu stop */
const UNDER = 2;
/** o kolik metrů před kamerou je střed okna; z větší výšky (m) stopy nejsou vidět a nekreslí se */
const AHEAD = 15, EYE_MAX = 70;
/** pole předvyplněných stop: hrana a dosah od středu okna (m), nejvýš tolik polí za snímek, další pokus po (s) */
const CELL = 16, REACH = 36, CELLS = 2, RETRY = 0.5;
/** za jak dlouho (s) husté sněžení nebo déšť stopy zahladí */
const BURY = 1500, WASH = 2400;
/** rozchod a šířka stopy sanic (m) */
const SLED = { track: 0.36, runner: 0.045 };
/** rozchod a šířka rýh od lyží, průměr vpichu hole (m) */
const SKI = { track: 0.2, groove: 0.06, hole: 0.07 };
/** kdo dýchá z výšky sedícího, kdo rychle a kdo vůbec (leží, sedí v autě) */
const SEATED = { sit: STATE.SIT, walk: STATE.WALK, run: STATE.RUN, skip: [STATE.DRIVE, STATE.DOWN, STATE.FALL, STATE.GETUP] as readonly number[] };
export type PrintMode = 'none' | 'snow' | 'mud';
export const printMode = (w: { wet: number; snowCover: number }): PrintMode => (w.snowCover > 0.08 ? 'snow' : w.wet > 0.25 ? 'mud' : 'none');

export class GroundPrints {
  readonly log = new PrintLog();
  mode: PrintMode = 'none';
  private map: PrintMap | null = null;
  /** střed okna */
  private readonly at = { x: 0, z: 0 };
  /** vyplněná pole a stav `past.total` před jejich vyplněním */
  private readonly cells = new Map<string, number>();
  private seen: ReturnType<PrintSources['stalls']> = null;
  private fronts: Trail[] = [];
  private lanes: readonly SkiLane[] | null = null;
  /** která hůl už ve sněhu vězí */
  private readonly stuck = [false, false];
  private wait = 0;
  private readonly stir = new Stir();
  private readonly eye = { x: 0, y: 0, z: 0 };
  private puffs: Puffs | null = null;
  private readonly green = new GreenMap();
  /** čas simulace (s) */
  private now = 0;

  constructor(renderer: THREE.WebGLRenderer, private readonly src: PrintSources, scene?: THREE.Scene) {
    this.log.onStep = (s) => { if (this.puffs) this.step(s); };
    ultraMode.register({
      name: 'stopy', part: 'snow',
      load: () => loadLate(() => import('./ultra/printMap')),
      apply: ({ PrintMap }) => { this.map = new PrintMap(renderer, this.log); },
      remove: () => { this.map?.dispose(); this.map = null; this.log.clear(); this.cells.clear(); },
    });
    if (scene) ultraMode.register({
      name: 'dech a sníh od bot',
      load: () => loadLate(() => import('./ultra/puffs')),
      apply: ({ Puffs }) => {
        this.puffs = new Puffs(scene, this.stir.ring);
      },
      remove: () => { this.puffs?.dispose(); this.puffs = null; this.stir.clear(); },
    });
  }

  /** vrstva, na které těleso stojí; null = ve vzduchu, na střeše, na schodech */
  private layerOf(b: Body, lift = LIFT): PrintLayer | null {
    const ground = this.src.height(b.x, b.z), deck = this.src.deck(b.x, b.z);
    // pod střechou není sníh, bláto ani kaluž
    if (this.src.roofed?.(b.x, b.z, b.y)) return null;
    if (deck !== null && deck - ground > UNDER) {
      if (Math.abs(b.y - deck) < lift) return { side: 1, deck };
      return Math.abs(b.y - ground) < lift ? { side: -1, deck } : null;
    }
    return Math.abs(b.y - ground) < lift || (deck !== null && Math.abs(b.y - deck) < lift) ? GROUND_LAYER : null;
  }

  private near(b: { x: number; z: number }): boolean {
    return Math.abs(b.x - this.at.x) < NEAR && Math.abs(b.z - this.at.z) < NEAR;
  }

  /** jednou za snímek venku, před kreslením scény; `dt` = krok simulace (v pauze 0), `real` = skutečná doba snímku, `eye` = poloha kamery, `dir` = směr pohledu */
  update(dt: number, real: number, eye: Body, dir: { x: number; z: number }): void {
    if (!this.map) return;
    const w = this.src.weather(), mode = printMode(w), log = this.log, at = this.at;
    this.eye.x = eye.x; this.eye.y = eye.y; this.eye.z = eye.z;
    at.x = eye.x + dir.x * AHEAD; at.z = eye.z + dir.z * AHEAD;
    if (mode !== this.mode) {
      // stopy ve sněhu se s ním rozpustí, do bláta se nepřenesou
      this.mode = mode; log.clear(); this.cells.clear();
    }
    // bez otisků se kroky sledují jen kvůli listí a kalužím
    log.quiet = mode === 'none';
    if (dt > 0 && (mode !== 'none' || (this.puffs && (this.stir.wades(w.wet) || this.src.ground().litter > LITTER)))) {
      log.tick();
      log.cover += mode === 'snow' ? w.snow * dt / BURY : w.rain * dt / WASH;
      const s = this.src.sled(), p = s ? null : this.src.player(), v = this.src.driven();
      const pl = p && this.layerOf(p), sl = s && this.layerOf(s), vl = v && this.layerOf(v);
      const k = p && this.src.skis?.();
      if (p && pl && !k) log.walk('player', p.x, p.z, dt, 1, false, pl); else log.lift('player');
      this.ski(k && pl && !log.quiet ? k : null, pl);
      if (s && sl && !log.quiet) log.drive('sáně', s.x, s.z, s.yaw, -0.3, SLED.track, SLED.runner, sl);
      if (v && vl && !log.quiet) log.drive(v.key, v.x, v.z, v.h, -v.axle, v.track, v.width, vl);
      this.people(dt);
      for (const d of this.src.dogs()) { const l = this.near(d) && this.layerOf(d); if (l) log.walk(`pes${d.id}`, d.x, d.z, dt, d.paw, true, l, d.step); }
      if (!log.quiet) for (const c of this.src.cars()) { const l = this.near(c) && this.layerOf(c); if (l) log.drive(c, c.x, c.z, c.h, -c.spec.axleZ, c.spec.track, c.spec.wheelWidth, l); }
    }
    const shown = mode !== 'none' && eye.y - this.src.height(eye.x, eye.z) < EYE_MAX;
    // i při pozastavené simulaci: záběr z připravené scény má mít sníh prošlapaný hned
    if (mode === 'snow' && shown) this.tread(real);
    this.map.update(at.x, at.z, shown, real, eye.y);
    this.air(dt, eye, w);
  }

  /** rýhy pod lyžemi a jeden vpich za každé zapíchnutí hole */
  private ski(k: Skier | null, layer: PrintLayer | null): void {
    const { log, stuck } = this;
    if (!k || !layer) { log.lift('běžky'); stuck.fill(false); return; }
    log.drive('běžky', k.x, k.z, k.yaw, 0, SKI.track, SKI.groove, layer, PRINT.ski);
    k.poles.forEach((t, i) => {
      if (t.down && !stuck[i]) log.boots.push(t.x, t.z, k.yaw, SKI.hole, SKI.hole, PRINT.hole, i ? 1 : -1, log.cover, layer);
      stuck[i] = t.down;
    });
  }

  /** kde byl hráč v minulém snímku */
  private readonly walked = { x: 0, z: 0 };

  /** co zvedne krok: sníh, vodu z kaluže, nebo listí na zeleni */
  private step(s: Step): void {
    const { stir, now, eye, src } = this, w = src.weather();
    if (w.snowCover >= 0.3) { stir.kick(now, eye, s, src.height, w.snowCover); return; }
    // na mostě zeleň není, i když ji malovaná zem pod ním má
    if (s.layer.side <= 0 && this.green.at(s.x, s.z)) stir.rustle(now, eye, s, src.height(s.x, s.z), src.ground().litter * (1 - 0.7 * w.wet));
    else stir.splash(now, eye, s, src.height, w.wet);
  }

  /** dech v mrazu, sníh od bot a kol, kapky z mokré vozovky, cákance */
  private air(dt: number, eye: Body, w: ReturnType<PrintSources['weather']>): void {
    if (!this.puffs) return;
    const { stir, src } = this, wind = src.air(), ground = src.ground();
    // zeleň je potřeba jen tam, kde krok zvedá listí nebo vodu
    if (w.snowCover < 0.3 && (ground.litter > LITTER || stir.wades(w.wet))) this.green.update(ground.painted, eye.x, eye.z);
    this.now += dt;
    if (dt > 0) {
      stir.wind.x = wind.windX; stir.wind.z = wind.windZ;
      const s = src.people(), p = src.player();
      stir.breathe(this.now, eye, { n: s.n, ids: s.ids, x: s.x, y: s.y, z: s.z, heading: s.heading, state: s.state, riders: s.riders, aboard: s.aboard, hidden: s.hidden, size: (id) => bodySize(s.arch[id], s.scale[id]) }, w, SEATED);
      if (p) {
        const pace = Math.min(4, Math.hypot(p.x - this.walked.x, p.z - this.walked.z) / dt);
        this.walked.x = p.x; this.walked.z = p.z;
        stir.breath(this.now, 'player', p.x, p.y, p.z, src.facing(), src.size(), w.temp, pace);
      }
      const u = src.umbrellas?.();
      if (u && u.count) stir.drip(this.now, dt, eye, u, w.rain);
      const blade = src.blade?.();
      if (blade) stir.plough(this.now, dt, eye, blade, w.snowCover);
      const v = src.driven();
      stir.spray(this.now, dt, eye, src.cars(), w, this.grass, v ? { id: -1, x: v.x, y: v.y, z: v.z, h: v.h, spec: { axleZ: v.axle, track: v.track }, lit: v.lit } : null);
    }
    this.puffs.update(this.now, wind.windX, wind.windZ, wind.light, wind.sunY, ground.litterAge);
  }

  /** zeleň pod koly; na mostě není, i když ji malovaná zem pod ním má */
  private readonly grass = (x: number, z: number, y: number): boolean => {
    if (!this.green.at(x, z)) return false;
    const deck = this.src.deck(x, z);
    return deck === null || Math.abs(y - deck) > 1;
  };

  private people(dt: number): void {
    const s = this.src.people(), b = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < s.n; i++) {
      const id = s.ids[i], state = s.state[id];
      b.x = s.x[id]; b.y = s.y[id]; b.z = s.z[id];
      if (state === STATE.DRIVE || s.riders.has(id) || s.hidden[id] || !this.near(b)) continue;
      const gait = isGait(state), layer = this.layerOf(b, gait ? LIFT : STILL_LIFT), size = Math.max(0.6, Math.min(1.1, bodySize(s.arch[id], s.scale[id])));
      if (!layer) continue;
      if (gait) this.log.walk(id, b.x, b.z, dt, size, false, layer);
      else this.log.stand(id, b.x, b.z, s.heading[id], dt, size, state === STATE.SIT ? 0.42 : 0, layer);
    }
  }

  /** kudy se chodilo dřív: po polích od středu okna, nejvýš dvě za snímek */
  private tread(real: number): void {
    if ((this.wait -= real) > 0) return;
    const { log, at, cells } = this, stalls = this.src.stalls(), lanes = this.src.lanes?.() ?? null, past = log.past, n = Math.ceil(REACH / CELL), cx = Math.floor(at.x / CELL), cz = Math.floor(at.z / CELL);
    if (stalls !== this.seen) {
      // trh se postavil nebo zmizel až po vyplnění: prošlapaný sníh kolem něj se vyplní znovu
      this.seen = stalls; this.fronts = stalls ? stallTrails(stalls) : [];
      past.clear(); cells.clear();
    }
    if (lanes !== this.lanes) {
      // upravená stopa z nové dlaždice se jen přidá do vyplněných polí, prošlapaný sníh kolem zůstává
      const old = new Set(this.lanes);
      for (const l of lanes ?? []) if (!old.has(l) && cells.has(`${Math.floor(l.x / CELL)},${Math.floor(l.z / CELL)}`)) this.groom(l);
      this.lanes = lanes;
    }
    const todo: { key: string; x: number; z: number; d: number }[] = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const x = (cx + i) * CELL, z = (cz + j) * CELL, d = Math.max(Math.abs(x + CELL / 2 - at.x), Math.abs(z + CELL / 2 - at.z)), key = `${cx + i},${cz + j}`, since = cells.get(key);
      // pole, jehož otisky už kruhová paměť přepsala, se vyplní znovu
      if (d < REACH && (since === undefined || past.total - since > past.capacity)) todo.push({ key, x, z, d });
    }
    todo.sort((a, b) => a.d - b.d);
    let done = 0;
    for (const c of todo) {
      const trails = this.src.trails(c.x + CELL / 2, c.z + CELL / 2, CELL);
      if (!trails || (this.src.roofed && c.d + AHEAD < SPAN / 2 - CELL && this.src.roofed(c.x + CELL / 2, c.z + CELL / 2, 0) === undefined)) continue;
      cells.set(c.key, past.total);
      treadCell(past, [...trails, ...this.fronts], c.x, c.z, CELL, log.cover, this.pastLayer, undefined, this.src.posts?.(c.x + CELL / 2, c.z + CELL / 2, CELL * 0.71 + 4));
      for (const l of lanes ?? []) if (l.x >= c.x && l.x < c.x + CELL && l.z >= c.z && l.z < c.z + CELL) this.groom(l);
      if (++done === CELLS) return;
    }
    this.wait = RETRY;
  }

  private groom(l: SkiLane): void {
    const layer = this.pastLayer(l.x, l.z, false), ox = Math.cos(l.yaw) * SKI.track / 2, oz = -Math.sin(l.yaw) * SKI.track / 2;
    if (layer) for (const s of [-1, 1]) this.log.past.push(l.x + ox * s, l.z + oz * s, l.yaw, l.len, SKI.groove, PRINT.ski, s, this.log.cover, layer);
  }

  private readonly pastLayer = (x: number, z: number, bridge: boolean): PrintLayer | null => {
    const deck = this.src.deck(x, z);
    if (!bridge && this.src.roofed?.(x, z, this.src.height(x, z))) return null;
    if (deck === null) return bridge ? null : GROUND_LAYER;
    return deck - this.src.height(x, z) > UNDER ? { side: bridge ? 1 : -1, deck } : GROUND_LAYER;
  };
}
