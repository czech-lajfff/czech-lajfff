// Původní plná (nerozdělená) maska vody a značení úseků řeky: předloha, se kterou se v testech porovnává
// řídký rastr po blocích z src/world/riverPools.mjs. Neupravovat, výsledek musí zůstat bit po bitu shodný.
import { extendLine, gridSize, rasterLine, rasterRings } from '../../src/world/riverPools.mjs';

const BARRIER = 254;
const ABSORB = 80;

/**
 * Maska vody: sjednocení ploch (každá plocha even-odd se svými dírami). Vrací Uint8Array (1 = voda).
 */
export function rasterWater(bbox, cell, areas) {
  const { nx, nz } = gridSize(bbox, cell);
  const data = new Uint8Array(nx * nz);
  for (const a of areas) rasterRings([a.p, ...(a.holes ?? [])], bbox, cell, nx, nz, (i) => { data[i] = 1; });
  return data;
}

/**
 * Označí úseky řeky v masce vody.
 * @param mask Uint8Array (nenulové = voda), nemění se
 * @param cuts řezy [{ p: [x, z, ...], ext? }] (ext = prodloužení konců v m, výchozí 6)
 * @param seeds semínka [{ x, z, pool }] (pool = index úseku od 0, seřazené po proudu)
 * @returns { labels: Uint8Array (0 = není řeka, k + 1 = úsek k), leaks: [{ a, b, x, z }], missing: number[] }
 */
export function labelPools(mask, bbox, cell, cuts, seeds) {
  const { nx, nz } = gridSize(bbox, cell);
  const N = nx * nz;
  const lab = new Uint8Array(N);
  for (let i = 0; i < N; i++) lab[i] = mask[i] ? 255 : 0; // 255 = voda bez úseku
  for (const c of cuts) rasterLine(extendLine(c.p, c.ext ?? 6), bbox, cell, nx, nz, (i) => { if (lab[i]) lab[i] = BARRIER; });
  const leaks = [], missing = [];
  const stack = new Int32Array(N);
  for (const s of seeds) {
    let ix = Math.floor((s.x - bbox.minX) / cell), iz = Math.floor((s.z - bbox.minZ) / cell);
    // semínko na souši (zaokrouhlení rastru): nejbližší voda do 5 buněk
    let start = -1;
    for (let r = 0; r <= 5 && start < 0; r++)
      for (let dz = -r; dz <= r && start < 0; dz++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = ix + dx, z = iz + dz;
          if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
          const v = lab[z * nx + x];
          if (v === 255 || (v && v < BARRIER)) { start = z * nx + x; break; }
        }
    if (start < 0) { missing.push(s.pool); continue; }
    const id = s.pool + 1;
    if (lab[start] === id) continue;
    if (lab[start] !== 255) { leaks.push({ a: id - 1, b: lab[start] - 1, x: s.x, z: s.z }); continue; }
    let sp = 0;
    stack[sp++] = start;
    lab[start] = id;
    while (sp) {
      const i = stack[--sp];
      const x = i % nx;
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < nx - 1 ? i + 1 : -1) : k === 2 ? i - nx : i + nx;
        if (j < 0 || j >= N) continue;
        const v = lab[j];
        if (v === 255) { lab[j] = id; stack[sp++] = j; }
        else if (v && v !== BARRIER && v !== id && leaks.length < 20 && !leaks.some((l) => (l.a === id - 1 && l.b === v - 1) || (l.b === id - 1 && l.a === v - 1)))
          leaks.push({ a: id - 1, b: v - 1, x: bbox.minX + ((j % nx) + 0.5) * cell, z: bbox.minZ + (Math.floor(j / nx) + 0.5) * cell });
      }
    }
  }
  // bariéry a komory mezi vraty: převezmou úsek souseda s nejnižším indexem (horní voda); vlny BFS v pořadí
  // indexů → deterministické; nejvýš ABSORB buněk od řeky (komora, ne celý úsek bez semínka)
  let front = [];
  const nb = (i, f) => { const x = i % nx; if (x > 0) f(i - 1); if (x < nx - 1) f(i + 1); if (i >= nx) f(i - nx); if (i + nx < N) f(i + nx); };
  for (let i = 0; i < N; i++) {
    const v = lab[i];
    if (v !== BARRIER && v !== 255) continue;
    let near = false;
    nb(i, (j) => { const w = lab[j]; if (w && w < BARRIER) near = true; });
    if (near) front.push(i);
  }
  for (let wave = 0; wave < ABSORB && front.length; wave++) {
    const upd = [];
    for (const i of front) {
      let best = 0;
      nb(i, (j) => { const w = lab[j]; if (w && w < BARRIER && (!best || w < best)) best = w; });
      if (best) upd.push(i, best);
    }
    const next = [];
    for (let k = 0; k < upd.length; k += 2) lab[upd[k]] = upd[k + 1];
    for (let k = 0; k < upd.length; k += 2) nb(upd[k], (j) => { const w = lab[j]; if (w === BARRIER || w === 255) { lab[j] = 253; next.push(j); } });
    for (const j of next) lab[j] = 255; // dočasná značka jen kvůli duplicitám ve frontě
    next.sort((p, q) => p - q);
    front = next;
  }
  // co zbylo (rybníky, tůně, bariéry mimo řeku): není řeka
  for (let i = 0; i < N; i++) if (lab[i] >= BARRIER) lab[i] = 0;
  return { labels: lab, nx, nz, leaks, missing };
}
