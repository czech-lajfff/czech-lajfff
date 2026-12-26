// Zóny nočního slavnostního nasvícení památek (src/data/floodlit.ts) z obrysů budov v dlaždicích (OSM): pro každou
// památku nejmenší natočený obdélník kolem všech jejích budov a částí (podle jména, případně id, v okolí bodu `near`),
// rozšířený o 1,5 m. Shader budov (world/floodlight.ts) nasvítí stěny uvnitř zón. Běží offline nad public/data.
// Použití: node tools/floodlit-zones.mjs [--data=public/data] [--out=src/data/floodlit.ts]
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decodeTile, tileFile } from '../src/data/worldCodec.mjs';
import { round1 } from './lib/proj.mjs';

const argv = process.argv.slice(2);
const arg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const DATA = arg('data', 'public/data');
const OUT = arg('out', 'src/data/floodlit.ts');
const MARGIN = 1.5;

/**
 * Nasvícené památky: `names` = jména budov v OSM, `ids` = budovy bez jména, `near` = [x, z, r] omezí výběr na okolí
 * (stejná jména jinde ve městě). Nasvícení Pražského hradu, katedrály, Týnského chrámu a dalších dominant centra.
 */
const SPECS = [
  { name: 'Katedrála sv. Víta', names: ['Katedrála svatého Víta, Václava a Vojtěcha', 'Velká jižní věž katedrály sv. Víta'] },
  { name: 'Pražský hrad: Nový královský palác', ids: [3367557] },
  { name: 'Pražský hrad: západní křídlo', ids: [1052956887] },
  { name: 'Pražský hrad: kostel Všech svatých', names: ['Všech svatých'], near: [-1350, -365, 60] },
  { name: 'Pražský hrad: Rožmberský palác', names: ['Rožmberský palác'] },
  { name: 'Bazilika sv. Jiří', names: ['Bazilika svatého Jiří', 'Jiřský klášter'] },
  // Reflektory na paláci a věži, u brány jen lucerny: https://commons.wikimedia.org/wiki/File:Lobkovic_no%C4%8Dn%C3%AD.JPG
  { name: 'Pražský hrad: Lobkowiczký palác', ids: [3367881] },
  { name: 'Pražský hrad: Černá věž', ids: [422194037] },
  { name: 'Pražský hrad: Staré proboštství', names: ['Staré proboštství'], near: [-1520, -330, 100] },
  { name: 'Arcibiskupský palác', names: ['Arcibiskupský palác'] },
  { name: 'Loreta', names: ['Loreta'], near: [-2120, -200, 100] },
  { name: 'Týnský chrám', names: ['Matka Boží před Týnem'] },
  // jen věž s orlojem, kaple a zbytek severního křídla: domy radnice směrem k domu U Minuty osvětlují jen pouliční lampy
  { name: 'Staroměstská radnice', ids: [391354925, 321115101, 462411198, 481986568, 482235437, 482235438] },
  { name: 'sv. Mikuláš (Staré Město)', names: ['svatý Mikuláš'], near: [-98, -60, 120] },
  { name: 'sv. Mikuláš (Malá Strana)', names: ['svatý Mikuláš', 'Svatomikulášská městská zvonice'], near: [-1280, -50, 100] },
  { name: 'sv. Tomáš', names: ['svatý Tomáš'], near: [-1120, -135, 80] },
  { name: 'Národní divadlo', names: ['Národní divadlo'] },
  { name: 'Národní muzeum', names: ['Historická budova Národního muzea'] },
  { name: 'Rudolfinum', names: ['Rudolfinum'] },
  { name: 'Obecní dům', names: ['Obecní dům'], ids: [482524693, 482524694, 482524695] },
  { name: 'Prašná brána', names: ['Prašná brána'] },
  { name: 'Stavovské divadlo', names: ['Stavovské divadlo'] },
  { name: 'Klementinum: sv. Salvátor', names: ['Nejsvětější Salvátor'] },
  { name: 'Křižovnický klášter', names: ['Klášter křižovníků s červenou hvězdou'] },
  { name: 'Novoměstská radnice', names: ['Novoměstská radnice'] },
  { name: 'Vyšehrad: sv. Petr a Pavel', names: ['svatý Petr a Pavel'], near: [-240, 2565, 100] },
  { name: 'sv. Ludmila', names: ['svatá Ludmila'], ids: [455314027, 455314028], near: [1137, 1338, 60] },
  { name: 'Fantova budova', names: ['Praha hlavní nádraží'], near: [1004, 481, 115] },
];

const index = JSON.parse(await readFile(path.join(DATA, 'world/index.json'), 'utf8'));
const pts = SPECS.map(() => []);
const seen = SPECS.map(() => new Set());
for (const [tx, tz] of index.list) {
  const t = decodeTile(await readFile(path.join(DATA, 'world', tileFile(tx, tz))));
  for (const b of t.buildings) {
    const p = b.p, n = p.length / 2;
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += p[i * 2]; cz += p[i * 2 + 1]; }
    cx /= n; cz /= n;
    SPECS.forEach((s, k) => {
      if (!(s.names?.includes(b.name) || s.ids?.includes(b.id))) return;
      if (s.near && Math.hypot(cx - s.near[0], cz - s.near[1]) > s.near[2]) return;
      // budova přes hranici dlaždic je ve více dlaždicích (stejné id a obrys)
      const key = `${b.id}:${p[0]}:${p[1]}`;
      if (seen[k].has(key)) return;
      seen[k].add(key);
      for (let i = 0; i < n; i++) pts[k].push([p[i * 2], p[i * 2 + 1]]);
    });
  }
}

/** nejmenší natočený obdélník kolem bodů (úhly po 0,5°) */
function obb(points) {
  let best = null;
  for (let a = 0; a < 90; a += 0.5) {
    const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of points) {
      const u = x * c + z * s, v = -x * s + z * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      best = { area, x: um * c - vm * s, z: um * s + vm * c, angle: r, hx: (u1 - u0) / 2 + MARGIN, hz: (v1 - v0) / 2 + MARGIN };
    }
  }
  return best;
}

const rows = [];
SPECS.forEach((s, k) => {
  if (!pts[k].length) { console.warn(`✘ ${s.name}: v datech chybí`); return; }
  const o = obb(pts[k]);
  console.log(`✔ ${s.name}: ${seen[k].size} obrysů, ${(o.hx * 2).toFixed(0)} × ${(o.hz * 2).toFixed(0)} m`);
  rows.push(`  { name: '${s.name}', x: ${round1(o.x)}, z: ${round1(o.z)}, angle: ${Math.round(o.angle * 1e4) / 1e4}, hx: ${round1(o.hx)}, hz: ${round1(o.hz)} },`);
});

await writeFile(OUT, `// Vygenerováno: node tools/floodlit-zones.mjs (needitovat ručně, seznam památek je v nástroji).
// Zóny nočního slavnostního nasvícení památek: natočené obdélníky kolem obrysů budov z OpenStreetMap
// (© přispěvatelé OpenStreetMap, ODbL) v lokálních souřadnicích (geo/proj.ts), angle = natočení osy x zóny
// (rad, kolem osy y od +x k +z), hx a hz = poloviční rozměry (m).

export interface FloodZone { name: string; x: number; z: number; angle: number; hx: number; hz: number }

export const FLOODLIT: FloodZone[] = [
${rows.join('\n')}
];
`);
console.log(`→ ${OUT} (${rows.length} zón)`);
