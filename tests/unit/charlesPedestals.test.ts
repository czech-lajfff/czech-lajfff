import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PEDESTAL_STONES, charlesStatuePedestal } from '../../src/world/charlesStatues';
import { CHARLES_STATUES } from '../../src/data/charlesBridge';
import { ASHLAR_WALLS } from '../../src/world/landmarkSurface';
import { TowerKit } from '../../src/world/towerModels';

/** proměnné deklarované v téže funkci nebo bloku dvakrát; takový shader karta odmítne a celý most zmizí */
function redeclared(source: string): string[] {
  const out: string[] = [], scopes: Set<string>[] = [new Set()];
  for (const [part] of source.replace(/\/\/[^\n]*/g, '').matchAll(/[^{};]*[{};]/g)) {
    const at = part.match(/^\s*(?:const\s+)?(?:float|int|bool|vec[234]|mat[234])\s+(?!\w+\s*\([^=]*\)\s*\{)([\s\S]*);$/);
    if (at) {
      let depth = 0, flat = '';
      for (const c of at[1]) { if (c === '(' || c === '[') depth++; if (!depth) flat += c; if (c === ')' || c === ']') depth--; }
      for (const d of flat.split(',')) {
        const name = d.trim().match(/^\w+/)?.[0], top = scopes[scopes.length - 1];
        if (!name) continue;
        if (top.has(name)) out.push(name);
        top.add(name);
      }
    }
    if (part.endsWith('{')) scopes.push(new Set()); else if (part.endsWith('}') && scopes.length > 1) scopes.pop();
  }
  return out;
}

describe('podstavce soch Karlova mostu', () => {
  const keys = ASHLAR_WALLS.map((c) => c.getHexString());
  it('obě barvy podstavce dostanou v běžných kvalitách spáry kvádrů', () => {
    for (const c of PEDESTAL_STONES) expect(keys.slice(2)).toContain(c.slice(1));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('díl pod soklem má stejnou barvu jako zdivo mostu', () => {
    expect(readFileSync('src/world/Bridges.ts', 'utf8')).toContain(`CHARLES_STONE = { wall: new THREE.Color('${PEDESTAL_STONES[0]}')`);
  });
  it('spáry nestojí trojúhelníky navíc', () => {
    const count = (lod: number): number => {
      const k = new TowerKit(); k.lod = lod; k.under = 1.5;
      charlesStatuePedestal(k, CHARLES_STATUES.find((s) => s.kind !== 'bruncvik' && s.kind !== 'nepomuk')!);
      let n = 0; k.group.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) n += (g.index ?? g.attributes.position).count / 3; });
      return n;
    };
    expect(count(0)).toBe(48); expect(count(1)).toBe(36);
  });
  it('sv. Jan Nepomucký má stupňovitý podstavec s bronzovými reliéfy za stejný počet trojúhelníků', () => {
    for (const [lod, triangles] of [96, 60, 36].entries()) {
      const k = new TowerKit(); k.lod = lod; k.under = 1.5;
      charlesStatuePedestal(k, CHARLES_STATUES.find((s) => s.kind === 'nepomuk')!);
      k.group.updateMatrixWorld(true);
      let n = 0, reliefs = 0; const hit = (x: number): number => new THREE.Raycaster(new THREE.Vector3(x, 9, 0), new THREE.Vector3(0, -1, 0)).intersectObject(k.group, true)[0].point.y;
      k.group.traverse((o) => { const m = o as THREE.Mesh, g = m.geometry; if (!g) return; const t = (g.index ?? g.attributes.position).count / 3; n += t; if ((m.material as THREE.MeshStandardMaterial).metalness > 0) reliefs++; });
      expect(n).toBe(triangles); expect(reliefs).toBe(lod < 2 ? 2 : 0);
      expect(hit(0)).toBeCloseTo(3, 3); expect(hit(-1.1)).toBeCloseTo(2.35, 3); expect(hit(1.1)).toBeCloseTo(2.35, 3);
      if (lod) continue;
      // kartuše: světlejší než kámen pod ní, lem světlejší než pole
      const tone = (x: number, y: number): number => { const { r, g, b } = ((new THREE.Raycaster(new THREE.Vector3(x, y, 9), new THREE.Vector3(0, 0, -1)).intersectObject(k.group, true)[0].object as THREE.Mesh).material as THREE.MeshStandardMaterial).color; return r + g + b; };
      expect(tone(0, 2.02)).toBeGreaterThan(tone(0.45, 1.8)); expect(tone(0.28, 2.02)).toBeGreaterThan(tone(0, 2.02));
    }
  });
  it('shader nepoužívá slova vyhrazená v GLSL ES 3.00', () => {
    const glsl = readFileSync('src/world/landmarkSurface.ts', 'utf8');
    expect(glsl).not.toMatch(/\b(?:float|vec[234]|bool|int) (?:patch|sample|filter|input|output|half|common|active|resource)\b/);
  });
  it('shader mostu nedeklaruje žádnou proměnnou dvakrát', () => {
    expect(redeclared('float a() { float run = f(1.0, 2.0), grime = 1.0; { float run = 2.0; } float run = 3.0; }')).toEqual(['run']);
    const source = readFileSync('src/world/Bridges.ts', 'utf8'), from = source.indexOf('vec3 charlesWall('), glsl = source.slice(from, source.indexOf('`', from));
    expect(glsl).toContain('charlesRing');
    expect(redeclared(glsl)).toEqual([]);
  });
});
