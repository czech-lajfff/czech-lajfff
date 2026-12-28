import { expect, it } from 'vitest';
import * as THREE from 'three';
import { applyFloodlight, zoneMask } from '../../src/world/floodlight';
import { TOWERS } from '../../src/world/landmarkRules';
import { FLOODLIT } from '../../src/data/floodlit';
import { CORNERS, DOME, Y } from '../../src/world/nationalMuseumPlan';

it('báně a obě věže leží v nasvíceném půdorysu, pomník má vlastní světlo', () => {
  const museum = TOWERS.find(t => t.key === 'nationalMuseum')!;
  expect(museum.datum).toBe(29.41);
  expect(DOME[0][1]).toBeGreaterThan(Y.towerCornice);
  const c = Math.cos(museum.a), s = Math.sin(museum.a);
  const zones = FLOODLIT.filter(z => z.name === 'Národní muzeum' || z.name === 'Týnský chrám');
  for (const [x, z] of CORNERS) expect(zoneMask(zones, museum.c[0] + x * c - z * s, museum.c[1] + x * s + z * c)).toBe(1);
  for (const t of TOWERS.filter(t => t.key === 'tynNorth' || t.key === 'tynSouth')) expect(zoneMask(zones, ...t.c)).toBe(1);
  const w = TOWERS.find(t => t.key === 'wenceslas')!;
  expect(w.c).toEqual([603.03, 858.83]);
  expect(zoneMask(zones, ...w.c)).toBe(0);
});

it('přisvícení zůstane v noční větvi běžných památek mimo Ultra', () => {
  for (const mode of ['landmarks', 'buildings', 'blocks'] as const) {
    const m = new THREE.MeshStandardMaterial();
    applyFloodlight(m, mode);
    const sh = { ...THREE.ShaderLib.physical, uniforms: {} };
    m.onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader.includes('+ vFloodFill')).toBe(mode === 'landmarks');
    if (mode === 'landmarks') {
      expect(sh.vertexShader).toMatch(/#if defined\(NIGHT_ON\)[\s\S]*if \(uFloodUltra.x == 0.0\)[\s\S]*vFloodY = fw.y - 29.41/);
      expect(sh.vertexShader).toContain('if (color.g > color.r)');
    }
  }
});

it('příspěvek reflektorů na bronzu klesne přibližně na polovinu a zteplá', () => {
  const m = new THREE.MeshStandardMaterial();
  applyFloodlight(m, 'landmarks');
  const sh = { ...THREE.ShaderLib.physical, uniforms: {} };
  m.onBeforeCompile(sh as never, null as never);
  const bronze = /if \(color\.g > color\.r\) \{\s*vFlood \*= ([\d.]+);\s*vFloodFill = vec2\(0\.42, 1\.0\);/.exec(sh.vertexShader);
  const tint = /mix\(vec3\(1\.0\), vec3\(([\d.]+), ([\d.]+), ([\d.]+)\), vFloodFill\.y\)/.exec(sh.fragmentShader);
  expect(bronze).not.toBeNull();
  expect(tint).not.toBeNull();
  const gain = Number(bronze![1]) / 1.65;
  const [red, green, blue] = tint!.slice(1).map(value => Number(value) * gain);
  expect(red).toBeGreaterThan(green);
  expect(green).toBeGreaterThan(blue);
  for (const channel of [red, green, blue]) {
    expect(channel).toBeGreaterThan(0.4);
    expect(channel).toBeLessThan(0.6);
  }
  expect(0.2126 * red + 0.7152 * green + 0.0722 * blue).toBeCloseTo(0.5, 2);
});
