// Kdo co má na sobě: dva stejně oblečení běžci se nesmějí potkat do 10 m, ani v protisměru nebo za obrátkou.
// Vzhled se vybírá jednou, když běžec přijde do dohledu, a drží se ho. Proto se porovnávají i místa, kudy oba teprve poběží.

/** krok předpovědi (s), na jak dlouho dopředu se počítá a kolik z ní musí při porovnání zbývat */
const STEP = 2.5, POINTS = 41, AHEAD = 28;
/** 10 m a rezerva na stopu mimo osu trati */
export const OUTFIT_GAP = 14.5;
/** víc různých obleků jeden směr nezabere, aby na protisměr zbyly jiné */
const ENOUGH = 20;
/** stejná barva svršku se vedle sebe nemá opakovat, pokud to počet barev dovolí */
const SHIRT_GAP = 10;

export interface Dressed { outfit: number; path: RunnerPath }
export interface RunnerPath { from: number; xz: Float32Array }

/** Dráha od `second` (skutečné sekundy závodu); `at` dá místo za daný počet sekund od téhož okamžiku. */
export function runnerPath(second: number, at: (after: number) => { x: number; z: number }): RunnerPath {
  const from = Math.floor(second / STEP), xz = new Float32Array(POINTS * 2);
  for (let i = 0; i < POINTS; i++) {
    const p = at((from + i) * STEP - second);
    xz[i * 2] = p.x; xz[i * 2 + 1] = p.z;
  }
  return { from, xz };
}
/** předpověď už nesahá dost daleko dopředu, nebo se hodiny vrátily */
export const pathExpired = (p: RunnerPath, second: number): boolean => {
  const at = Math.floor(second / STEP) - p.from;
  return at < 0 || at > POINTS - 1 - AHEAD;
};

/** Nejmenší vzdálenost dvou běžců od `second` do konce společné předpovědi. */
export function closestMeeting(a: RunnerPath, b: RunnerPath, second: number): number {
  const first = Math.max(a.from, b.from, Math.floor(second / STEP)), last = Math.min(a.from, b.from) + POINTS - 1;
  let best = Infinity, px = 0, pz = 0;
  for (let k = first; k <= last; k++) {
    const i = (k - a.from) * 2, j = (k - b.from) * 2, x = a.xz[i] - b.xz[j], z = a.xz[i + 1] - b.xz[j + 1];
    let d = x * x + z * z;
    if (k > first) {
      // mezi vzorky se protiběžci minou, proto nejbližší bod celé úsečky
      const dx = x - px, dz = z - pz, l = dx * dx + dz * dz;
      if (l > 0) { const t = Math.max(0, Math.min(1, -(px * dx + pz * dz) / l)); d = Math.min(d, (px + t * dx) ** 2 + (pz + t * dz) ** 2); }
    }
    if (d < best) best = d;
    px = x; pz = z;
  }
  return Math.sqrt(best);
}

/** Vzdálenost dvou běžců právě teď; kdo na trati není, je nekonečně daleko. */
function apart(a: RunnerPath, b: RunnerPath, second: number): number {
  const k = Math.floor(second / STEP), i = (k - a.from) * 2, j = (k - b.from) * 2;
  const d = Math.hypot(a.xz[i] - b.xz[j], a.xz[i + 1] - b.xz[j + 1]);
  return d >= 0 ? d : Infinity;
}

/** Číslo obleku pro nového běžce. Bez volného obleku dostane ten, jehož nositele potká nejdál.
 * Obleky se zbytkem po dělení `shirts` stejným mají stejnou barvu svršku. */
export function pickOutfit(rank: number, path: RunnerPath, second: number, others: Iterable<Dressed>, count: number, shirts = count): number {
  const near = new Float32Array(count).fill(Infinity), used = new Uint8Array(count), shirt = new Float32Array(shirts).fill(SHIRT_GAP);
  for (const o of others) {
    used[o.outfit] = 1;
    shirt[o.outfit % shirts] = Math.min(shirt[o.outfit % shirts], apart(path, o.path, second));
    near[o.outfit] = Math.min(near[o.outfit], closestMeeting(path, o.path, second));
  }
  let mine = 0;
  for (let i = 0; i < count; i++) if (used[i] && near[i] >= OUTFIT_GAP) mine++;
  // promíchané pořadí: sousední čísla nezačínají u podobných obleků
  const start = (Math.imul(rank + 1, 0x9e3779b1) >>> 0) % count;
  let free = -1, far = 0, best = -1;
  for (let i = 0; i < count; i++) {
    const k = (start + i) % count;
    if (near[k] > near[far]) far = k;
    if (near[k] < OUTFIT_GAP) continue;
    if (mine < ENOUGH || used[k]) { if (best < 0 || shirt[k % shirts] > shirt[best % shirts]) best = k; }
    else if (free < 0) free = k;
  }
  if (best >= 0) return best;
  return free >= 0 ? free : far;
}
