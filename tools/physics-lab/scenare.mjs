// Odehraje všechny scény ve všech variantách a vypíše výsledky. node scenare.mjs [--json=soubor] [--jen=brzdeni] [--varianta=jolt]
import { writeFileSync } from 'node:fs';
import { CAR, SURF, VAN } from './src/spec.mjs';
import { SCENARIOS, play } from './src/scenarios.mjs';
import { VARIANTS } from './src/variants.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const S = SURF;
export const RUNS = [
  ['brzdeni', 'asfalt sucho, 100 km/h', { surf: S.asfaltSucho }], ['brzdeni', 'asfalt mokro, 80 km/h', { surf: S.asfaltMokro, kmh: 80 }],
  ['brzdeni', 'dlažba sucho, 50 km/h', { surf: S.dlazbaSucho, kmh: 50 }], ['brzdeni', 'dlažba mokro, 50 km/h', { surf: S.dlazbaMokro, kmh: 50 }],
  ['brzdeni', 'sníh zimní, 50 km/h', { surf: S.snih, kmh: 50 }], ['brzdeni', 'sníh letní, 50 km/h', { surf: S.snihLeto, kmh: 50 }],
  ['brzdeni', 'asfalt mokro bez ABS, 80 km/h', { surf: S.asfaltMokro, kmh: 80, abs: false }],
  ['zrychleni', '', {}], ['otoceni', '', {}],
  ['kruh', 'asfalt sucho', { surf: S.asfaltSucho }], ['kruh', 'dlažba mokro', { surf: S.dlazbaMokro }], ['kruh', 'sníh zimní', { surf: S.snih }],
  ['kruh', 'dodávka, asfalt sucho', { surf: S.asfaltSucho, spec: VAN }],
  ['obrubnik', '12 cm, 20 km/h, kolmo', {}], ['obrubnik', '12 cm, 10 km/h, šikmo 60°', { kmh: 10, yaw: Math.PI / 3 }], ['obrubnik', '12 cm, 50 km/h, kolmo', { kmh: 50 }],
  ['dlazba', '50 km/h, ±6 mm', {}], ['dlazba', 'rovina', { rough: 0 }],
  ['smyk', 'mokro, 55 km/h', {}], ['smyk', 'sníh, 40 km/h', { surf: S.snih, kmh: 40 }],
  ['sloupek', '50 km/h', {}], ['sloupek', '130 km/h', { kmh: 130 }],
  ['dveAuta', 'zezadu 50 km/h', {}], ['dveAuta', 'z boku 50 km/h', { side: true }],
  ['prevraceni', 'dodávka, práh boční rychlosti', { spec: VAN, prah: true }], ['prevraceni', 'auto, práh boční rychlosti', { spec: CAR, prah: true }],
  ['kolo', '6 m/s, R 12 m', {}], ['kolo', '4 m/s, R 6 m', { v: 4, R: 6 }], ['koloBrzda', '25 km/h', {}],
  ['chodec', '30 km/h', { kmh: 30 }], ['chodec', '40 km/h', {}], ['chodec', '50 km/h', { kmh: 50 }],
  ['predmety', '50', {}], ['predmety', '200', { n: 200 }], ['stoh', '', {}],
];
const out = [];
for (const [id, label, params] of RUNS) {
  if (arg('jen') && !arg('jen').split(',').includes(id)) continue;
  console.log(`\n${SCENARIOS[id].name}${label ? ' – ' + label : ''}`);
  for (const [vid, v] of Object.entries(VARIANTS)) {
    if (arg('varianta') && arg('varianta') !== vid) continue;
    let r, hash = null;
    try { 
      const E = await v.load(), run = (p) => { const sim = E.create(v.opt), x = play(sim, SCENARIOS[id], p); hash = sim.hash(); sim.free(); return x; };
      if (params.prah) { let k = 3; while (k < 16 && !run({ ...params, v: k }).prevratilo) k += 0.5; r = { prah_ms: k < 16 ? k : null }; } else r = run(params);
    } catch (e) { r = { chyba: String(e?.stack ?? e).slice(0, 400) }; }
    out.push({ scena: id, popis: label, varianta: vid, ...r, hash });
    console.log('  ' + vid.padEnd(18), JSON.stringify(r));
  }
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ kdy: new Date().toISOString(), node: process.version, vysledky: out }, null, 1));
