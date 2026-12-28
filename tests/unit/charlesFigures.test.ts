// Sochy Karlova mostu v běžných kvalitách: skladba zjednodušená z Ultra drží počty trojúhelníků dřívějších obecných postav.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CHARLES_STATUES, type CharlesStatue } from '../../src/data/charlesBridge';
import { TRIANGLES, figureSize, parseCharlesFigures, readCharlesFigures, type CharlesFigure } from '../../src/world/charlesFigures';
import { loadCharlesFigures } from '../../src/world/charlesFiguresLoad';
import { charlesStatue } from '../../src/world/charlesStatues';
import { LandmarkBatches, inCarveView } from '../../src/world/Landmarks';
import { TowerKit } from '../../src/world/towerModels';

const file = readFileSync('public/models/sochy-most.bin'), raw = inflateSync(file);
const figures = parseCharlesFigures(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
function build(st: CharlesStatue, lod: number, f?: CharlesFigure): { kit: TowerKit; triangles: number; box: THREE.Box3; colors: Set<string> } {
  const kit = new TowerKit(); kit.lod = lod; kit.under = 1.5;
  charlesStatue(kit, st, f);
  let triangles = 0; const colors = new Set<string>();
  kit.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) { triangles += (m.geometry.index ?? m.geometry.attributes.position).count / 3; colors.add((m.material as THREE.MeshStandardMaterial).color.getHexString()); } });
  return { kit, triangles, box: new THREE.Box3().setFromObject(kit.group), colors };
}

describe('sochy Karlova mostu v běžných kvalitách', () => {
  it('soubor má každou sochu a zůstává malý', () => {
    expect([...figures.keys()].sort()).toEqual(CHARLES_STATUES.map((s) => s.id).sort());
    expect(file.length).toBeLessThan(420_000);
  });
  for (const st of CHARLES_STATUES) it(`${st.name}: nejvýš dosavadní počet trojúhelníků, platná síť, stejná kolize`, () => {
    const f = figures.get(st.id)!;
    // strop je pevný; náhradní postavy (`before`) se mění s generátorem lidí, porovnává se jen jejich kolize
    for (const lod of [0, 1, 2]) {
      const now = build(st, lod, f), before = build(st, lod);
      expect(now.triangles, `úroveň ${lod}`).toBeLessThanOrEqual(TRIANGLES[st.id][lod]);
      expect(now.kit.walls).toEqual(before.kit.walls);
      expect(now.box.min.y).toBeCloseTo(-1.5, 3);
      expect(now.box.max.y).toBeGreaterThan(st.kind === 'bruncvik' ? 2.5 : 4.4); expect(now.box.max.y).toBeLessThan(7.6);
      expect(now.colors.size).toBeGreaterThan(1);
      expect(now.box.getSize(new THREE.Vector3()).x).toBeLessThan(4.7);
      for (const { geometry: g } of f.levels[lod]) {
        const p = g.getAttribute('position'), n = g.getAttribute('normal');
        expect(Math.max(...Array.from(g.index!.array))).toBeLessThan(p.count);
        for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeGreaterThan(0.9);
      }
    }
  });
  it('sv. František Xaverský stojí nad nosiči a drží zlatý kříž', () => {
    const f = figures.get(1326692838)!, gold = f.levels[0].find((p) => p.g === 'gold')!.geometry, stone = f.levels[0].find((p) => p.g === 'stone')!.geometry;
    gold.computeBoundingBox(); stone.computeBoundingBox();
    expect(gold.boundingBox!.min.y).toBeGreaterThan(5.5);
    expect(stone.boundingBox!.max.y).toBeGreaterThan(5.8); expect(stone.boundingBox!.min.y).toBeLessThan(1.3);
  });
  it('výměna za běhu se vejde do vyhrazeného místa a záznam zůstává', () => {
    const group = new THREE.Group(), b = new LandmarkBatches(group), entries = CHARLES_STATUES.map((st, i) => {
      const kits = [0, 1, 2].map((lod) => build(st, lod).kit.group); kits[0].position.set(i * 10, 5, 0);
      return b.add(kits[0], kits.slice(1));
    });
    const lods = b.withLod.length, center = entries[4].center.clone();
    b.setVisible(entries[0], false);
    b.reserve(figureSize(figures));
    const before = b.all.map((v) => v.mesh.geometry);
    CHARLES_STATUES.forEach((st, i) => { const kits = [0, 1, 2].map((lod) => build(st, lod, figures.get(st.id)).kit.group); kits[0].position.set(i * 10, 5, 0); b.replace(entries[i], kits[0], kits.slice(1)); });
    expect(b.all.every((v, i) => v.mesh.geometry === before[i])).toBe(true); // dávka se nezvětšila, karta nedostane všechno znovu
    expect(b.withLod.length).toBe(lods);
    expect(entries[4].center.distanceTo(center)).toBeLessThan(1.5);
    const shown = (i: number) => entries[i].slots.flatMap((s) => s.inst.map((li) => !!li && li.batch.mesh.getVisibleAt(li.id)));
    expect(shown(0).some(Boolean)).toBe(false);
    expect(entries[4].slots.every((s) => !s.inst[0] || s.inst[0].batch.mesh.getVisibleAt(s.inst[0].id))).toBe(true);
    expect(entries[4].slots.some((s) => s.inst[1] && s.inst[1].batch.mesh.getVisibleAt(s.inst[1].id))).toBe(false);
    // smazané instance nechávají v číslování díry a getVisibleAt na nich hází výjimku, proto jen platné
    const live = b.all.flatMap((v) => (v.mesh as unknown as { _instanceInfo: { active: boolean; visible: boolean }[] })._instanceInfo.filter((i) => i.active));
    expect(live.length).toBe(entries.reduce((n, e) => n + e.slots.reduce((m, s) => m + s.inst.filter(Boolean).length, 0), 0)); // nic navíc po starých
    const visible = live.filter((i) => i.visible).length;
    expect(visible).toBe(entries.slice(1).reduce((n, e) => n + e.slots.filter((s) => s.inst[0]).length, 0)); // staré postavy zmizely
  });
  it('ořezání dávky nechá místo vyhrazené pro sochy, které teprve přijdou', () => {
    const group = new THREE.Group(), b = new LandmarkBatches(group), entries = CHARLES_STATUES.map((st, i) => {
      const kits = [0, 1, 2].map((lod) => build(st, lod).kit.group); kits[0].position.set(i * 10, 5, 0);
      return b.add(kits[0], kits.slice(1));
    });
    b.reserve(figureSize(figures));
    b.trim(); // druhé načtení („Nová hra“) dřív, než se sochy vymění
    const before = b.all.map((v) => v.mesh.geometry.attributes.position);
    CHARLES_STATUES.forEach((st, i) => { const kits = [0, 1, 2].map((lod) => build(st, lod, figures.get(st.id)).kit.group); kits[0].position.set(i * 10, 5, 0); b.replace(entries[i], kits[0], kits.slice(1)); });
    expect(b.all.every((v, i) => v.mesh.geometry.attributes.position === before[i])).toBe(true);
  });
  it('blízká socha před kamerou se nevymění, za zády nebo z dálky ano', () => {
    const cam = new THREE.Vector3(0, 6, 0), north = new THREE.Vector3(0, 0, -1), at = (x: number, z: number) => new THREE.Vector3(x, 8, z);
    expect(inCarveView(at(0, -50), cam, north)).toBe(true);
    expect(inCarveView(at(50, -5), cam, north)).toBe(true); // na kraji širokého záběru
    expect(inCarveView(at(0, 50), cam, north)).toBe(false);
    expect(inCarveView(at(0, -50), cam, north.clone().negate())).toBe(false); // po otočení rozhoduje nový směr
    expect(inCarveView(at(0, -230), cam, north)).toBe(false);
    expect(inCarveView(at(0, 50), cam, new THREE.Vector3())).toBe(true); // bez směru je vidět všude
  });
  it('poškozený nebo chybějící soubor nechá obecné postavy', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readCharlesFigures(null)).toBeNull();
    expect(readCharlesFigures(new ArrayBuffer(16))).toBeNull();
    expect(await loadCharlesFigures('/x', (async () => new Response('', { status: 404 })) as typeof fetch)).toBeNull();
    const ok = await loadCharlesFigures('/x', (async () => new Response(new Uint8Array(file))) as typeof fetch);
    expect(parseCharlesFigures(ok!).size).toBe(CHARLES_STATUES.length);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
