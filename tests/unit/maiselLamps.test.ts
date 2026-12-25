import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyFloodlight } from '../../src/world/floodlight';
import { TOWERS } from '../../src/world/landmarkRules';
import { FENCE_BLUE, FENCE_GLASS } from '../../src/world/fencePaint';
import { fenceLamps, maiselFence } from '../../src/world/maiselFence';
import { TowerKit } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'maiselSynagogue')!;

describe('lucerny na mříži Maiselovy synagogy', () => {
  it('stojí ve světě na mříži před průčelím a jsou stejné jako v modelu', () => {
    const lamps = fenceLamps(site.c, site.a), glass = new THREE.Color(FENCE_GLASS), local: [number, number][] = [];
    const k = new TowerKit(); k.lod = 0; maiselFence(k);
    k.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry; if (!g) return;
      const c = g.attributes.color, p = g.attributes.position;
      const own = c ? null : ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color;
      for (let i = 0; i < p.count; i++) {
        const lit = c ? Math.abs(c.getX(i) - glass.r) + Math.abs(c.getY(i) - glass.g) + Math.abs(c.getZ(i) - glass.b) < 1e-3 : own!.equals(glass);
        if (lit) local.push([p.getX(i), p.getZ(i)]);
      }
    });
    expect(lamps.length).toBeGreaterThan(2);
    expect(local.length).toBeGreaterThan(0);
    for (const [x, z] of local) {
      const wx = site.c[0] + x * Math.cos(site.a) - z * Math.sin(site.a), wz = site.c[1] + x * Math.sin(site.a) + z * Math.cos(site.a);
      expect(Math.min(...lamps.map((l) => Math.hypot(l.x - wx, l.z - wz)))).toBeLessThan(0.25);
    }
    for (const l of lamps) expect(l.x).toBeLessThan(site.c[0] - 15);
  });
  it('sklo po setmění svítí samo, nátěr mříže ne', () => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyFloodlight(mat, 'landmarks');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mat.onBeforeCompile(sh as never, null as never);
    const key = (hex: string) => new THREE.Color(hex).r.toFixed(5), at = sh.fragmentShader.indexOf(key(FENCE_GLASS));
    expect(sh.fragmentShader).toContain(key(FENCE_BLUE));
    expect(at).toBeGreaterThan(0);
    expect(sh.fragmentShader.slice(at, at + 260)).toMatch(/totalEmissiveRadiance \+= vec3\(1\.0, 0\.86, 0\.62\) \* \(1\.5 \* uFloodNight\)/);
  });
});
