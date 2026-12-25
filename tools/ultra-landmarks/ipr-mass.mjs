// Zhuštěná hmota areálu z modelu IPR Praha pro vlastní model památky: svařené vrcholy v decimetrech, trojúhelníky střech a stěn.
// Vstup je JSON z ipr-ram.ts. Použití: node tools/ultra-landmarks/ipr-mass.mjs vstup.json výstup.ts NÁZEV posunX,posunY [x0,x1,z0,z1,minY …]
// Každá další pětice (v souřadnicích vstupu) vynechá plochy, které leží celé v obdélníku a sahají nad minY (věže a průčelí s vlastním tvarem).
// Stěny stojící na terénu IPR (pata do 9,4 m) se prodlouží pod zem, nízké podezdívky se vynechají.
import { readFileSync, writeFileSync } from 'node:fs';

const [file, out, name, off, ...cuts] = process.argv.slice(2), boxes = cuts.map((c) => c.split(',').map(Number));
const [dx, dy] = off.split(',').map(Number);
const index = new Map(), v = [], roof = [], wall = [], facets = [];
const weld = (p) => { const q = [Math.round((p[0] + dx) * 10), p[1] === -Infinity ? -999 : Math.round((p[1] - dy) * 10), Math.round(p[2] * 10)], key = q.join(); let i = index.get(key); if (i === undefined) { index.set(key, (i = v.length / 3)); v.push(...q); } return i; };
for (const f of JSON.parse(readFileSync(file, 'utf8'))) {
  if (f.type !== 'Strecha' && f.type !== 'Stena') continue;
  const all = f.tris.flat(), top = Math.max(...all.map((p) => p[1]));
  if (boxes.some(([x0, x1, z0, z1, y]) => top > y && all.every((p) => p[0] >= x0 && p[0] <= x1 && p[2] >= z0 && p[2] <= z1))) continue;
  const low = Math.min(...all.map((p) => p[1])), sunk = f.type === 'Stena' && low < 9.4;
  if (sunk && top - low < 2.5 && top < 9.4) continue;
  const first = wall.length;
  for (const u of f.tris) {
    const t = sunk ? u.map((p) => p[1] < low + 0.5 ? [p[0], -Infinity, p[2]] : p) : u;
    const [a, b, c] = t.map(weld); if (a === b || b === c || a === c) continue;
    if (f.type === 'Stena') { wall.push(a, b, c); continue; }
    // střecha vždy obíhá při pohledu shora proti směru hodin
    const [A, B, C] = [a, b, c].map((i) => v.slice(i * 3, i * 3 + 3)), up = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
    if (Math.abs(up) < 2) continue; roof.push(a, ...(up > 0 ? [b, c] : [c, b]));
  }
  if (wall.length > first) facets.push([first, wall.length]);
}
// Stěna pod volným okrajem střechy míří od budovy ven; několik ploch IPR obíhá opačně.
const edges = new Map(), key = (a, b) => `${Math.min(a, b)},${Math.max(a, b)}`, P = (i) => v.slice(i * 3, i * 3 + 3); let turned = 0;
for (let i = 0; i < roof.length; i += 3) for (let j = 0; j < 3; j++) { const a = roof[i + j], b = roof[i + (j + 1) % 3], k = key(a, b); edges.set(k, edges.has(k) ? null : [a, b]); }
for (const [i0, i1] of facets) {
  let vote = 0;
  for (let i = i0; i < i1; i += 3) for (let j = 0; j < 3; j++) {
    const e = edges.get(key(wall[i + j], wall[i + (j + 1) % 3])); if (!e) continue;
    const [A, B] = e.map(P), C = P(wall[i + (j + 2) % 3]), [p, q, r] = [0, 1, 2].map((k) => P(wall[i + k])); if (C[1] >= Math.min(A[1], B[1])) continue;
    const nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]), nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); vote += Math.sign(nx * (A[2] - B[2]) + nz * (B[0] - A[0]));
  }
  if (vote < 0) { turned++; for (let i = i0; i < i1; i += 3) [wall[i + 1], wall[i + 2]] = [wall[i + 2], wall[i + 1]]; }
}
const row = (list) => { const lines = []; for (let i = 0; i < list.length; i += 45) lines.push('  ' + list.slice(i, i + 45).join(',') + ','); return lines.join('\n'); };
writeFileSync(out, `// Vygenerováno z 3D modelu IPR Praha (CC BY 4.0) nástrojem tools/ultra-landmarks/ipr-mass.mjs; ručně neupravovat.\n/** vrcholy [x, y, z] v decimetrech v rámci památky; y = −999 je pata zdi pod terénem */\nexport const ${name} = {\n v: [\n${row(v)}\n ],\n roof: [\n${row(roof)}\n ],\n wall: [\n${row(wall)}\n ],\n};\n`);
console.log(`vrcholy ${v.length / 3}, střechy ${roof.length / 3}, stěny ${wall.length / 3} trojúhelníků, otočené stěny ${turned}`);
