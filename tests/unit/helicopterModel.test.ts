import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beaconPulse, headset, HELI_LIGHTS, HelicopterModel } from '../../src/vehicles/helicopterModel';
import { BLADE_DROOP, helicopterShell, hullSide, MAIN_ROTOR, TAIL_ROTOR } from '../../src/vehicles/ultra/helicopterShell';
import { Surface } from '../../src/vehicles/ultra/meshCutter';
import { INNER } from '../../src/vehicles/ultra/parts';

afterEach(() => vi.unstubAllGlobals());
const triangles = (root: THREE.Object3D) => { let n = 0; root.traverseVisible((o) => { const g = (o as THREE.Mesh).geometry; if (g) n += (g.index ?? g.getAttribute('position')).count / 3; }); return n; };
const shells = { ultra: helicopterShell(true), 'střední': helicopterShell(false) };

describe('vyhlídkový vrtulník', () => {
  for (const [name, shell] of Object.entries(shells)) it(`${name}: tvar je celý, stojí na lyžinách a kabina nečouhá z trupu`, () => {
    for (const g of Object.values(shell)) for (const k of ['position', 'normal']) expect(Array.from(g.getAttribute(k).array).every(Number.isFinite)).toBe(true);
    const box = shell.body.boundingBox ?? new THREE.Box3().setFromBufferAttribute(shell.body.getAttribute('position') as THREE.BufferAttribute);
    expect(Math.abs(box.min.y)).toBeLessThan(0.01);
    expect(box.max.x).toBeCloseTo(-box.min.x, 1);
    const p = shell.body.getAttribute('position'), id = shell.body.getAttribute('aInfo');
    let over = 0, inner = 0;
    for (let i = 0; i < p.count; i++) if (id.getX(i) >= INNER) { const [x, y] = hullSide(p.getZ(i), p.getY(i)); inner++; over = Math.max(over, Math.abs(p.getX(i)) - x, y - p.getY(i)); }
    expect(inner).toBeGreaterThan(100);
    expect(over).toBeLessThan(0.006);
  });

  it('rotory se nedotknou trupu, země ani sebe', () => {
    for (let z = -MAIN_ROTOR.r; z <= 2.3; z += 0.25) expect(MAIN_ROTOR.at[1] - BLADE_DROOP * (Math.abs(z) / MAIN_ROTOR.r) ** 2 - hullSide(z, 9)[1]).toBeGreaterThan(0.2);
    expect(TAIL_ROTOR.at[1] - TAIL_ROTOR.r).toBeGreaterThan(0.8);
    expect(-TAIL_ROTOR.at[2] - TAIL_ROTOR.r).toBeGreaterThan(MAIN_ROTOR.r + 0.1);
  });

  it('za letu má rozmazané kotouče a drží rozpočet, ve dne svítí jen maják', () => {
    for (const fine of [true, false]) {
      const m = new HelicopterModel(fine), named = (n: string) => m.group.getObjectByName(n)!;
      expect(named('helicopter-blades').visible).toBe(true); expect(named('helicopter-disc').visible).toBe(false);
      m.pilot.root.removeFromParent();
      expect(triangles(m.group)).toBeLessThan(fine ? 25000 : 5000);
      m.update(0.1, true, 0, 30);
      expect(named('helicopter-blades').visible).toBe(false); expect(named('helicopter-disc').visible).toBe(true);
      expect(triangles(m.group)).toBeLessThan(fine ? 25000 : 5000);
      const on = (named('helicopter-lights') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.uOn.value as THREE.Vector3;
      expect([on.x, on.z]).toEqual([0, 0]); expect(on.y).toBeGreaterThan(0);
      m.update(0.1, true, 1, 30); expect(on.x).toBe(1); expect(on.z).toBe(1);
      m.dispose(); expect(m.group.parent).toBeNull();
    }
  });

  it('úpravy shaderu laku a skla najdou v kódu své místo', () => {
    // shader si kreslí písmo registračních značek na plátno, to v Node chybí
    const pen = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 40 }) : () => {}), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) });
    const m = new HelicopterModel(true), lib = THREE.ShaderLib.physical;
    for (const name of ['helicopter-body', 'helicopter-glass']) {
      const mat = (m.group.getObjectByName(name) as THREE.Mesh).material as THREE.Material;
      const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
      mat.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
      expect(sh.vertexShader).toContain('uniform vec4 uCabin;'); expect(sh.vertexShader).toContain('vCarX = uCabin;');
      expect(sh.fragmentShader).toContain('float top = -60.0');
      expect(sh.fragmentShader).not.toContain('float top = 4.5');
      if (name === 'helicopter-body') { expect(sh.fragmentShader).toContain('vec3 heliGauge(vec2 p)'); expect(sh.fragmentShader).toContain('? heliGauge(vCarUv)'); }
    }
    m.dispose();
  });

  it('sluchátka obepínají hlavu i s vlasy, u běžné i podrobné postavy', () => {
    // naměřeno na postavách: poloviční šířka hlavy s vlasy a temeno vůči kosti hlavy
    for (const [eye, half, top] of [[undefined, 0.117, 0.3], [new THREE.Vector3(0.03, 0.176, 0.118), 0.092, 0.31]] as const) {
      const g = headset(eye); g.computeBoundingBox(); const b = g.boundingBox!;
      expect(b.max.x).toBeGreaterThan(half + 0.005); expect(b.max.x).toBeLessThan(half + 0.05); expect(b.min.x).toBeCloseTo(-b.max.x, 2);
      expect(b.max.y).toBeGreaterThan(top + 0.005); expect(b.max.y).toBeLessThan(top + 0.04);
    }
  });

  it('maják bliká a světla mají předepsané výseče', () => {
    let peak = 0, dark = 0; for (let i = 0; i < 110; i++) { const v = beaconPulse(i / 100); peak = Math.max(peak, v); if (v < 0.01) dark++; }
    expect(peak).toBeGreaterThan(0.95); expect(dark).toBeGreaterThan(60);
    const nav = HELI_LIGHTS.filter((l) => l.kind === 0);
    expect(nav.reduce((sum, l) => sum + l.arc![1] - l.arc![0], 0)).toBeCloseTo(2 * Math.PI, 6);
    expect(nav.find((l) => l.color[0] > 0.9 && l.color[1] < 0.1)!.at[0]).toBeGreaterThan(0); // vlevo (+x) červené
  });

  it('přesný řez sítí leží na hraně i u zakřiveného pole', () => {
    const S = new Surface(), v = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => S.vertex(x, y, 0, 0, 0, 1)), f = (x: number, y: number) => Math.hypot(x, y) - 0.7;
    const [inside, out] = S.cut([v[0], v[1], v[2], v[0], v[2], v[3]], f, true);
    expect(inside.length).toBeGreaterThan(0); expect(out.length).toBeGreaterThan(0);
  });
});
