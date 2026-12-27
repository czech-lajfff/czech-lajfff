// Drobné reakce prostředí na pohyb v Ultra (#1408): dech v mrazu, sníh odlétávající od bot a kol, kapky z mokré vozovky,
// cákance z kaluží a rozvířené spadané listí.
// Tady se rozhoduje kdy, kde a kolik; kreslí odložený modul `ultra/puffs.ts`. Čistá logika bez three.js.
import { hash01 } from '../core/util';
import type { Step } from './printLog';
import { puddleAt, puddleDepth } from './puddles';

export const PUFF = { breath: 0, snow: 1, drop: 2, ring: 3, mist: 4, leaf: 5, sheet: 6 } as const;
export type PuffKind = (typeof PUFF)[keyof typeof PUFF];
/** x, y, z, čas vzniku; rychlost x, y, z, trvání; velikost na začátku a na konci (m), druh, náhoda; kapka a cár vody (`sheet`, desítky drobných kapek v jednom kusu) mají místo konečné velikosti u boty 0 a u kola 1 + podíl světla světlometů */
export const PUFF_FIELDS = 12;

export class PuffRing {
  readonly data: Float32Array;
  total = 0;
  /** kdy zmizí poslední kus */
  until = 0;
  constructor(readonly capacity: number) { this.data = new Float32Array(capacity * PUFF_FIELDS); }
  push(now: number, kind: PuffKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, code = 0): void {
    const r = Math.min(0.999, hash01(this.total * 7 + 3)) + code; // celá část nese sílu a světlo tříště, viz `veilCode`
    this.data.set([x, y, z, now, vx, vy, vz, life, from, to, kind, r], (this.total++ % this.capacity) * PUFF_FIELDS);
    this.until = Math.max(this.until, now + life);
  }
}

/** pod touto teplotou je dech vidět; síla 0–1 */
export const breathVisible = (temp: number): number => Math.max(0, Math.min(1, (6 - temp) / 6));
/** délka dechového cyklu (s): v klidu 3,6, v běhu 1,6 */
export const breathPeriod = (pace: number): number => 3.6 - 2 * Math.max(0, Math.min(1, (pace - 1) / 2.5));

export interface StirPeople { n: number; ids: ArrayLike<number>; x: ArrayLike<number>; y: ArrayLike<number>; z: ArrayLike<number>; heading: ArrayLike<number>; /** velikost proti dospělému, viz `bodySize` */ size(id: number): number; state: ArrayLike<number>; riders: { has(id: number): boolean }; /** nenulové = ve voze MHD: ve vytápěném voze dech vidět není */ aboard?: ArrayLike<number>; /** připravená, ale zatím skrytá postava nedýchá */ hidden?: ArrayLike<number> }
export interface StirWeather { temp: number; snowCover: number; wet: number }
export interface StirCar { id: number; x: number; y: number; z: number; h: number; spec: { axleZ: number; track: number }; /** svítí světlomety? provoz po setmění vždy, vynechá se jen u kol a zhasnutého vlastního auta */ lit?: boolean }
type Eye = { x: number; y: number; z: number };
/** roste tu tráva? kaluže se kreslí jen mimo ni */
type Green = (x: number, z: number, y: number) => boolean;

/** dech je vidět do (m), sníh od bot a kapky od kol do (m); víc než tolik lidí naráz nedýchá viditelně */
const BREATH = 14, KICK = 16, SPRAY = 45;
/** vodorovný posun úst před osu těla a jejich výška vstoje a vsedě (m, dospělý 1,75 m) */
const BREATHS = 9, BREATH_STEP = 0.08, MOUTH = { ahead: 0.16, stand: 1.56, sit: 1.18 };

/** kolik kusů sněhu za sekundu zvedne radlice při plné rychlosti */
const PLOUGHED = 260;

/** z deštníků kape do (m); kolik kapek za sekundu pustí jeden v hustém dešti */
const DRIP = 12, DRIPS = 14;

/** od jakého mokra krok a kolo stříkají z kaluží a od kolika listí ho krok vyhodí */
export const SPLASH_WET = 0.08, LITTER = 0.12;

/** Voda od bot (korunka, kruhy na hladině) a od kol (vějíř, kapky, mlha). Vypíná se jen tady. */
export const WATER = { feet: true, wheels: true };
/** kolik světlometů auta dopadne na kapky od předního a zadního kola */
const HEAD = 0.25, TAIL = 0.06;
/** po kolika metrech dráhy vzniká u kola při 60 km/h další kus vějíře (pomaleji řidčeji) a za zadním kolem další obláček tříště; na jaké dráze voda z pneumatiky doteče a o kolik déle za ní při 60 km/h dobíhá tříšť */
const FAN_STEP = 0.075, VEIL_STEP = 0.2, RUN_OUT = 0.7, TRAIL = 1.8;
/** jak dlouho (s) kapka letí, než dopadne zpátky na hladinu; dráha jako v `ultra/puffs.ts` */
export const flight = (up: number): number => up / (3.6 + 0.5 * up);
/** rychlost (m/s), při které voda od kol stříká naplno, a kam až za kolo kapky doletí (m) při 30 a při 60 km/h; dál je jen tříšť */
const FULL = 16.7, REACH = { slow: 1.3, fast: 2.8 };
const reach = (speed: number): number => REACH.slow + (REACH.fast - REACH.slow) * Math.max(0, Math.min(1, speed / (FULL / 2) - 1));
/** kolik kusů za sekundu smějí dohromady zvednout auta dál než `CLOSE` m: hustý provoz by jinak přepsal kruh (9000) dřív, než dech dožije */
const CROWD = 2000, CLOSE = 10;
/** tolik jedoucích aut do `CLOSE` m má plnou vodu; delší kolona u kamery se o ni dělí */
const NEAR_CARS = 3;
/** jak vítr unáší dech (viz `ultra/puffs.ts`) */
const BREATH_WIND = 0.19, BREATH_DRAG = 2.6;
/** za jak dlouho dojdou ústa jdoucího člověka vlastní dech (`rel` = rychlost výdechu vůči zemi, `walk` = chůze, `gust` = vítr do zad); nejvýš `life` */
export function breathLife(life: number, ahead: number, rel: number, walk: number, gust: number): number {
  for (let t = 0.2; t < life; t += 0.05) if (ahead + rel * (1 - Math.exp(-BREATH_DRAG * t)) / BREATH_DRAG + gust * BREATH_WIND * t * Math.min(1, t * 1.5) - walk * t < ahead * 0.6) return t;
  return life;
}
/** tříšť: síla 0–1, červená koncových světel a bílá světlometů auta za ní 0–1; shader si kód rozebere z celé části náhody */
export const veilCode = (power: number, red = 0, white = 0): number => {
  const q = (v: number, n: number) => Math.round(Math.max(0, Math.min(1, v)) * n);
  return q(power, 15) + 16 * q(red, 7) + 128 * q(white, 7);
};
/**
 * první velikost tříště s jejím směrem: celá část = kam se pruh za kolem táhne (stupně) + 360 × jak rychle auto jede (0–7).
 * Podle toho shader z obláčku udělá úzký pruh za kolem, zezadu řidší a šedý, při 30 km/h beze změny.
 * Velikost 0,08 má vějíř od kola, 0,12 závoj; puffs.ts je podle ní rozlišuje (mez 0,1).
 */
export const streak = (size: number, dx: number, dz: number, fast: number): number => size + Math.round((Math.atan2(dx, dz) / (2 * Math.PI) + 1) * 360) % 360 + 360 * Math.floor(Math.max(0, Math.min(1, fast)) * 7);
/** plné krytí závoje; vějíř z kaluže má víc */
const VEIL = 0.8;
/** jak daleko (m) před sebe auto osvítí tříšť cizího auta */
const BEAM = 22;
/** rovnoměrně rozprostřená čísla 0–1: sousední kusy vějíře ho vyplní bez mezer a hrud */
const spread = (n: number): number => (n * 0.6180339887) % 1;

export class Stir {
  readonly ring = new PuffRing(9000);
  private readonly breaths = new Map<unknown, { /** kdy vznikne další obláček a kolikátý ve výdechu */ next: number; n: number; x: number; z: number; t: number; v: number }>();
  private readonly cars = new Map<number, { x: number; z: number; left: number; path: number; fan: number; fill: number[]; /** voda pro tříšť: po výjezdu z kaluže dobíhá déle, aby pruh nebyl z ostrovů */ trail: number[]; seen: number }>();
  /** vítr, který unáší dech (m/s, x a z) */
  readonly wind = { x: 0, z: 0 };

  private frame = 0;
  private dripFrame = 0;
  /** kusy sněhu od radlice, které čekají na snímek */
  private ploughed = 0;
  /** kolik kusů za sekundu by vzdálenější auta zvedla bez omezení (vyhlazeno) */
  private demand = 0;
  /** auta tohoto snímku včetně hráčova: jejich světlomety osvítí tříšť za autem před nimi */
  private readonly traffic: StirCar[] = [];

  constructor(private readonly water = WATER) {}

  /** stříká při tomhle mokru z kaluží voda od bot? */
  wades(wet: number): boolean { return this.water.feet && wet >= SPLASH_WET; }

  clear(): void { this.breaths.clear(); this.cars.clear(); }

  /** dech postav u kamery: každý má svůj rytmus podle id, v běhu rychlejší */
  breathe(now: number, eye: Eye, s: StirPeople, w: StirWeather, states: { sit: number; walk: number; run: number; skip: readonly number[] }): void {
    if (breathVisible(w.temp) <= 0) { this.breaths.clear(); return; }
    for (let i = 0; i < s.n; i++) {
      const id = s.ids[i], state = s.state[id], x = s.x[id], z = s.z[id];
      if (states.skip.includes(state) || s.hidden?.[id] || s.aboard?.[id] || Math.hypot(x - eye.x, z - eye.z) > BREATH || Math.abs(s.y[id] - eye.y) > 8) { this.breaths.delete(id); continue; }
      if (s.riders.has(id)) continue;
      this.breath(now, id, x, s.y[id], z, s.heading[id], s.size(id), w.temp, state === states.run ? 3 : state === states.walk ? 1.3 : 0, state === states.sit);
    }
  }

  /** jedna postava: v pravidelném rytmu vydechne obláček před ústa */
  breath(now: number, key: unknown, x: number, y: number, z: number, h: number, size: number, temp: number, pace: number, sits = false): void {
    const power = breathVisible(temp), id = typeof key === 'number' ? key : 5003, period = breathPeriod(pace);
    if (power <= 0) return;
    let b = this.breaths.get(key);
    if (!b || now - b.t > 1) { this.breaths.set(key, b = { next: now + period * hash01(id * 31 + 7), n: 0, x, z, t: now, v: 0 }); return; }
    const fx = Math.sin(h), fz = Math.cos(h), dt = now - b.t;
    // skutečná rychlost chůze: výdech ji nese, jinak by zůstal za zády
    if (dt > 0) { b.v = Math.max(0, Math.min(4, ((x - b.x) * fx + (z - b.z) * fz) / dt)); b.x = x; b.z = z; b.t = now; }
    const at = y + (sits ? MOUTH.sit : MOUTH.stand) * size;
    while (now >= b.next) { // souvislý proud: každý obláček vzniká v tu chvíli u úst
      const r = hash01(id * 13 + b.n * 101 + Math.round(b.next * 7)) - 0.5, v = 1.24 - 0.07 * b.n + b.v, ahead = MOUTH.ahead * size - b.v * (now - b.next);
      this.ring.push(b.next, PUFF.breath, x + fx * ahead, at, z + fz * ahead, fx * v + fz * r * 0.16, -0.12 + 0.1 * r, fz * v - fx * r * 0.16, breathLife((0.7 + 0.4 * power) * (1 + r * 0.3), MOUTH.ahead * size, v, b.v, this.wind.x * fx + this.wind.z * fz), 0.018, 0.12 + 0.09 * power);
      if (++b.n < BREATHS) b.next += BREATH_STEP;
      else { b.n = 0; b.next += Math.max(0.3, period * (0.9 + 0.2 * hash01(Math.round(now * 10) + id)) - BREATHS * BREATH_STEP); }
    }
  }

  /** sníh od špičky boty nebo tlapky; volá se za každý krok, ne za otisky pod stojící postavou */
  kick(now: number, eye: Eye, step: Step, ground: (x: number, z: number) => number, snowCover: number): void {
    const { x, z, angle, len, layer } = step;
    if (snowCover < 0.3 || Math.hypot(x - eye.x, z - eye.z) > KICK) return;
    const y = (layer.side > 0 ? layer.deck : ground(x, z)) + 0.03, fx = Math.sin(angle), fz = Math.cos(angle), i = this.ring.total;
    for (let j = 0, n = step.paw ? 2 : 6; j < n; j++) {
      const r = hash01(i * 17 + j * 71), q = hash01(i * 29 + j * 37) - 0.5, v = 0.5 + 0.9 * r;
      this.ring.push(now, PUFF.snow, x + fx * len * 0.4, y, z + fz * len * 0.4, fx * v + fz * q * 0.7, 0.55 + 0.75 * r, fz * v - fx * q * 0.7, 0.32 + 0.16 * r, 0.006 + 0.012 * r, 0.004 + 0.006 * r);
    }
  }

  /** krok do kaluže rozstříkne vodu a po hladině se rozběhne kruh, na mokré dlažbě odlétne pár kapek od paty */
  splash(now: number, eye: Eye, step: Step, ground: (x: number, z: number) => number, wet: number): void {
    const { x, z, angle, len, paw, layer } = step;
    if (!this.wades(wet) || Math.hypot(x - eye.x, z - eye.z) > KICK) return;
    const pool = puddleAt(x, z) * puddleDepth(wet), y = (layer.side > 0 ? layer.deck : ground(x, z)) + 0.02, i = this.ring.total, fx = Math.sin(angle), fz = Math.cos(angle);
    if (pool < 0.4) {
      if (wet < 0.5 || paw) return;
      for (let j = 0; j < 2; j++) {
        const r = hash01(i * 17 + j * 71), q = hash01(i * 29 + j * 37) - 0.5;
        this.ring.push(now + 0.12, PUFF.drop, x - fx * len * 0.4, y, z - fz * len * 0.4, -fx * 0.5 * r + fz * q, 0.5 + 0.6 * r, -fz * 0.5 * r - fx * q, 0.28, 0.002 + 0.0015 * r, 0);
      }
      return;
    }
    const size = paw ? 0.5 : 1;
    this.ring.push(now, PUFF.ring, x, y, z, 0, 0, 0, 0.9, 0.05, 0.42 * size);
    for (let j = 0, n = paw ? 8 : 26; j < n; j++) {
      // korunka kolem podrážky, nejvýš ke kotníku a o něco víc dopředu ve směru kroku
      const r = hash01(i * 17 + j * 71), a = (j + hash01(i * 29 + j * 37)) / n * Math.PI * 2, v = (0.35 + 0.65 * r) * size, sx = Math.sin(a), sz = Math.cos(a), on = 0.3 * v;
      const sheet = j % 2 === 0; // tříštící se okraj vody, mezi ním jednotlivé kapky
      this.ring.push(now, sheet ? PUFF.sheet : PUFF.drop, x + sx * 0.07 + fx * 0.05, y, z + sz * 0.07 + fz * 0.05, sx * v + fx * on, (0.55 + 0.65 * (1 - r)) * size, sz * v + fz * on, 0.26 + 0.1 * (1 - r), sheet ? (0.022 + 0.012 * r) * size : 0.0022 + 0.002 * r * r, 0);
    }
  }

  /** Z konců žeber otevřeného deštníku kape, z níže skloněné strany víc. `m` = matice instancí, `open` = otevření, `tips` = konce žeber v souřadnicích úchopu. */
  drip(now: number, dt: number, eye: Eye, u: { count: number; m: ArrayLike<number>; open: ArrayLike<number>; tips: readonly (readonly [number, number, number])[] }, rain: number): void {
    const chance = Math.min(1, dt * DRIPS * Math.min(1, rain * 1.6));
    if (rain < 0.15 || dt <= 0) return;
    this.dripFrame = (this.dripFrame + 1) % 9973;
    for (let i = 0; i < u.count; i++) {
      const o = i * 16, m = u.m;
      if (u.open[i] < 0.95 || Math.hypot(m[o + 12] - eye.x, m[o + 14] - eye.z) > DRIP || Math.abs(m[o + 13] - eye.y) > 8) continue;
      const seed = i * 131 + this.dripFrame * 17;
      if (hash01(seed) > chance) continue;
      const high = (k: number) => m[o + 1] * u.tips[k][0] + m[o + 5] * u.tips[k][1] + m[o + 9] * u.tips[k][2];
      const a = Math.floor(hash01(seed + 1) * u.tips.length), b = Math.floor(hash01(seed + 2) * u.tips.length), t = u.tips[high(a) < high(b) ? a : b], r = hash01(seed + 3);
      this.ring.push(now, PUFF.drop, m[o] * t[0] + m[o + 4] * t[1] + m[o + 8] * t[2] + m[o + 12], m[o + 13] + m[o + 1] * t[0] + m[o + 5] * t[1] + m[o + 9] * t[2], m[o + 2] * t[0] + m[o + 6] * t[1] + m[o + 10] * t[2] + m[o + 14], 0, -0.1, 0, 0.85, 0.0022 + 0.0014 * r, 0);
    }
  }

  /** krok ve spadaném listí na trávníku nebo v lese vyhodí pár listů; `litter` = kolik ho leží, `y` = země */
  rustle(now: number, eye: Eye, step: Step, y: number, litter: number): void {
    const { x, z, angle, len, paw } = step;
    if (litter < LITTER || Math.hypot(x - eye.x, z - eye.z) > KICK) return;
    const i = this.ring.total, fx = Math.sin(angle), fz = Math.cos(angle);
    for (let j = 0, n = Math.round((paw ? 3 : 9) * Math.min(1, 0.3 + litter)); j < n; j++) {
      const r = hash01(i * 17 + j * 71), q = hash01(i * 29 + j * 37) - 0.5, v = 0.7 + 0.8 * r;
      this.ring.push(now, PUFF.leaf, x + fx * len * 0.5 + fz * q * 0.15, y + 0.03, z + fz * len * 0.5 - fx * q * 0.15, fx * v + fz * q * 1.4, 0.8 + 0.7 * r, fz * v - fx * q * 1.4, 0.75 + 0.5 * r, 0.026 + 0.02 * r, 0.026 + 0.02 * r);
    }
  }

  /**
   * Voda od kol: u každého kola v kaluži souvislý nízký vějíř ven a dozadu, za zadními koly průsvitná tříšť, která se do pár metrů rozplyne.
   * Kusy vznikají po stejných kouscích ujeté dráhy přímo u pneumatiky, ne po snímcích; `track` 0 = kolo nebo koloběžka.
   */
  private wade(now: number, dist: number, dt: number, c: StirCar, speed: number, wet: number, share: number, t: { path: number; fan: number; fill: number[]; trail: number[] }, green: Green, eye: Eye): void {
    const fx = Math.sin(c.h), fz = Math.cos(c.h), half = c.spec.track / 2, power = Math.min(1, speed / 16), depth = puddleDepth(wet), from = t.path, wide = half ? 1 : 0.5;
    // kroky vějíře: při 30 km/h na metr méně než při 60, aby kapek bylo nejvýš třetina
    const step = FAN_STEP / share * Math.max(1, FULL / speed) ** 0.7, begun = t.fan, fast = Math.max(0, Math.min(1, (speed - 6) / 10.5)) ** 1.5, end = t.fan += dist / step, far = reach(speed);
    // zhruba od 32 km/h se tříšť za kolem protahuje do pruhu; pod tím letí a vypadá, jako by auto pruh nemělo
    const swift = Math.floor(fast * 7) / 7, tow = swift > 0 ? speed : 0, every = swift > 0.4 ? 2 : 3;
    t.path += dist;
    const heading = Math.round((c.h / (2 * Math.PI) % 1 + 1) * 360) % 360; // cáry nesou směr auta (od předních kol + 360), shader podle něj pozná pohled z boku
    // za tmy závoj svítí jen cizím světlem: vlastní koncová světla a světlomety auta za ním
    const red = c.lit !== false && half ? 1 : 0;
    let white = 0;
    if (speed > 5) for (const o of this.traffic) { // pomaleji tříšť nevzniká
      if (o.id === c.id || o.lit === false) continue;
      const dx = c.x - o.x, dz = c.z - o.z, ox = Math.sin(o.h), oz = Math.cos(o.h), ahead = dx * ox + dz * oz, aside = Math.abs(dx * oz - dz * ox);
      if (ahead > 3 && ahead < BEAM && aside < 1 + ahead * 0.25) white = Math.max(white, 1 - ahead / BEAM);
    }
    let w = 0;
    for (const side of half ? [-1, 1] : [1]) for (const axle of [1, -1]) {
      const j = w++, ox = fx * axle * c.spec.axleZ + fz * side * half, oz = fz * axle * c.spec.axleZ - fx * side * half, x = c.x + ox, z = c.z + oz;
      // z pneumatiky voda chvíli dotéká, okraj kaluže proto vějíř neutne
      const pool = green(x, z, c.y) ? 0 : puddleAt(x, z) * depth, fill = t.fill[j] = Math.max(pool > 0.4 ? pool : 0, (t.fill[j] ?? 0) - dist / RUN_OUT);
      const wake = t.trail[j] = Math.max(fill, (t.trail[j] ?? 0) - dist / (RUN_OUT + TRAIL * swift)), shift = j * 0.25;
      // světlomety kapku rozzáří jen v protisvětle: kamera před autem hledí proti nim
      const away = Math.hypot(eye.x - x, eye.z - z) || 1, against = Math.max(0, ((eye.x - x) * fx + (eye.z - z) * fz) / away) ** 2, glow = c.lit !== false ? (axle > 0 ? HEAD : TAIL) * 2 * against : 0;
      if (fill > 0) for (let n = Math.floor(begun + shift) + 1; n - shift <= end; n++) {
        const back = Math.min(dt, (end - (n - shift)) * step / speed), k = n * 4 + j, r = hash01(k * 11 + 5), q = spread(n + j * 0.37), out = half ? side : n & 1 ? 1 : -1;
        // voda zůstává v pruhu za kolem: do strany jen pomalu, vzhůru podle rychlosti
        const v = (0.25 + 1.1 * power * q) * wide * (0.6 + 0.4 * fill), up = 0.3 + power * (0.35 + 0.95 * r), on = speed * 0.09 * r, drop = n % 4 === 0;
        this.ring.push(now - back, drop ? PUFF.drop : PUFF.sheet, x - fx * speed * back + fz * out * 0.1, c.y + 0.01, z - fz * speed * back - fx * out * 0.1, fx * on + fz * out * v, up, fz * on - fx * out * v, Math.min(flight(up) * (drop ? 1 : 1.15), far / speed), drop ? 0.0018 + 0.002 * r * r : (0.035 + 0.035 * power) * (0.7 + 0.3 * fill), 1 + glow, axle > 0 ? 360 + heading : heading);
      }
      // vějíř ven od kola: jen v kaluži; při 60 km/h do 0,8 m výšky a 1,5 m do strany, pod 40 slábne, při 30 jen nízký rozstřik
      const gap = VEIL_STEP / share, lag = shift * gap, fine = gap * 0.6;
      if (wake > 0 && fast > 0.03) for (let n = Math.floor((from + lag) / fine) + 1; n * fine - lag <= t.path; n++) {
        const back = Math.min(dt, (t.path - (n * fine - lag)) / speed), k = n * 4 + j, r = hash01(k * 31 + 11), q = spread(n + j * 0.37), out = (half ? side : n & 2 ? 1 : -1) * (3.7 + 1.5 * q) * (0.35 + 0.65 * fast), on = speed * (0.22 + 0.16 * r);
        if (n % every === 0) { // cáry vody mezi tříští
          const up = 0.5 + (1.2 + 1.8 * r) * fast;
          this.ring.push(now - back, PUFF.sheet, x - fx * speed * back, c.y + 0.03, z - fz * speed * back, fx * on + fz * out * 0.8, up, fz * on - fx * out * 0.8, Math.min(0.3, flight(up), far / (speed - on)), (0.04 + 0.07 * fast) * wide, 1 + glow, axle > 0 ? 360 + heading : heading);
        } else this.ring.push(now - back, PUFF.mist, x - fx * speed * back, c.y + 0.05, z - fz * speed * back, fx * on + fz * out, 0.4 + (1 + 1.6 * r) * fast, fz * on - fx * out, 0.3 + 0.1 * r, streak(0.08, fx * (on - tow) + fz * out, fz * (on - tow) - fx * out, swift), (0.13 + (0.2 + 0.15 * q) * fast) * wide, veilCode((0.3 + 0.7 * Math.min(1, fast * 1.6)) * wake, 0, white));
      }
      // závoj: jen za zadními koly, na mokré vozovce třetinový; každý třetí kus vzniká pod autem a nízko spojí oba pruhy, značku nezakryje
      // při 30 km/h je závoj skoro neviditelný, plný je od 50
      const calm = 0.15 + 0.85 * Math.max(0, Math.min(1, (speed - 8.5) / 5.5)), slow = Math.max(0, Math.min(1, (14 - speed) / 5.7)), haze = Math.min(1, (speed - 5) / 2) * Math.min(1, 0.35 + 0.65 * (speed - 5) / 9) * calm * Math.max(wake * (1 + 0.4 * slow), wet > 0.45 && !green(x, z, c.y) ? 0.33 : 0);
      if (axle < 0 && haze > 0.05) for (let n = Math.floor((from + lag) / gap) + 1; n * gap - lag <= t.path; n++) {
        const back = Math.min(dt, (t.path - (n * gap - lag)) / speed), k = n * 4 + j, r = hash01(k * 19 + 7), u = spread(n + j * 0.37), drag = speed * (0.12 + 0.1 * r), low = n % 3 === 0 && half > 0, out = low ? 0 : side * (0.75 * u - 0.1), inner = low ? -side * half * (0.35 + 0.65 * u) : 0;
        this.ring.push(now - back, PUFF.mist, x - fx * (speed * back + 0.25) + fz * inner, c.y + 0.06, z - fz * (speed * back + 0.25) - fx * inner, fx * drag + fz * out, low ? 0.5 + 0.5 * r : 0.9 + 1.7 * r * haze, fz * drag - fx * out, (3 + 1.6 * r) / Math.max(speed, 8), streak(0.12, fx * (drag - tow) + fz * out, fz * (drag - tow) - fx * out, swift), (low ? 0.48 : 0.38 + 0.16 * r) * wide, veilCode(haze * VEIL * (low ? 0.9 - 0.5 * swift : 1), red, white));
      }
      // do metru za zadním kolem pramínky a kapky vzhůru: podle nich je závoj voda, ne kouř
      const jet = gap * 0.7;
      if (axle < 0 && fill > 0 && speed > 7) for (let n = Math.floor((from + lag) / jet) + 1; n * jet - lag <= t.path; n++) {
        const back = Math.min(dt, (t.path - (n * jet - lag)) / speed), k = n * 4 + j, r = hash01(k * 13 + 17), q = spread(n + j * 0.37), up = (0.9 + 1.7 * r) * (0.4 + 0.6 * power), on = speed * 0.45, out = side * (0.05 + 0.5 * q), drop = n % 3 === 0;
        this.ring.push(now - back, drop ? PUFF.drop : PUFF.sheet, x - fx * (speed * back + 0.3) + fz * (q - 0.5) * 0.2, c.y + 0.03, z - fz * (speed * back + 0.3) - fx * (q - 0.5) * 0.2, fx * on + fz * out, up, fz * on - fx * out, Math.min(flight(up), 1.1 / (speed - on)), drop ? 0.003 + 0.002 * r : (0.05 + 0.04 * r) * (0.5 + 0.5 * power), 1 + glow, heading);
      }
    }
  }

  /** Sníh od radlice pluhu: hrudky se převalují před ní, většina letí doprava ke kraji a za pravým rohem se zvedá prach. `x`, `z` = střed břitu, `half` = půl šířky. */
  plough(now: number, dt: number, eye: Eye, b: { x: number; y: number; z: number; h: number; speed: number; half: number }, snowCover: number): void {
    if (dt <= 0 || b.speed < 0.5 || snowCover < 0.1 || Math.hypot(b.x - eye.x, b.z - eye.z) > SPRAY) { this.ploughed = 0; return; }
    const fx = Math.sin(b.h), fz = Math.cos(b.h), pace = Math.min(1, b.speed / 7);
    this.ploughed = Math.min(40, this.ploughed + dt * PLOUGHED * Math.min(1, snowCover * 1.4) * pace);
    for (; this.ploughed >= 1; this.ploughed--) {
      const k = this.ring.total, r = hash01(k * 11 + 5), q = hash01(k * 23 + 9), dust = k % 3 === 0, back = dt * hash01(k * 41 + 3);
      // napříč od levého kraje (−1) k pravému (1), vpravo nejvíc; radlice stojí šikmo, pravý roh je vzadu
      const at = (dust ? 0.7 + 0.35 * q : 1 - 1.9 * q * q) * b.half, on = -0.24 * at + (dust ? -0.1 : 0.12) - b.speed * back;
      const ahead = b.speed * (dust ? 0.35 : 0.75 + 0.2 * r), out = (0.6 + 2.2 * r) * (0.35 + 0.65 * pace), up = (dust ? 0.5 : 0.7 + 1.1 * hash01(k * 7 + 13)) * (0.4 + 0.6 * pace);
      this.ring.push(now - back, PUFF.snow, b.x + fx * on - fz * at, b.y + 0.08 + 0.18 * r, b.z + fz * on + fx * at, fx * ahead - fz * out, up, fz * ahead + fx * out,
        dust ? 0.5 + 0.35 * r : 0.3 + 0.25 * r, dust ? 0.1 : 0.012 + 0.026 * q * q, dust ? 0.4 + 0.35 * r : 0.012);
    }
  }

  /** od zadních kol za jízdy: ve sněhu zvířený prach, na mokré vozovce kapky. Volá se jednou za snímek, `own` = auto, které řídí hráč. */
  spray(now: number, dt: number, eye: Eye, cars: readonly StirCar[], w: StirWeather, green: Green = () => false, own: StirCar | null = null): void {
    this.frame++;
    const all = this.traffic;
    all.length = 0;
    for (const c of cars) all.push(c);
    if (own) all.push(own);
    const snow = w.snowCover > 0.3, amount = snow ? w.snowCover * 3 : this.water.wheels && w.wet > 0.45 ? w.wet : 0;
    const pools = this.water.wheels && !snow && w.wet >= SPLASH_WET;
    if (dt <= 0 || (!amount && !pools)) return;
    const crowd = Math.min(1, CROWD / Math.max(1, this.demand));
    let far = 0, close = 0;
    for (const c of all) {
      const t = this.cars.get(c.id); // stojící kolona vodu nezvedá, o nic se tedy nedělí
      if (t && Math.hypot(c.x - eye.x, c.z - eye.z) <= CLOSE && Math.hypot(c.x - t.x, c.z - t.z) > 1.2 * dt) close++;
    }
    const queue = Math.min(1, NEAR_CARS / Math.max(1, close));
    for (const c of all) {
      const away = Math.hypot(c.x - eye.x, c.z - eye.z), first = this.ring.total;
      if (away > SPRAY) continue;
      let t = this.cars.get(c.id);
      if (!t || this.frame - t.seen > 2) { this.cars.set(c.id, t = { x: c.x, z: c.z, left: 0, path: 0, fan: 0, fill: [], trail: [], seen: this.frame }); continue; }
      // vzdálená auta zvedají méně kusů, jinak by v hustém provozu přepsala čerstvý dech
      const share = Math.max(0.2, Math.min(1, 1.3 - away / 40)) * (away > CLOSE ? crowd : queue);
      const dist = Math.min(25 * dt, Math.hypot(c.x - t.x, c.z - t.z)), speed = dist / dt, fx = Math.sin(c.h), fz = Math.cos(c.h);
      t.x = c.x; t.z = c.z; t.seen = this.frame;
      if (pools && speed > 1.2) this.wade(now, dist, dt, c, speed, w.wet, share, t, green, eye);
      if (speed >= 4) t.left = Math.min(24, t.left + dt * share * amount * (speed - 3) * 7 * (snow ? 1 : Math.min(1, speed / FULL)));
      for (; speed >= 4 && t.left >= 1; t.left--) {
        const k = this.ring.total, r = hash01(k * 11 + 5), q = hash01(k * 23 + 9) - 0.5, side = k & 1 ? 1 : -1, bx = c.x - fx * (c.spec.axleZ + 0.25) + fz * side * c.spec.track / 2, bz = c.z - fz * (c.spec.axleZ + 0.25) - fx * side * c.spec.track / 2;
        // kusy z jednoho snímku se rozloží po ujeté dráze, jinak by za autem zůstaly hrudky
        const back = dt * hash01(k * 41 + 3), v = speed * (0.25 + 0.25 * r), up = snow ? 0.6 + speed * 0.07 * r : 0.3 + speed * 0.03 * r, wide = snow ? 1.6 : 0.6, dust = snow && k % 2 === 0; // mezi zrnky měkký obláček zvířeného prachu
        this.ring.push(now - back, snow ? PUFF.snow : PUFF.drop, bx - fx * speed * back, c.y + (snow ? 0.12 : 0.03), bz - fz * speed * back, fx * v + fz * q * wide, up, fz * v - fx * q * wide, snow ? 0.35 + 0.3 * r : Math.min(flight(up), reach(speed) / speed), dust ? 0.06 : snow ? 0.008 + 0.012 * q * q : 0.0018 + 0.002 * r, dust ? 0.28 + 0.3 * r : snow ? 0.008 : 1);
      }
      if (away > CLOSE) far += this.ring.total - first;
    }
    this.demand += (far / dt / crowd - this.demand) * Math.min(1, dt * 4);
    if (this.frame % 300 === 0) for (const [id, t] of this.cars) if (this.frame - t.seen > 300) this.cars.delete(id);
  }
}
