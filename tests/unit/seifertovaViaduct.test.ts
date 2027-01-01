import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { Polyline } from '../../src/core/util';
import { trainTrack } from '../../src/transit/railPaths';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { SEIFERTOVA_DEPTH, seifertovaAlong, seifertovaAxis, seifertovaRails, seifertovaTracks } from '../../src/world/seifertovaViaduct';
import { builtSolidParapets } from '../lib/solid-parapets';

const { bridges, terrain } = await builtSolidParapets();
const load = (name: string) => unpackWorldSync(readFileSync(`public/data/world/${name}.bin`));
const base = decodeBase(load('base')) as any;
const rails = [...base.bridgeRails.filter((r: any) => seifertovaRails.has(r.id)), ...seifertovaTracks];
const level = 209.9 - terrain.waterLevelAsl;
const height = (x: number, z: number) => Math.max(bridges.deckAt(x, z) ?? -Infinity, terrain.heightAt(x, z));
/** Nejnižší povolená výška drátu nad vozovkou a rezerva pod deskou (m). */
const CLEAR = 4.4;

describe('koleje nad Seifertovou', () => {
  it('nad ulicí leží všechny v jedné niveletě', () => {
    let seen = 0;
    for (const r of rails) {
      const p = seifertovaAxis(r.p);
      for (let i = 0; i < p.length; i += 2) {
        const [s] = seifertovaAlong(p[i], p[i + 1]);
        if (s < -28 || s > 10) continue;
        seen++;
        expect(height(p[i], p[i + 1]), `${r.id} u ${p[i]}, ${p[i + 1]}`).toBeGreaterThan(level - 0.25);
      }
    }
    expect(seen).toBeGreaterThan(150);
  });
  it('vlak nikde nenarazí na nový schod', () => {
    for (const r of rails) {
      const p = seifertovaAxis(r.p);
      for (let i = 2; i < p.length; i += 2) {
        const run = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        const [s] = seifertovaAlong(p[i], p[i + 1]);
        if (run < 1 || s < -60 || s > 66) continue;
        const rise = Math.abs(height(p[i], p[i + 1]) - height(p[i - 2], p[i - 1]));
        expect(rise / run, `${r.id} u ${p[i].toFixed(0)}, ${p[i + 1].toFixed(0)}, s ${s.toFixed(0)}`).toBeLessThan(0.1);
      }
    }
  });
  it('vlak po linkách PID nikde neskočí, i kde linka vede mimo koleje z OSM', () => {
    const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8'));
    let seen = 0, worst = 0;
    for (const route of transit.routes.filter((r: any) => r.mode === 'rail')) for (const variant of route.variants) {
      const track = trainTrack(route, variant);
      if (!track) continue;
      const line = new Polyline(track.p);
      let prev: number | null = null;
      for (let s = 0; s <= line.length; s += 0.4) {
        const [x, z] = line.sample(s), [along, across] = seifertovaAlong(x, z);
        if (along < -60 || along > 80 || Math.abs(across) > 45) { prev = null; continue; }
        const y = Math.max(bridges.deckAt(x, z) ?? -Infinity, terrain.heightAt(x, z));
        if (prev !== null) worst = Math.max(worst, Math.abs(y - prev));
        prev = y;
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(1000);
    expect(worst).toBeLessThan(0.15);
  });
  it('tramvaj se sběračem projede pod deskou', () => {
    const tile = decodeTile(load('t_2_0')) as any;
    let seen = 0;
    for (const r of [...tile.roads.filter((q: any) => [172856033, 1087778605, 1087778607, 172856035, 1331117059].includes(q.id)),
      ...tile.rails.filter((q: any) => q.t === 'tram')]) {
      for (let i = 2; i < r.p.length; i += 2) for (let k = 0; k <= 10; k++) {
        const x = r.p[i - 2] + (r.p[i] - r.p[i - 2]) * k / 10, z = r.p[i - 1] + (r.p[i + 1] - r.p[i - 1]) * k / 10;
        const [s, o] = seifertovaAlong(x, z);
        if (s < -24 || s > 16 || o < -30 || o > 24) continue;
        seen++;
        const under = level - 0.06 - SEIFERTOVA_DEPTH, road = terrain.heightAt(x, z);
        expect(under - road, `${r.id} u ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThan(CLEAR);
        expect(road + contactHeight(x, z)).toBeLessThan(under - 0.1);
      }
    }
    expect(seen).toBeGreaterThan(30);
  });
});
