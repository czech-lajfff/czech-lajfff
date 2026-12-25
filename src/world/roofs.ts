// Pod střechou neprší, nesněží a zem zůstává suchá (#1408). Jeden seznam střech pro kapky, vločky, zem, stopy, deštníky i zvuk:
// půdorysy budov z dlaždic (tedy i nástupiště bez stěn, podloubí a průjezdy), mostovky, přístřešky zastávek a střechy modelů
// památek. Z něj se kolem kamery plní malá mapa: nejvyšší střecha nad každým půlmetrem země. Čistá logika bez three.js.
import { groundTable, groundTableGLSL, ROOF_AT } from './groundTable';
import { FURN_KINDS } from '../data/worldCodec.mjs';

/** strana buňky, buněk v poli a polí na stranu mapy (m); mapa se opakuje po SPAN metrech */
export const CELL = 0.5, BLOCK = 32, BLOCKS = 8, SIZE = BLOCK * BLOCKS, SPAN = SIZE * CELL;
/** až sem od kamery mapa platí, posledních pár metrů slábne do „bez střechy“ */
export const REACH = SPAN / 2 - BLOCK * CELL;
/** tak daleko od kraje dovnitř zatéká (m) */
export const LEAK = 1;
/** výška v mapě: krok a posun (m), dva bajty */
export const STEP = 0.02, LOW = -100;
/** střecha aspoň tak vysoko nad zemí (m) ji kryje; nižší je sama povrchem, třeba mostovka */
export const OVER = 1.6;
/** okno pro terén (m), kolik smí kamera ujít, než se posune, a rozestup jeho uzlů */
export const GROUND = 96, SHIFT = 4, NODE = 2, NODES = GROUND / NODE;
/** uzel okna = podíl střechy ve čtverci o této straně (m); po vyhlazení mezi uzly vyjde okraj rovně podle střechy */
const SPREAD = 3;
/** řádků pole v jednom kroku plnění; bez mostu dvakrát tolik */
const ROWS = 4;

export interface Roof {
  p: ArrayLike<number>;
  holes?: readonly ArrayLike<number>[];
  /** nadmořská výška, pod kterou neprší: číslo, nebo výška v místě (oblouková střecha haly) */
  top: number | ((x: number, z: number) => number | undefined);
}

/** budovy bez střechy; stadion ji má, jen když je hrací plocha v datech jako dvůr */
const OPEN = new Set(['ruins', 'construction', 'proposed', 'steps', 'stairs', 'staircase', 'terrace', 'wall', 'city_wall', 'ship', 'grandstand']);
const roofed = (t = '', yard = false): boolean => !OPEN.has(t) && (t !== 'stadium' || yard);
interface Placed { rec: { p: ArrayLike<number>; holes?: ArrayLike<number>[]; t?: string }; top: number; collisionTop?: number }
interface RoofTile { infos: readonly Placed[]; data: { furn?: ArrayLike<number> } }

/** přístřešek zastávky podle `furnitureModels.ts`: střecha 4,2 × 1,7 m ve 2,45 m */
const SHELTER = { kind: FURN_KINDS.indexOf('shelter'), x: 2.1, z: 0.85, y: 2.45 };

/** Střechy jedné dlaždice. Celý půdorys domu stačí: uvnitř zdí kapky nevidí nikdo a podloubí i průjezd leží pod domem. */
export function tileRoofs(t: RoofTile, height: (x: number, z: number) => number): Roof[] {
  const out: Roof[] = [];
  for (const b of t.infos) if (roofed(b.rec.t, !!b.rec.holes?.length)) out.push({ p: b.rec.p, holes: b.rec.holes, top: b.collisionTop ?? b.top });
  const f = t.data.furn;
  if (f) for (let i = 0; i + 3 < f.length; i += 4) if (f[i + 2] === SHELTER.kind) {
    const x = f[i], z = f[i + 1], s = Math.sin(f[i + 3]), c = Math.cos(f[i + 3]);
    out.push({ p: [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [x + a * SHELTER.x * c + b * SHELTER.z * s, z - a * SHELTER.x * s + b * SHELTER.z * c]), top: height(x, z) + SHELTER.y });
  }
  return out;
}

interface Boxed { roof: Roof; x0: number; z0: number; x1: number; z1: number }
const boxed = (roof: Roof): Boxed => {
  const b = { roof, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }, p = roof.p;
  for (let i = 0; i < p.length; i += 2) { b.x0 = Math.min(b.x0, p[i]); b.x1 = Math.max(b.x1, p[i]); b.z0 = Math.min(b.z0, p[i + 1]); b.z1 = Math.max(b.z1, p[i + 1]); }
  return b;
};
const wrap = (i: number): number => ((i % SIZE) + SIZE) % SIZE;

/** dál od kraje střechy už se srážky víc dopředu neposouvají (m) */
const EDGE = 12;

export class RoofMap {
  /** po buňkách: suchost 0–255 (přechod LEAK od kraje), výška ve dvou bajtech, nic; přímo data textury */
  readonly data = new Uint8Array(SIZE * SIZE * 4);
  /** zvýší se při každé změně `data` */
  version = 0;
  /**
   * Terén v Ultra má v noci skoro všechny textury obsazené, proto suchou zem nečte z mapy, ale z uzlů v tabulce země
   * (groundTable.ts): bajt = podíl střechy kolem uzlu. Výšku nepotřebuje: pod domy je zem vždycky
   * a mostovku nízko nad zemí nebo pod ní `deck` nehlásí.
   */
  readonly nodes = new Uint8Array(NODES * NODES);
  private readonly sums = new Uint8Array(NODES * (NODES * NODE / CELL + SPREAD / CELL));
  readonly base = { x: 0, y: 0 };
  private nodesOf = -1;
  private readonly tops = new Float32Array(SIZE * SIZE).fill(-Infinity);
  /** které pole světa je v daném místě mapy vyplněné */
  private readonly heldX = new Float64Array(BLOCKS * BLOCKS).fill(NaN);
  private readonly heldZ = new Float64Array(BLOCKS * BLOCKS);
  /** pole, kterému přibyla nebo zmizela střecha: do nového vyplnění v něm platí starý obsah */
  private readonly dirty = new Uint8Array(BLOCKS * BLOCKS);
  /** střechy dlaždic po polích světa */
  private readonly tiles = new Map<string, Map<number, Boxed[]>>();
  private readonly cross: number[] = [];
  /** rozpracované pole a jeho hotové řádky; do mapy se přepíše až celé */
  private work: { bx: number; bz: number; row: number; deck: boolean; roofs: Boxed[] } | null = null;
  /** zbývalo po posledním `update` něco doplnit? */
  private filling = false;
  private readonly at = { x: NaN, z: NaN };
  private readonly draft = new Float32Array(BLOCK * BLOCK);

  /** `deck` = výška mostovky, která místo kryje, nebo null; `decks` = zasahuje do čtverce vůbec nějaký most? */
  constructor(private readonly deck: (x: number, z: number) => number | null = () => null, private readonly decks: (x: number, z: number, size: number) => boolean = () => true) {}

  set(key: string, roofs: readonly Roof[]): void {
    this.remove(key);
    const m = BLOCK * CELL, blocks = new Map<number, Boxed[]>();
    for (const roof of roofs) {
      const b = boxed(roof);
      for (let bz = Math.floor(b.z0 / m); bz * m < b.z1; bz++) for (let bx = Math.floor(b.x0 / m); bx * m < b.x1; bx++) {
        const id = blockId(bx, bz), list = blocks.get(id);
        if (list) list.push(b); else blocks.set(id, [b]);
      }
    }
    this.tiles.set(key, blocks); this.stale(blocks);
  }
  remove(key: string): void { const b = this.tiles.get(key); this.tiles.delete(key); if (b) this.stale(b); }

  private stale(blocks: ReadonlyMap<number, unknown>): void {
    this.heldX.forEach((bx, i) => { if (blocks.has(blockId(bx, this.heldZ[i]))) this.dirty[i] = 1; });
    if (this.work && blocks.has(blockId(this.work.bx, this.work.bz))) this.work = null;
  }

  /** Doplňuje mapu kolem kamery po malých krocích, nejbližší pole první, nejvýš `ms` za volání (vždy aspoň krok). Vrací false, když je hotovo. */
  update(x: number, z: number, ms = 0.4): boolean {
    const end = performance.now() + ms, jump = SPAN / 4;
    if (Math.abs(x - this.at.x) > jump || Math.abs(z - this.at.z) > jump) this.forget(x, z);
    this.at.x = x; this.at.z = z;
    do this.filling = this.step(x, z); while (this.filling && performance.now() < end);
    return this.filling;
  }

  /** Po skoku jinam by se střechy starého místa do nového vyplnění opakovaly na novém: pole mimo okno se hned vyprázdní. */
  private forget(x: number, z: number): void {
    const m = BLOCK * CELL, cx = Math.round(x / m), cz = Math.round(z / m), half = BLOCKS / 2;
    for (let s = 0; s < BLOCKS * BLOCKS; s++) {
      const bx = this.heldX[s], bz = this.heldZ[s];
      if (Number.isNaN(bx) || (bx >= cx - half && bx < cx + half && bz >= cz - half && bz < cz + half)) continue;
      this.heldX[s] = NaN; this.dirty[s] = 0;
      for (let j = 0; j < BLOCK; j++) {
        const at = (Math.floor(s / BLOCKS) * BLOCK + j) * SIZE + (s % BLOCKS) * BLOCK;
        this.tops.fill(-Infinity, at, at + BLOCK); this.data.fill(0, at * 4, (at + BLOCK) * 4);
      }
    }
    this.version++; this.nodesOf = -1;
  }

  private step(x: number, z: number): boolean {
    const m = BLOCK * CELL, cx = Math.round(x / m), cz = Math.round(z / m), half = BLOCKS / 2;
    let w = this.work;
    if (w && (w.bx < cx - half || w.bx >= cx + half || w.bz < cz - half || w.bz >= cz + half)) w = null; // kamera mezitím odjela
    if (!w) {
      let best = Infinity;
      for (let bx = cx - half; bx < cx + half; bx++) for (let bz = cz - half; bz < cz + half; bz++) {
        const d = Math.hypot((bx + 0.5) * m - x, (bz + 0.5) * m - z);
        if (d < best && (!this.holds(bx, bz) || this.dirty[slot(bx, bz)])) { best = d; w = { bx, bz, row: 0, deck: false, roofs: [] }; }
      }
      this.work = w;
      if (!w) return false;
      w.deck = this.decks(w.bx * m, w.bz * m, m);
      for (const t of this.tiles.values()) { const list = t.get(blockId(w.bx, w.bz)); if (list) w.roofs.push(...list); }
    }
    if (w.row < BLOCK) {
      const to = Math.min(BLOCK, w.row + (w.deck ? ROWS : ROWS * 2));
      this.rows(w.bx * BLOCK, w.bz * BLOCK, w.row, to, w.deck, w.roofs);
      w.row = to;
      return true;
    }
    // zápis do mapy a suchost jsou samostatný krok
    const at = slot(w.bx, w.bz);
    for (let j = 0; j < BLOCK; j++) this.tops.set(this.draft.subarray(j * BLOCK, (j + 1) * BLOCK), (wrap(w.bz * BLOCK) + j) * SIZE + wrap(w.bx * BLOCK));
    this.heldX[at] = w.bx; this.heldZ[at] = w.bz; this.dirty[at] = 0;
    this.shade(w.bx, w.bz);
    this.version++; this.work = null;
    return true;
  }

  /** posune okno terénu za kamerou a po změně mapy ho přepíše; vrací, jestli se uzly přepsaly */
  ground(x: number, z: number): boolean {
    const { base, data } = this, half = GROUND / 2;
    // během plnění stačí přepsat okno po několika polích, ne po každém
    const fresh = this.version - this.nodesOf, near = Math.max(Math.abs(base.x + half - x), Math.abs(base.y + half - z)) <= SHIFT;
    if (near && this.nodesOf >= 0 && (!fresh || (this.filling && fresh < 6))) return false;
    // uzly drží na mřížce světa, aby se okraj při posunu okna nehnul
    base.x = Math.round((x - half) / NODE) * NODE; base.y = Math.round((z - half) / NODE) * NODE; this.nodesOf = this.version;
    // nejdřív součty po řádcích buněk, pak po sloupcích
    const { nodes: out, sums } = this, n = SPREAD / CELL, step = NODE / CELL, gx = base.x / CELL - n / 2, gz = base.y / CELL - n / 2, rows = sums.length / NODES;
    for (let j = 0; j < rows; j++) {
      const row = wrap(gz + j) * SIZE;
      for (let i = 0; i < NODES; i++) { let k = 0; for (let a = 0; a < n; a++) if (data[(row + wrap(gx + i * step + a)) * 4] > 0) k++; sums[j * NODES + i] = k; }
    }
    for (let j = 0; j < NODES; j++) for (let i = 0; i < NODES; i++) { let k = 0; for (let b = 0; b < n; b++) k += sums[(j * step + b) * NODES + i]; out[j * NODES + i] = Math.round(255 * k / (n * n)); }
    return true;
  }

  /** podíl střechy v místě tak, jak ho z uzlů vyhladí shader terénu; okraj střechy = 0,5 */
  cover(x: number, z: number): number {
    const u = (x - this.base.x) / NODE, v = (z - this.base.y) / NODE, i = Math.floor(u + 0.5), j = Math.floor(v + 0.5);
    const w = (f: number) => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2], wx = w(u - i), wz = w(v - j);
    let sum = 0;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) sum += this.nodes[(j + b - 1) * NODES + i + a - 1] / 255 * wx[a] * wz[b];
    return sum;
  }

  private holds(bx: number, bz: number): boolean { const i = slot(bx, bz); return this.heldX[i] === bx && this.heldZ[i] === bz; }

  /** řádky `from` až `to` pole do rozpracované kopie; gx, gz = první buňka pole */
  private rows(gx: number, gz: number, from: number, to: number, deck: boolean, roofs: readonly Boxed[]): void {
    const { draft, cross } = this, x0 = gx * CELL, z0 = gz * CELL;
    for (let j = from; j < to; j++) {
      const z = z0 + (j + 0.5) * CELL, row = j * BLOCK;
      for (let i = 0; i < BLOCK; i++) draft[row + i] = deck ? this.deck(x0 + (i + 0.5) * CELL, z) ?? -Infinity : -Infinity;
      for (const b of roofs) {
        if (z <= b.z0 || z >= b.z1) continue;
        // průsečíky obrysu i děr, mezi lichým a sudým je střecha
        const { top, p, holes } = b.roof;
        cross.length = 0;
        crossings(p, z, cross);
        if (holes) for (const h of holes) crossings(h, z, cross);
        cross.sort((a, c) => a - c);
        for (let k = 0; k + 1 < cross.length; k += 2) for (let i = Math.max(0, Math.ceil((cross[k] - x0) / CELL - 0.5)); i < BLOCK; i++) {
          const x = x0 + (i + 0.5) * CELL;
          if (x >= cross[k + 1]) break;
          const y = typeof top === 'number' ? top : top(x, z);
          if (y !== undefined && y > draft[row + i]) draft[row + i] = y;
        }
      }
    }
  }

  /** Výšky do bajtů a suchost podle vzdálenosti od nejbližší buňky bez střechy, i přes hranici sousedních polí. */
  private shade(bx: number, bz: number): void {
    const { tops, data } = this, n = Math.round(LEAK / CELL);
    for (let j = -n; j < BLOCK + n; j++) for (let i = -n; i < BLOCK + n; i++) {
      const gx = bx * BLOCK + i, gz = bz * BLOCK + j, at = wrap(gz) * SIZE + wrap(gx), y = tops[at];
      let near = y === -Infinity ? 0 : LEAK + CELL / 2;
      if (near) for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) {
        if (tops[wrap(gz + b) * SIZE + wrap(gx + a)] === -Infinity) near = Math.min(near, Math.hypot(a, b) * CELL - CELL / 2);
      }
      const h = y === -Infinity ? 0 : Math.max(1, Math.min(65535, Math.round((y - LOW) / STEP)));
      data[at * 4] = Math.round(255 * Math.min(1, near / LEAK)); data[at * 4 + 1] = h >> 8; data[at * 4 + 2] = h & 255;
    }
  }

  /** Výška střechy nad místem; -Infinity = nic, undefined = mimo vyplněnou mapu. */
  topAt(x: number, z: number): number | undefined {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL), bx = Math.floor(gx / BLOCK), bz = Math.floor(gz / BLOCK);
    return this.holds(bx, bz) ? this.tops[wrap(gz) * SIZE + wrap(gx)] : undefined;
  }

  /** Stojí tu někdo pod střechou? `y` = pata, undefined = mimo mapu. */
  covered(x: number, z: number, y: number): boolean | undefined {
    const top = this.topAt(x, z);
    return top === undefined ? undefined : top - y > OVER;
  }

  /** Jak daleko je oko pod střechou od jejího kraje (m, nejvýš `EDGE`); null = není pod ní nebo mapa ještě není vyplněná. */
  edge(x: number, z: number, eye: number): number | null {
    const over = (px: number, pz: number) => (this.topAt(px, pz) ?? LOW) > eye;
    if (!over(x, z)) return null;
    for (let r = 2; r < EDGE; r += 2) for (let i = 0; i < 8; i++) if (!over(x + Math.sin(i * Math.PI / 4) * r, z + Math.cos(i * Math.PI / 4) * r)) return r - 2;
    return EDGE;
  }
}

const blockId = (bx: number, bz: number): number => (bz + 32768) * 65536 + bx + 32768;
const slot = (bx: number, bz: number): number => (((bz % BLOCKS) + BLOCKS) % BLOCKS) * BLOCKS + ((bx % BLOCKS) + BLOCKS) % BLOCKS;
function crossings(p: ArrayLike<number>, z: number, out: number[]): void {
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const az = p[j + 1], bz = p[i + 1];
    if (az > z !== bz > z) out.push(p[j] + (p[i] - p[j]) * (z - az) / (bz - az));
  }
}

/** Čtení mapy v shaderu; `uRoofAt` = kamera (x, z), w > 0 jen s vyplněnou mapou. */
export const roofGLSL = /* glsl */ `
uniform highp sampler2D uRoof; uniform vec3 uRoofAt;
// výška střechy nad místem (m), bez střechy hluboko pod zemí
float roofTop(vec2 xz) {
  vec2 a = abs(xz - uRoofAt.xy);
  if (uRoofAt.z < 0.5 || max(a.x, a.y) > ${REACH.toFixed(1)}) return -1e4;
  vec4 t = texelFetch(uRoof, ivec2(floor(xz * ${(1 / CELL).toFixed(1)})) & ${SIZE - 1}, 0);
  float h = floor(t.g * 255.0 + 0.5) * 256.0 + floor(t.b * 255.0 + 0.5);
  return h < 0.5 ? -1e4 : h * ${STEP} + ${LOW.toFixed(1)};
}
// kapka nebo vločka pod střechou: kryté je její místo i to, odkud ji přinesl vítr (nejvýš ${LEAK} m), takže na návětrném kraji zatéká
bool underRoof(vec3 p, vec2 drift) {
  float up = roofTop(p.xz) - p.y;
  if (up <= 0.0) return false;
  vec2 back = drift * up; float l = length(back);
  return roofTop(p.xz - back * min(1.0, ${LEAK.toFixed(1)} / max(l, 0.001))) > p.y;
}
// suchost země 0–1: od kraje střechy dovnitř naroste za ${LEAK} m, na konci mapy plynule zmizí
float roofDry(vec3 p) {
  vec2 a = abs(p.xz - uRoofAt.xy);
  float far = max(a.x, a.y);
  if (uRoofAt.z < 0.5 || far > ${REACH.toFixed(1)}) return 0.0;
  float dry = textureLod(uRoof, p.xz / ${SPAN.toFixed(1)}, 0.0).r;
  if (dry < 0.004 || roofTop(p.xz) - p.y < ${OVER}) return 0.0;
  return dry * (1.0 - smoothstep(${(REACH - 8).toFixed(1)}, ${REACH.toFixed(1)}, far));
}`;

/** uzly okna do tabulky země, čtyři v texelu */
export function putRoofNodes(nodes: Uint8Array): void {
  for (let i = 0; i < nodes.length; i++) groundTable.data[ROOF_AT * 4 + i] = nodes[i] / 255;
  groundTable.touch(ROOF_AT, nodes.length / 4);
}

/** suchost terénu 0–1 z tabulky země: od okraje střechy, který jde rovně, dovnitř naroste asi za metr */
export const roofGroundGLSL = /* glsl */ `${groundTableGLSL}
uniform vec2 uRoofBase;
float roofNode(ivec2 c) { int i = c.y * ${NODES} + c.x; return groundTable(${ROOF_AT} + i / 4)[i & 3]; }
float roofDryGround(vec2 xz) {
  vec2 a = abs(xz - uRoofAt.xy);
  float far = max(a.x, a.y);
  if (uRoofAt.z < 0.5 || far > ${(GROUND / 2 - SHIFT - NODE).toFixed(1)}) return 0.0;
  // hladké váhy přes 3 × 3 uzly: s přímou interpolací kreslila mřížka na okraji pravidelné vlnky
  vec2 q = (xz - uRoofBase) / ${NODE.toFixed(1)}; ivec2 c = clamp(ivec2(floor(q + 0.5)), ivec2(1), ivec2(${NODES - 2}));
  vec2 f = q - vec2(c), lo = 0.5 * (0.5 - f) * (0.5 - f), mid = 0.75 - f * f, hi = 0.5 * (0.5 + f) * (0.5 + f);
  float dry = 0.0;
  for (int y = -1; y <= 1; y++) dry += (y < 0 ? lo.y : y > 0 ? hi.y : mid.y) * (roofNode(c + ivec2(-1, y)) * lo.x + roofNode(c + ivec2(0, y)) * mid.x + roofNode(c + ivec2(1, y)) * hi.x);
  // sníh a voda zafoukají nestejně hluboko, jen o pár centimetrů a bez pravidelné vlny
  dry += 0.012 * (sin(xz.x * 0.41 + 2.0 * sin(xz.y * 0.23)) + sin(xz.y * 0.67 + 1.7 * sin(xz.x * 0.31)));
  return clamp((dry - 0.45) / 0.27, 0.0, 1.0) * (1.0 - smoothstep(${(GROUND / 2 - SHIFT - NODE - 8).toFixed(1)}, ${(GROUND / 2 - SHIFT - NODE).toFixed(1)}, far));
}`;
