import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { Box3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { EMAUZY_HEIGHTS, emauzy } from '../../src/world/emauzy';
import { TOWERS, isHiddenBuilding } from '../../src/world/landmarkRules';
import { TowerKit } from '../../src/world/towerModels';
import { emauzy as ultraEmauzy } from '../../src/world/ultra/landmarks/emauzy';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const site = TOWERS.find((t) => t.key === 'emauzy')!;
const { buildings } = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(-1, 3)}`, import.meta.url)));
const build = (lod: number) => { const k = new TowerKit(); k.lod = lod; emauzy(k); return k; };

describe('Emauzy (#1412)', () => {
  it('nahradí jen kostel, klášterní křídla nechá', () => {
    const hidden = buildings.filter((b) => isHiddenBuilding(b) && /Slovanech|Emauz/.test(b.name ?? '')).map((b) => b.id);
    expect(hidden.sort()).toEqual([...site.ids!].sort());
    for (const id of [33709, 466403543]) expect(isHiddenBuilding(buildings.find((b) => b.id === id)!), String(id)).toBe(false);
  });

  it('stěny kryjí půdorys kostela z OSM', () => {
    const k = build(0), c = Math.cos(site.a), s = Math.sin(site.a), out: string[] = [];
    for (const id of site.ids!) {
      const { p } = buildings.find((b) => b.id === id)!;
      for (let i = 0; i < p.length; i += 2) {
        const dx = p[i] - site.c[0], dz = p[i + 1] - site.c[1], x = dx * c + dz * s, z = -dx * s + dz * c;
        // rohy s tolerancí 0,75 m směrem ke středu
        const inward = 1 - 0.75 / Math.max(1, Math.hypot(x, z));
        if (![1, inward].some((q) => k.walls.some((w) => pointInRing(x * q, z * q, w.p)))) out.push(`${id}: ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
    expect(out).toEqual([]);
  });

  it('úrovně drží výšku a zjednodušují se, hmota sahá pod terén', () => {
    const tris = [0, 1, 2].map((lod) => {
      const k = build(lod), box = new Box3().setFromObject(k.group);
      expect(box.max.y).toBeCloseTo(EMAUZY_HEIGHTS.spire);
      expect(box.min.y).toBeLessThan(-1);
      return (k.group.children as Mesh[]).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
    });
    expect(tris[0]).toBeLessThan(1450);
    expect(tris[1]).toBeLessThan(520);
    expect(tris[2]).toBeLessThan(180);
  });

  it('zakončení ze 60. let (chráněné dílo) má jen hladké jehlany z OSM, bez hrotů, i v Ultra', () => {
    const osm = [455777825, 455777826].map((id) => buildings.find((b) => b.id === id)!);
    for (const b of osm) { expect(b.roof).toBe('pyramidal'); expect(b.h).toBe(EMAUZY_HEIGHTS.spire); }
    const m = new Mason(2);
    const raw = inflateSync(readFileSync(new URL(`../../public/models/ultra/sochy-${MODELS.emauzy!.statues}.bin`, import.meta.url)));
    ultraEmauzy(m, parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer));
    const p = m.pack(), heights = [p.base, p.fine].flatMap((g) => g ? Array.from(g.position).filter((_, i) => i % 3 === 1) : []);
    const levels = [heights, ...[0, 1, 2].map((lod) => (build(lod).group.children as Mesh[]).flatMap((mesh) => {
      mesh.updateMatrixWorld();
      const at = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).attributes.position;
      return Array.from({ length: at.count }, (_, i) => at.getY(i));
    }))];
    // nad sanktusníkem je jen vrchol jehlanů: žádná další špice ani článek
    for (const ys of levels) {
      const above = ys.filter((y) => y > EMAUZY_HEIGHTS.santus + 0.2);
      expect(above.length).toBeGreaterThan(0);
      for (const y of above) expect(y).toBeCloseTo(EMAUZY_HEIGHTS.spire);
    }
  });
});
