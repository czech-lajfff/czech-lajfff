// Kolize skutečného města v enginu: stavba po částech, odebírání, přesnost a paměť.
// Spuštění: npm run mesto [-- výstup.json] (čte zdroje hry a public/data, kořenové node_modules nepotřebuje)
import { readFileSync, writeFileSync } from 'node:fs';
import { Collision, type Seg } from '../../src/world/Collision';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
// @ts-ignore laboratoř je v čistém JS
import { hookWasmMemory } from './src/common.mjs';
// @ts-ignore
import { VARIANTS } from './src/variants.mjs';
// @ts-ignore
import { CAR, SURF, V, rng } from './src/spec.mjs';

const wasm = hookWasmMemory();
const terrain = decodeTerrain(readFileSync('../../public/data/terrain.bin')) as any;
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const col = new Collision({ bbox: { minX: terrain.x0, minZ: terrain.z0, maxX: terrain.x0 + (terrain.nx - 1) * terrain.cell, maxZ: terrain.z0 + (terrain.nz - 1) * terrain.cell }, heightAt: height, water: { pool: () => 0, levelAt: () => 0 } } as any, { walls: [], deckAt: () => null } as any);
const quant = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return +(s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0).toFixed(3); };
const stat = (a: number[]) => ({ median: quant(a, 0.5), p95: quant(a, 0.95), max: quant(a, 1), n: a.length });

const T = 500, tiles: string[] = [];
for (let tx = -3; tx <= 2; tx++) for (let tz = -2; tz <= 1; tz++) {
  let t; try { t = decodeTile(readFileSync(`../../public/data/world/t_${tx}_${tz}.bin`)); } catch { continue; }
  const infos = t.buildings.map((rec: any) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < rec.p.length; i += 2) { const h = height(rec.p[i], rec.p[i + 1]); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return { rec, base: lo + (rec.minH ?? 0), top: hi + rec.h };
  });
  col.addTile(`${tx}_${tz}`, infos, t.roads); tiles.push(`${tx}_${tz}`);
}

/** stěny jako dvojice trojúhelníků; Jolt zadní strany v kolizi vynechává, proto pro něj oba směry */
function wallMesh(segs: Seg[], both: boolean) {
  const v = new Float32Array(segs.length * 12), idx: number[] = [];
  segs.forEach((s, i) => {
    v.set([s.ax, s.base - 1, s.az, s.bx, s.base - 1, s.bz, s.bx, s.topB ?? s.top, s.bz, s.ax, s.top, s.az], i * 12);
    const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3);
    if (both) idx.push(a, a + 2, a + 1, a, a + 3, a + 2);
  });
  return [v, new Uint32Array(idx)] as const;
}
function field(cx: number, cz: number, n: number, step: number) {
  const h = new Float32Array(n * n), size = (n - 1) * step;
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) h[iz * n + ix] = col.groundAt(cx - size / 2 + ix * step, cz - size / 2 + iz * step).y;
  return { n, size, heights: h, center: [cx, 0, cz] };
}
const box = (lab: any, s: Seg) => {
  const len = Math.hypot(s.bx - s.ax, s.bz - s.az), hy = Math.min(40, (s.top - s.base) / 2);
  return len < 0.3 ? null : lab.staticShape({ shape: 'box', half: [len / 2, hy, 0.2], pos: [(s.ax + s.bx) / 2, s.base + hy, (s.az + s.bz) / 2], quat: V.yaw(-Math.atan2(s.bz - s.az, s.bx - s.ax)) });
};
/** úseky, jejichž střed leží v čtverci (každý patří právě jedné části) */
const inSquare = (x: number, z: number, size: number) => {
  const segs = new Set(col.segmentsNear(x + size / 2, z + size / 2, size * 0.75));
  return [...segs].filter((s) => { const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2; return mx >= x && mx < x + size && mz >= z && mz < z + size; });
};
// trasa auta městem: 1,6 km po 10 m přes Staré a Nové Město
const path = Array.from({ length: 160 }, (_, i) => [-600 + i * 7, -300 + i * 4 + 60 * Math.sin(i / 9)] as const);

const strategies: Record<string, (lab: any, both: boolean) => { move(x: number, z: number): { prep: number; add: number; built: number }; count(): number }> = {
  // dnešní způsob hry: kvádr na úsek a výškové pole kolem hráče, přestavba po 10 m
  ...Object.fromEntries([36, 100].map((R) => [`kvadry-${R}m`, (lab: any) => {
    const walls = new Map<Seg, any>(); let ground: any;
    return { count: () => walls.size, move(x: number, z: number) {
      const t0 = performance.now(), step = R > 50 ? 4 : 3, f = field(x, z, 2 * Math.ceil(R / step) + 2, step), segs = new Set(col.segmentsNear(x, z, R)), t1 = performance.now();
      if (ground) lab.removeStatic(ground);
      ground = lab.heightfield(f); let built = 0;
      for (const [s, c] of walls) if (!segs.has(s)) { if (c) lab.removeStatic(c); walls.delete(s); }
      for (const s of segs) if (!walls.has(s)) { walls.set(s, box(lab, s)); built++; }
      return { prep: t1 - t0, add: performance.now() - t1, built };
    } };
  }])),
  // části 64 m: jedna síť stěn a jedno výškové pole po 2 m, dosah 100 m; nejvýš jedna část na zavolání
  'casti-64m': (lab: any, both: boolean) => {
    const S = 64, R = 100, live = new Map<string, any[]>();
    return { count: () => live.size, move(x: number, z: number) {
      let prep = 0, add = 0, built = 0;
      for (const [k, c] of live) { const [ix, iz] = k.split(',').map(Number); if (Math.hypot(Math.max(0, Math.abs(ix * S + 32 - x) - 32), Math.max(0, Math.abs(iz * S + 32 - z) - 32)) > R + 24) { const t = performance.now(); c.forEach((b) => lab.removeStatic(b)); live.delete(k); add += performance.now() - t; } }
      const want: [number, number, number][] = [];
      for (let ix = Math.floor((x - R) / S); ix <= (x + R) / S; ix++) for (let iz = Math.floor((z - R) / S); iz <= (z + R) / S; iz++) {
        const d = Math.hypot(Math.max(0, Math.abs(ix * S + 32 - x) - 32), Math.max(0, Math.abs(iz * S + 32 - z) - 32));
        if (d <= R && !live.has(ix + ',' + iz)) want.push([d, ix, iz]);
      }
      want.sort((a, b) => a[0] - b[0]);
      for (const [, ix, iz] of want.slice(0, live.size ? 1 : 99)) {
        const t0 = performance.now(), f = field(ix * S + 33, iz * S + 33, 34, 2), segs = inSquare(ix * S, iz * S, S), m = wallMesh(segs, both), t1 = performance.now();
        const c = [lab.heightfield(f)]; if (segs.length) c.push(lab.trimesh(...m));
        live.set(ix + ',' + iz, c); built++; prep += t1 - t0; add += performance.now() - t1;
      }
      return { prep, add, built };
    } };
  },
};

const out: any = { node: process.version, dlazdic: tiles.length, strategie: {}, dlazdice500: {}, presnost: {} };
const labs: Record<string, any> = {};
for (const id of ['rapier-vlastni', 'jolt']) labs[id] = await VARIANTS[id].load();
// zahřátí a střídání enginů: první kolo se nepočítá
for (const [name, make] of Object.entries(strategies)) {
  const acc: any = {};
  for (let round = 0; round < 3; round++) for (const id of round % 2 ? ['jolt', 'rapier-vlastni'] : ['rapier-vlastni', 'jolt']) {
    const lab = labs[id].create(VARIANTS[id].opt), s = make(lab, id === 'jolt');
    lab.dynamic({ shape: 'box', half: [0.3, 0.3, 0.3], mass: 10, pos: [path[0][0], 260, path[0][1]] });
    const a = acc[id] ??= { first: [], prep: [], add: [], step: [], built: 0 };
    path.forEach(([x, z], i) => {
      const r = s.move(x, z), t = performance.now(); lab.step(); const st = performance.now() - t;
      if (!round) return;
      if (!i) a.first.push(r.prep + r.add); else if (r.built) { a.prep.push(r.prep); a.add.push(r.add); a.step.push(st); a.built += r.built; }
    });
    a.count = s.count(); lab.free();
  }
  out.strategie[name] = Object.fromEntries(Object.entries(acc).map(([id, a]: any) => [id, { prvni_stavba_ms: stat(a.first).median, priprava_js_ms: stat(a.prep), vlozeni_ms: stat(a.add), krok_po_vlozeni_ms: stat(a.step), tvaru: a.count }]));
}
// celá dlaždice 500 m najednou
for (const id of ['rapier-vlastni', 'jolt']) {
  const add: number[] = [], rem: number[] = [], step: number[] = []; let tris = 0;
  const f = field(-250, -250, 252, 2), segs = inSquare(-500, -500, T), m = wallMesh(segs, id === 'jolt'); tris = m[1].length / 3;
  for (let i = 0; i < 6; i++) {
    const lab = labs[id].create(VARIANTS[id].opt); let t = performance.now();
    const c = [lab.heightfield(f), lab.trimesh(...m)]; const t1 = performance.now(); lab.step(); const t2 = performance.now();
    c.forEach((b) => lab.removeStatic(b)); if (i) { add.push(t1 - t); step.push(t2 - t1); rem.push(performance.now() - t2); } lab.free();
  }
  out.dlazdice500[id] = { usecek: segs.length, trojuhelniku_sten: tris, vlozeni_ms: stat(add), krok_po_vlozeni_ms: stat(step), odebrani_ms: stat(rem) };
}
// přesnost: koule spadlé na zem proti výšce hry, kvádr hozený do zdi a jízda auta přes hranice částí
for (const id of ['rapier-vlastni', 'jolt']) {
  const lab = labs[id].create(VARIANTS[id].opt), s = strategies['casti-64m'](lab, id === 'jolt'), rnd = rng(4);
  for (let i = 0; i < 40; i++) s.move(-60, 20);
  const balls: any[] = [];
  for (let i = 0; i < 300; i++) { const x = -60 + (rnd() - 0.5) * 160, z = 20 + (rnd() - 0.5) * 160, y = col.groundAt(x, z).y; if (!col.resolve(x, z, 0.3, y).hit && !col.inside(x, z, y)) balls.push(lab.dynamic({ shape: 'ball', half: [0.2], mass: 5, pos: [x, y + 0.6, z], angDamp: 4, linDamp: 0.3 })); }
  // auto jede od Staroměstského náměstí volným směrem 4 s a zastaví o nejbližší zeď
  let best = 0, yaw = 0; for (let k = 0; k < 72; k++) { const a = k * Math.PI / 36, d = col.rayDistance(-20, 20, -20 + Math.sin(a) * 90, 20 + Math.cos(a) * 90, height(-20, 20) + 1); if (d > best) { best = d; yaw = a; } }
  const car = lab.vehicle(CAR, { pos: [-20, height(-20, 20) + 0.1, 20], yaw, speed: 14, mu: () => SURF.dlazbaSucho }); let jump = 0, pv = 0, wall = 0;
  for (let i = 0; i < 600; i++) { car.input.throttle = 0.5; lab.step(); const vy = car.body.lin()[1]; if (i > 40 && V.len(car.body.lin()) > 5) jump = Math.max(jump, Math.abs(vy - pv)); pv = vy; const p = car.body.pos(); wall = Math.max(wall, Math.hypot(p[0] + 20, p[2] - 20)); }
  const err = balls.map((b) => { const p = b.pos(); return p[1] - 0.2 - col.groundAt(p[0], p[2]).y; }), p = car.body.pos();
  out.presnost[id] = { kouli: balls.length, propadlo: err.filter((e) => e < -0.5).length, odchylka_vysky_cm: { median: +(quant(err.map(Math.abs), 0.5) * 100).toFixed(1), p95: +(quant(err.map(Math.abs), 0.95) * 100).toFixed(1) }, auto: { volno_m: +best.toFixed(1), ujelo_m: +wall.toFixed(1), uvnitr_domu: col.inside(p[0], p[2], p[1]), nejvetsi_skok_svisle_ms: +jump.toFixed(2) } };
  lab.free();
}
// paměť: trasa tam a zpět, deset průjezdů v jednom světě
for (const id of ['rapier-vlastni', 'jolt']) {
  const lab = labs[id].create(VARIANTS[id].opt), s = strategies['casti-64m'](lab, id === 'jolt'), mem: number[] = [];
  for (let k = 0; k < 10; k++) { for (const [x, z] of k % 2 ? [...path].reverse() : path) { s.move(x, z); lab.step(); } mem.push(+(lab.heap ? lab.heap() / 1048576 : wasm() / 1048576).toFixed(2)); }
  (out.pamet ??= {})[id] = { co: lab.heap ? 'obsazená halda Joltu (MB)' : 'paměť WASM všech enginů (MB)', po_prujezdech: mem }; lab.free();
}
console.log(JSON.stringify(out, null, 1));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
