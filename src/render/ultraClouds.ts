// Malé osamělé mraky v Ultra: ze vzoru mraků pozná, které vršky jsou nad daným prahem samostatný ostrůvek, a spočítá, jakou část kotouče Slunce mraky kryjí.
import { BEND, CLOUD_BASE, CLOUD_SIZE, CLOUD_TILE, cloudThreshold, DEEP_HEIGHT, DEEP_STEPS, DETAIL, DETAIL_FREQ, EDGE } from '../city/clouds';
import { smoothstep } from '../core/util';

/** nejmenší půdorys velkého mraku v bodech vzoru (bod = 35 × 35 m, tedy asi 0,5 km²) */
export const MIN_CLOUD = 400;

/**
 * Plošné otevření vzoru s opakujícími se okraji: každý bod dostane nejvyšší hladinu, nad kterou je jeho kopec aspoň `min` bodů velký.
 * Bod patří při prahu P k ostrůvku, když hodnota > P > hladina; v ostatních bodech se hladina rovná hodnotě nebo leží nad prahem.
 */
export function openLevels(v: Uint8Array, min = MIN_CLOUD): Uint8Array {
  const n = v.length, size = Math.sqrt(n), order = new Uint32Array(n), upTo = new Uint32Array(256);
  for (const x of v) upTo[x]++;
  for (let i = 1; i < 256; i++) upTo[i] += upTo[i - 1];
  for (let i = n - 1; i >= 0; i--) order[--upTo[v[i]]] = i;
  // od nejvyšších bodů spojuje sousedy; kořen kopce je vždy jeho zatím nejnižší bod
  const root = new Int32Array(n).fill(-1), below = new Int32Array(n), count = new Uint32Array(n);
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let k = n - 1; k >= 0; k--) {
    const i = order[k], x = i % size, row = i - x;
    root[i] = below[i] = i; count[i] = 1;
    for (const j of [row + (x + 1) % size, row + (x + size - 1) % size, (i + size) % n, (i + n - size) % n]) {
      if (root[j] < 0) continue;
      const r = find(j);
      if (r !== i) { root[r] = below[r] = i; count[i] += count[r]; }
    }
  }
  const out = new Uint8Array(n);
  for (const i of order) out[i] = below[i] !== i && count[i] < min ? out[below[i]] : v[i];
  return out;
}

/** dosah hladiny za okraj ostrůvku v bodech vzoru, nejmenší výška vršku, který ji předává, a o kolik leží hladina jinde nad vzorem */
const REACH = 4, MIN_TOP = 2, ABOVE = 40;

/**
 * Hladina pro shader: ostrůvek ji předá i nižším bodům kolem sebe, aby se řidší podoba neměnila v půlce jeho měkkého okraje
 * (hranice tam kreslila svislé čáry a tenký lem). Ostatní body mají hladinu nad vlastní hodnotou, takže k ostrůvku nepatří při žádném prahu,
 * při kterém jsou vidět. Nakonec ji vyhladí průměr 3 × 3, pod vlastní hladinu bodu ale neklesne, aby velký mrak u hranice neprořídl;
 * okraje vzoru se opakují.
 */
export function spreadLevels(v: Uint8Array, level = openLevels(v)): Uint8Array {
  const size = Math.sqrt(v.length), wrap = (x: number) => (x + size) % size, near: [number, number][] = [];
  for (let b = -REACH; b <= REACH; b++) for (let a = -REACH; a <= REACH; a++) if (a * a + b * b <= REACH * REACH) near.push([a, b]);
  // vršky se rozdávají do okolí, nižší hladina má přednost
  const wide = new Uint16Array(v.length).fill(256);
  for (let j = 0; j < v.length; j++) {
    if (v[j] - level[j] < MIN_TOP) continue;
    const x = j % size, y = (j - x) / size;
    for (const [a, b] of near) {
      const i = wrap(y + b) * size + wrap(x + a);
      if (v[i] <= level[j] && level[j] < wide[i]) wide[i] = level[j];
    }
  }
  for (let i = 0; i < v.length; i++) wide[i] = v[i] > level[i] ? level[i] : wide[i] < 256 ? wide[i] : Math.min(255, v[i] + ABOVE);
  const out = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) {
    const x = i % size, y = (i - x) / size;
    let sum = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += wide[wrap(y + b) * size + wrap(x + a)];
    out[i] = Math.max(level[i], Math.round(sum / 9));
  }
  return out;
}

/** dvojice pro texturu: vzor a hladina ostrůvků i s okolím */
export function cloudIsles(v: Uint8Array): Uint8Array {
  const level = spreadLevels(v), out = new Uint8Array(v.length * 2);
  for (let i = 0; i < v.length; i++) { out[2 * i] = v[i]; out[2 * i + 1] = level[i]; }
  return out;
}

/** vzor se zmenšenými podobami (mipmapy) za sebou v jednom poli a začátky jednotlivých velikostí; `step` = počet složek v bodě, `at` = která */
function mipmaps(data: Uint8Array, step = 1, at = 0): Float32Array {
  const out = new Float32Array(MIP_START[MIPS]);
  for (let i = 0; i < CLOUD_SIZE * CLOUD_SIZE; i++) out[i] = data[i * step + at] / 255;
  for (let m = 1; m < MIPS; m++) {
    const n = CLOUD_SIZE >> (m - 1), h = n >> 1, a = MIP_START[m - 1], b = MIP_START[m];
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const i = a + 2 * y * n + 2 * x; out[b + y * h + x] = (out[i] + out[i + 1] + out[i + n] + out[i + n + 1]) / 4; }
  }
  return out;
}
const MIPS = Math.log2(CLOUD_SIZE) + 1, MIP_START = [0];
for (let m = 0; m < MIPS; m++) MIP_START.push(MIP_START[m] + (CLOUD_SIZE >> m) ** 2);

/** bilineární čtení jedné velikosti s opakováním vzoru */
function flat(t: Float32Array, m: number, u: number, v: number): number {
  const n = CLOUD_SIZE >> m, k = n - 1, x = (u - Math.floor(u)) * n + k + 0.5, y = (v - Math.floor(v)) * n + k + 0.5; // o celý vzor dál, ať není nic záporné
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, r0 = MIP_START[m] + (y0 & k) * n, r1 = MIP_START[m] + ((y0 + 1) & k) * n, c0 = x0 & k, c1 = (x0 + 1) & k;
  return (t[r0 + c0] * (1 - fx) + t[r0 + c1] * fx) * (1 - fy) + (t[r1 + c0] * (1 - fx) + t[r1 + c1] * fx) * fy;
}
/** čtení jako `textureLod` */
function read(t: Float32Array, u: number, v: number, lod: number): number {
  const l = Math.min(MIPS - 1, lod), m = l | 0, a = flat(t, m, u, v);
  return l === m ? a : a + (flat(t, m + 1, u, v) - a) * (l - m);
}

/** poloměr kotouče Slunce i Měsíce na obloze v radiánech (shader oblohy ho kreslí asi 0,9°) */
const DISC = 0.0158;
/** místa na kotouči [doprava, nahoru] v jeho poloměrech: osm blíž středu a šestnáct u kraje, každé zastupuje stejný díl plochy; pootočení je rozloží do různých výšek */
const SPOTS = [...ring(8, 0.408, 0.2), ...ring(16, 0.816, 0.55)];
/** kolika vrstvami kupy projde každý paprsek; počet je pevný, jinak by světlo při pohybu Slunce přeskočilo */
const SUN_STEPS = DEEP_STEPS / 2;
/** kolikátinu míst přepočítá jedno volání a do jakého posunu paprsku v mracích (m) to stačí */
const TURNS = 4, NEAR_MOVE = 4;
function ring(n: number, far: number, from: number): number[][] {
  return Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI + from; return [far * Math.cos(a), far * Math.sin(a)]; });
}

/**
 * Jaká část kotouče Slunce (v noci Měsíce) je za mrakem, 0–1: podle toho v Ultra slábne přímé světlo. Od každého místa kotouče jde
 * paprsek celou výškou kupy se stejným vzorcem jako `cloudField` v `city/clouds.ts`, jen s polovinou vrstev. Shodu se shaderem hlídá test.
 * Mrak se za snímek posune o decimetry, volání proto přepočítá jen každé čtvrté místo kotouče; po větší změně (přesun, jiný směr světla nebo počasí) hned všechna.
 */
export function sunCover(noise: Uint8Array, isles: Uint8Array) {
  const pattern = mipmaps(isles, 2, 0), level = mipmaps(isles, 2, 1), fine = mipmaps(noise);
  const hidden = new Float64Array(SPOTS.length), last = { x: NaN, z: NaN, topX: NaN, topZ: NaN, up: NaN, cloud: NaN };
  let turn = 0;
  return (cam: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, off: { x: number; z: number }, cloud: number): number => {
    const th = cloudThreshold(cloud), up = Math.max(400, CLOUD_BASE - cam.y), across = Math.max(1e-6, Math.hypot(d.x, d.z));
    // kudy paprsek ze středu kotouče do mraků vstupuje a kudy vychází; samotný vstup může být stejný i při jiném směru a oba i z jiné výšky
    const low = up / (Math.max(d.y, 0) + BEND), top = low * (1 + DEEP_HEIGHT / up), x = cam.x - off.x + d.x * low, z = cam.z - off.z + d.z * low, topX = cam.x - off.x + d.x * top, topZ = cam.z - off.z + d.z * top;
    const all = !(Math.hypot(x - last.x, z - last.z) < NEAR_MOVE && Math.hypot(topX - last.topX, topZ - last.topZ) < NEAR_MOVE && Math.abs(up - last.up) < NEAR_MOVE && Math.abs(cloud - last.cloud) < 0.01);
    last.x = x; last.z = z; last.topX = topX; last.topZ = topZ; last.up = up; last.cloud = cloud; turn = (turn + 1) % TURNS;
    for (let k = all ? 0 : turn; k < SPOTS.length; k += all ? 1 : TURNS) {
      const [a, b] = SPOTS[k], side = a * DISC / across, tilt = 1 - b * DISC * d.y / across, y = d.y + b * DISC * across;
      const slope = 1 / (Math.max(y, 0) + BEND), lod = Math.max(0, Math.log2(up * slope * slope * 0.00004));
      const dx = (d.x * tilt - d.z * side) * slope / CLOUD_TILE, dz = (d.z * tilt + d.x * side) * slope / CLOUD_TILE;
      const dim = DEEP_STEPS / SUN_STEPS * 0.55 * Math.min(slope, 3) * 0.37, full = 1.61 / dim;
      let thick = 0;
      // od `full` je krytí úplné a zbytek paprsku nic nezmění
      for (let i = 0; i < SUN_STEPS && thick < full; i++) {
        const high = (i + 0.5) / SUN_STEPS, far = up + high * DEEP_HEIGHT;
        const u = (cam.x - off.x) / CLOUD_TILE + dx * far, v = (cam.z - off.z) / CLOUD_TILE + dz * far, r = read(pattern, u, v, lod), core = r - th;
        if (core < -0.18) continue;
        const g = read(level, u, v, lod), small = smoothstep(-0.03, 0.08, th - g), torn = small * smoothstep(-0.1, -0.02, core), shift = 0.3 * high * small;
        // drobný šum se čte jen tam, kde může o hustotě rozhodnout
        const soft = EDGE * 0.85 + 0.25 * small, edge = DETAIL + 0.4 * torn, crumb = 0.09 * high + 0.2 * torn, base = core - 0.4 * small * Math.max(0, r - g) - (0.3 + 1.5 * small) * high * high;
        if (base + (edge + crumb) / 2 <= -0.05) continue;
        let m = 1;
        if (base - (edge + crumb) / 2 < soft) m = smoothstep(-0.05, soft, base + (read(fine, u * DETAIL_FREQ + shift, v * DETAIL_FREQ - shift, lod + 2.3) - 0.5) * edge
          + (read(fine, u * 17 + high * 0.21, v * 17 + high * 0.21, lod + 4.1) - 0.5) * crumb);
        thick += m * (1 - 0.75 * small);
      }
      hidden[k] = smoothstep(0.02, 0.8, 1 - Math.exp(-thick * dim));
    }
    let sum = 0;
    for (const h of hidden) sum += h;
    return sum / hidden.length;
  };
}
