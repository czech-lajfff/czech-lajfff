// npx vite-node tests/dev/audit-barvy-osm.ts [--all]
// Audit značek v dlaždicích (včetně částí a rozdělených půdorysů, bez deduplikace).
import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { toLatLon } from '../../src/geo/proj';
import { osmColourLimits, osmColourSample, osmMaterialColour } from '../../src/world/facadeColour';

const dir = new URL('../../public/data/world/', import.meta.url);
const { list } = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')) as { list: number[][] };
const all = process.argv.includes('--all');
const tags = ['c', 'rc'] as const;
const frequencies = { c: new Map<string, number>(), rc: new Map<string, number>() };
const central: { id: number; tag: string; raw: string; name?: string; ll: string; rank: number }[] = [];
const metrics = (sample: string) => {
  const { h, s, l } = new Color().setStyle(sample, 'srgb').getHSL({ h: 0, s: 0, l: 0 }, 'srgb');
  return { h, s, l, c: s * (1 - Math.abs(2 * l - 1)) };
};
let n = 0;
for (const [tx, tz] of list) {
  const { buildings } = decodeTile(readFileSync(new URL(tileFile(tx, tz), dir)));
  for (const b of buildings) {
    n++;
    for (const tag of tags) {
      const raw = b[tag]?.trim().toLowerCase();
      if (!raw) continue;
      const f = frequencies[tag];
      f.set(raw, (f.get(raw) ?? 0) + 1);
      const [x, z] = b.p;
      if (Math.abs(x) > 3500 || Math.abs(z) > 2200) continue;
      const sample = osmColourSample(raw);
      if (!sample) continue;
      const { c, l } = metrics(sample);
      // Výběr kandidátů, ne jistota omylu: zahrnuje i legitimní barvu tašek.
      if (c >= 0.55 || (raw === 'pink' && l > 0.8)) {
        const ll = toLatLon(x, z).map((v: number) => v.toFixed(5)).join(', ');
        if (!central.some((r) => r.id === b.id && r.tag === tag)) central.push({ id: b.id, tag, raw, name: b.name, ll, rank: c });
      }
    }
  }
}

console.log(`${list.length} dlaždic, ${n} záznamů budov/částí`);
for (const tag of tags) {
  const values = [...frequencies[tag]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const type = (raw: string) => /^#(?:[\da-f]{3}|[\da-f]{6})$/.test(raw) ? 'HEX' : /^[a-z][a-z _-]*$/.test(raw) ? 'název' : 'jiné';
  const hist = () => [0, 0, 0, 0];
  const changes = { HEX: 0, název: 0, jiné: 0 };
  const counts = { HEX: 0, název: 0, jiné: 0 };
  const S = hist(), L = hist(), C = hist();
  const iso = { low: 0, high: 0, strong: 0, unknown: 0 };
  for (const [raw, count] of values) {
    counts[type(raw)] += count;
    const sample = osmColourSample(raw);
    if (!sample) { iso.unknown += count; continue; }
    if (new Color().setStyle(sample, 'srgb').getHexString('srgb') !== osmMaterialColour(raw, '—', tag === 'rc').slice(1)) changes[type(raw)] += count;
    const { h, s, l, c } = metrics(sample);
    const { minL, maxL, maxC } = osmColourLimits((h > 0.5 ? h - 1 : h) * 360, c, tag === 'rc');
    if (l < minL) iso.low += count;
    if (l > maxL) iso.high += count;
    if (c > maxC) iso.strong += count;
    for (const [v, dst] of [[s, S], [l, L], [c, C]] as const) dst[Math.min(3, Math.floor(v * 4))] += count;
  }
  console.log(tag, { n: values.reduce((a, [, v]) => a + v, 0), distinct: values.length, counts, changes, S, L, C, ...iso });
  for (const [kind, limit] of [['název', 15], ['HEX', 8], ['jiné', 8]] as const) {
    console.table(values.filter(([raw]) => type(raw) === kind).slice(0, all ? Infinity : limit)
      .map(([raw, count]) => {
        const input = osmColourSample(raw);
        const m = input && metrics(input);
        return { raw, count, S: m ? m.s.toFixed(2) : '—', L: m ? m.l.toFixed(2) : '—',
          C: m ? m.c.toFixed(2) : '—', výstup: osmMaterialColour(raw, '—', tag === 'rc') };
      }));
  }
  console.log('Vybrané názvy:', Object.fromEntries(['pink', 'red', 'blue', 'purple', 'green'].map((k) => [k, frequencies[tag].get(k) ?? 0])));
  console.log('Neznámé značky:', values.filter(([raw]) => !osmColourSample(raw)).map(([r, n]) => `${r} (${n})`).join(', '));
}
if (all) console.table(central.sort((a, b) => b.rank - a.rank));
