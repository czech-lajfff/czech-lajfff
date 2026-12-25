// Pruh po sněhovém pluhu: úsečky ve směru jízdy radlice, předané shaderu silnic jako uniformy (stejně jako vyšlapané pásy
// v groundTread.ts). Bez pluhu je počet 0 a shader smyčku přeskočí. Nový sníh pruh postupně zakryje.
import { Vector4 } from 'three';
import { SNOW_HISTORY_H, type SnowHour } from '../city/winterParkLogic';

export const PLOUGH_MAX = 24;
/** kolik úseček si záznam pamatuje; směna měří nejvýš 850 m, v zatáčkách připadá na úsečku jen pár metrů */
export const KEEP = 160;
/** půl šířky projetého pruhu (m); radlice stojí šikmo */
export const PLOUGH_HALF = 1.1;
/** nová úsečka vznikne, když se kterýkoli bod dráhy odchýlí od přímky o víc (m); delší skok polohy pruh přeruší */
const BEND = 0.1, STEP = 0.4, JUMP = 3;
/** dál od kamery se pruh nekreslí (m); za jak dlouho (s) ho zakryje husté sněžení */
const REACH = 220, BURY = 1500;

export const ploughUniforms = {
  uPlough: { value: Array.from({ length: PLOUGH_MAX }, () => new Vector4()) },
  uPloughK: { value: new Float32Array(PLOUGH_MAX) },
  uPloughN: { value: 0 },
};

/** x = odhrnuto, y = hrabanec u pravého kraje; volá ho shader silnic v každé kvalitě */
export const ploughGlsl = /* glsl */ `
uniform vec4 uPlough[${PLOUGH_MAX}]; uniform float uPloughK[${PLOUGH_MAX}]; uniform int uPloughN;
vec2 ploughAt(vec2 p) {
  vec2 r = vec2(0.0);
  for (int i = 0; i < uPloughN; i++) {
    vec4 s = uPlough[i]; vec2 a = p - s.xy, e = s.zw - s.xy; float l = max(length(e), 0.01); e /= l;
    float t = dot(a, e), side = dot(a, vec2(-e.y, e.x));
    float over = 0.12 + 0.25 * abs(side); // konce se rozšiřují, ať v zatáčce nezůstane klín
    if (t < -over || t > l + over || abs(side) > ${(PLOUGH_HALF + 0.6).toFixed(2)}) continue;
    r = max(r, uPloughK[i] * vec2(1.0 - smoothstep(${(PLOUGH_HALF - 0.08).toFixed(2)}, ${(PLOUGH_HALF + 0.05).toFixed(2)}, abs(side)),
      smoothstep(${(PLOUGH_HALF - 0.04).toFixed(2)}, ${(PLOUGH_HALF + 0.14).toFixed(2)}, side) * (1.0 - smoothstep(${(PLOUGH_HALF + 0.2).toFixed(2)}, ${(PLOUGH_HALF + 0.55).toFixed(2)}, side))));
  }
  return vec2(r.x, r.y * (1.0 - r.x)); // další jízda hrabanec odhrne
}`;

interface Swath { ax: number; az: number; bx: number; bz: number; /** nový sníh při vzniku */ cover: number }

/** s menší pokrývkou je vozovka holá: radlice zůstává nahoře a pruh zmizí */
export const MIN_SNOW = 0.05;

/**
 * O kolik pruh zakryl sníh, který napadl mezi hodinami `from` a `to` před koncem historie (1 = celý). Zmizel i tehdy,
 * když sníh mezitím roztál. Naměřená historie (s pokrývkou) udává srážky, na sílu sněžení se převádí jako v realParams.
 */
export function snowedOver(history: readonly SnowHour[], from: number, to: number): number {
  let ago = 0, seconds = 0;
  for (let i = history.length - 1; i >= 0 && ago < from; i--) {
    const h = history[i], inside = Math.min(from, ago + h.hours) - Math.max(to, ago);
    ago += h.hours;
    if (inside <= 0) continue;
    if (h.cover !== undefined && h.cover < MIN_SNOW) return 1;
    seconds += inside * 3600 * (h.cover === undefined ? h.snow : Math.sqrt(h.snow));
  }
  return Math.min(1, seconds / BURY);
}

/** Co napadlo, když simulace neběžela. Skutečná historie počasí se stahuje až po načtení uložené pozice. */
export class AwaySnow {
  private buried = false;
  /** `at` = kdy se pruh uložil, `back` = kdy se pozice načetla (`time.abs`) */
  constructor(private readonly at: number, private readonly back: number) {}

  /** ke kdy platí zakrytí pruhu, který se teď uloží */
  savedAt(now: number): number { return this.buried ? now : this.at; }

  /** Jednou přičte sníh z historie. Vrací, jestli se pruh má kreslit, schovat do příchodu dat, nebo je hotovo. */
  settle(track: PloughTrack, history: readonly SnowHour[], now: number, lying: boolean, measured: number): 'draw' | 'hide' | 'done' {
    if (!this.buried && history.length) {
      track.bury(this.back - this.at > SNOW_HISTORY_H * 3600 ? 1 : snowedOver(history, (now - this.at) / 3600, (now - this.back) / 3600));
      this.buried = true;
    }
    if (!this.buried) return lying ? 'draw' : 'hide';
    // vykreslená pokrývka k naměřené teprve nabíhá: pruh se do té doby schová, ale nesmí se smazat
    return lying || measured < MIN_SNOW ? 'done' : 'hide';
  }
}

export class PloughTrack {
  readonly swaths: Swath[] = [];
  private cover = 0;
  private open: Swath | null = null;
  /** pruhy z uložené pozice */
  private loaded: Swath[] = [];
  /** směr k prvnímu bodu otevřené úsečky a úhly od něj, které všechny její body drží do BEND od přímky */
  private base = 0;
  private lo = 0;
  private hi = 0;

  /** střed radlice, která je na vozovce */
  add(x: number, z: number): void {
    const s = this.open;
    if (!s) { this.start(x, z); return; }
    const step = Math.hypot(x - s.bx, z - s.bz);
    if (step > JUMP) { this.start(x, z); return; }
    if (step < STEP) return;
    if (!this.extend(s, x, z)) this.extend(this.start(s.bx, s.bz), x, z);
  }
  /** radlice se zvedla */
  lift(): void { this.open = null; }
  clear(): void { this.swaths.length = 0; this.loaded = []; this.open = null; this.cover = 0; ploughUniforms.uPloughN.value = 0; }

  /** úsečky pro uložení: ax, az, bx, bz a zakrytí novým sněhem 0–1 */
  save(): number[] {
    const r = (v: number) => Math.round(v * 100) / 100;
    return this.swaths.flatMap((s) => {
      const buried = this.cover - s.cover;
      return buried < 1 && Math.hypot(s.bx - s.ax, s.bz - s.az) > 0.1 ? [r(s.ax), r(s.az), r(s.bx), r(s.bz), r(buried)] : [];
    });
  }
  load(d: readonly number[]): void {
    this.clear();
    for (let i = 0; i + 4 < d.length; i += 5) this.swaths.push({ ax: d[i], az: d[i + 1], bx: d[i + 2], bz: d[i + 3], cover: -d[i + 4] });
    this.loaded = [...this.swaths];
  }
  /** sníh, který napadl mimo simulaci; pruh odhrnutý až po načtení nezasype */
  bury(amount: number): void { for (const s of this.loaded) s.cover -= amount; this.loaded = []; }
  hide(): void { ploughUniforms.uPloughN.value = 0; }

  /** jednou za snímek; `snow` = síla sněžení 0–1, `lying` = na zemi leží sníh, `eye` = kamera */
  update(dt: number, snow: number, lying: boolean, eye: { x: number; z: number }): void {
    if (!this.swaths.length) return;
    if (!lying) { this.clear(); return; }
    this.cover += snow * dt / BURY;
    const near: { s: Swath; d: number }[] = [];
    for (const s of this.swaths) {
      const ex = s.bx - s.ax, ez = s.bz - s.az, t = Math.max(0, Math.min(1, ((eye.x - s.ax) * ex + (eye.z - s.az) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
      const d = Math.hypot(eye.x - s.ax - ex * t, eye.z - s.az - ez * t);
      if (d < REACH && this.cover - s.cover < 1 && ex * ex + ez * ez > 0.01) near.push({ s, d });
    }
    near.sort((a, b) => a.d - b.d);
    const u = ploughUniforms, n = Math.min(near.length, PLOUGH_MAX);
    for (let i = 0; i < n; i++) { const { s } = near[i]; u.uPlough.value[i].set(s.ax, s.az, s.bx, s.bz); u.uPloughK.value[i] = 1 - (this.cover - s.cover); }
    u.uPloughN.value = n;
  }

  /** Prodlouží úsečku do bodu; false = některý její bod by od přímky ležel dál než BEND. */
  private extend(s: Swath, x: number, z: number): boolean {
    const ex = x - s.ax, ez = z - s.az, l = Math.hypot(ex, ez), angle = Math.atan2(ex, ez), first = s.ax === s.bx && s.az === s.bz;
    if (first) { this.base = angle; this.lo = -Math.PI; this.hi = Math.PI; }
    const turn = Math.atan2(Math.sin(angle - this.base), Math.cos(angle - this.base)), slack = Math.asin(Math.min(1, BEND / l));
    if (!first && (l > 60 || turn < this.lo || turn > this.hi)) return false;
    this.lo = Math.max(this.lo, turn - slack); this.hi = Math.min(this.hi, turn + slack);
    s.bx = x; s.bz = z; s.cover = this.cover;
    return true;
  }

  private start(x: number, z: number): Swath {
    this.open = { ax: x, az: z, bx: x, bz: z, cover: this.cover };
    this.swaths.push(this.open);
    if (this.swaths.length > KEEP) this.swaths.shift();
    return this.open;
  }
}
