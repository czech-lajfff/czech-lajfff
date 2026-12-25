import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { adventChains, adventNeedles, chainNear, farFence, FIR_NEAR, FIR_TIERS, FIR_TIER_HEIGHT, firBase, firCone, firRadius, firTrunk } from '../../src/world/adventTree';
import { surfaceUniforms } from '../../src/world/surfaceWeather';

const triangles = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;
/** dřívější strom: šest kuželů se dnem po deseti stranách a řetězy se čtyřbokými úseky */
const BEFORE = FIR_TIERS * 20 + 295 * 8;

describe('adventní strom', () => {
  it('zblízka přidá nejvýš 2 100 trojúhelníků, z dálky kreslí jen pásy světla', () => {
    const { mesh, setNear } = adventChains(), wire = mesh.geometry.drawRange.count / 3;
    expect(wire).toBe(295 * 6);
    // zubatý okraj pater, ohrádka a hvězda se vejdou do toho, co ušetřily trojboké řetězy
    let far = triangles(farFence()) + 8;
    for (let i = 0; i < FIR_TIERS; i++) far += triangles(firCone(i));
    expect(far + wire).toBeLessThanOrEqual(BEFORE);
    setNear(1);
    expect(mesh.geometry.drawRange.count).toBe(mesh.geometry.index!.count);
    const fir = firTrunk().reduce((n, p) => n + triangles(p.geometry), 0) + triangles(adventNeedles());
    expect(fir + triangles(mesh.geometry)).toBeLessThanOrEqual(BEFORE + 2100);
    expect(mesh.userData.noShadow).toBe(true);
    setNear(0);
    expect(mesh.geometry.drawRange.count / 3).toBe(wire);
  });

  it('světla se mění v pásy spojitě a skončí dřív než podrobný strom', () => {
    expect(chainNear(20)).toBe(1);
    expect(chainNear(FIR_NEAR - 0.5)).toBe(0);
    for (let d = 20; d < 50; d++) expect(Math.abs(chainNear(d) - chainNear(d + 1))).toBeLessThan(0.12);
  });

  it('řetězy vedou od dlažby ke hvězdě a nemají prázdné úseky', () => {
    const { mesh } = adventChains(), g = mesh.geometry, p = g.getAttribute('position');
    expect((p.array as Float32Array).every(Number.isFinite)).toBe(true);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeGreaterThan(0.9);
    expect(g.boundingBox!.max.y).toBeGreaterThan(22);
    const out = g.getAttribute('aOut'), size = g.getAttribute('aSize'), v = new THREE.Vector3();
    for (let i = 0; i < out.count; i++) {
      expect(v.fromBufferAttribute(out, i).length()).toBeCloseTo(1, 1);
      expect(size.getX(i) + size.getY(i)).toBeGreaterThan(0.05);
    }
  });

  it('větve drží obrys vzdálených kuželů a jejich líc souhlasí s normálou', () => {
    const outline = (y: number) => { let r = 0; for (let t = 0; t < FIR_TIERS; t++) { const h = (y - firBase(t)) / FIR_TIER_HEIGHT; if (h > -0.2 && h < 1) r = Math.max(r, firRadius(t) * (1 - Math.max(0, h))); } return r; };
    const reach = new Array<number>(24).fill(0), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const geometry of [adventNeedles(), ...firTrunk().map((p) => p.geometry)]) {
      const p = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
        expect(n.fromBufferAttribute(normal, i).length()).toBeCloseTo(1, 3);
        expect(b.clone().sub(a).cross(c.clone().sub(a)).dot(n)).toBeGreaterThan(0);
        for (const q of [a, b, c]) {
          const r = Math.hypot(q.x, q.z);
          // větve jsou vypouklé, z kužele vystoupí nejvýš o půl metru (na 44 m asi 7 bodů obrazovky)
          if (q.y > 0.5) expect(r).toBeLessThan(outline(q.y) + 0.55);
          reach[Math.floor(q.y)] = Math.max(reach[Math.floor(q.y)] ?? 0, r);
        }
      }
    }
    // každé patro sahá až k obrysu, ohrádka je pod nejnižšími větvemi
    for (let t = 1; t < FIR_TIERS; t++) expect(Math.max(reach[Math.floor(firBase(t))], reach[Math.floor(firBase(t)) - 1])).toBeGreaterThan(firRadius(t) * 0.95);
  });
  it('jehličí čte jen pole jehličnanu, sníh leží u hřbetu větví a špičky zůstanou zelené', () => {
    const g = adventNeedles(), n = g.getAttribute('aNeedle');
    let ridge = 0, tips = 0;
    for (let i = 0; i < n.count; i++) {
      const u = n.getX(i), v = n.getY(i), snow = n.getW(i);
      expect(v).toBeGreaterThan(0.5); expect(v).toBeLessThan(1);
      // větve berou levé pole atlasu, jádro pravé a sníh na něm neleží
      expect(snow > 0 ? u < 0.5 : u > 0.5).toBe(true);
      if (snow > 0 && n.getZ(i) < 0.4) ridge++; else if (snow > 0 && n.getZ(i) > 0.72) tips++;
    }
    expect(ridge).toBeGreaterThan(500); expect(tips).toBeGreaterThan(500);
  });

  it('vzdálený strom má zubatý okraj, plochy míří ven a sníh leží jen na lemu pater', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (let tier = 0; tier < FIR_TIERS; tier++) {
      const g = firCone(tier), p = g.getAttribute('position'), normal = g.getAttribute('normal'), ix = g.index!;
      let white = 0, seen = 0, long = 0, short = Infinity;
      for (let i = 0; i < ix.count; i += 3) {
        a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)); c.fromBufferAttribute(p, ix.getX(i + 2));
        for (const q of [b, c]) { const r = Math.hypot(q.x, q.z); long = Math.max(long, r); short = Math.min(short, r); }
        b.sub(a); c.sub(a); b.cross(c).normalize();
        const [q0, q1, q2] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(normal, ix.getX(i + k)));
        if (a.y < firBase(tier) + 1) { expect(b.y).toBeLessThan(0); continue; }
        // plášť ven a nahoru; podíl sněhu na části pod vyšším patrem, stejná mez jako applySnow
        for (const q of [q1, q2]) expect(b.dot(q)).toBeGreaterThan(0.5);
        for (let t = 0.375; t < 1; t += 0.05) for (let s = 0.05; s < 1; s += 0.1) {
          n.copy(q0).multiplyScalar(1 - t).addScaledVector(q1, t * (1 - s)).addScaledVector(q2, t * s).normalize();
          seen += t; white += t * THREE.MathUtils.smoothstep(n.y, 0.3, 0.62);
          if (t < 0.55) expect(THREE.MathUtils.smoothstep(n.y, 0.3, 0.62)).toBeLessThan(0.1);
        }
      }
      expect(white / seen).toBeGreaterThan(0.35); expect(white / seen).toBeLessThan(0.5);
      expect(long).toBeCloseTo(firRadius(tier), 3);
      expect(short / long).toBeLessThan(0.9);
    }
  });

  it('vzdálené světelné body leží na místech žárovek a barva nezávisí na sněhu', () => {
    const { mesh, setNear } = adventChains(), g = mesh.geometry, wire = g.drawRange.count, p = g.getAttribute('position'), out = g.getAttribute('aOut'), size = g.getAttribute('aSize'), ix = g.index!;
    setNear(1);
    // vrcholy úseku: trojúhelník na začátku a na konci; bod světla je tam, kde poloha v rozestupech projde celým číslem
    const dots: THREE.Vector3[] = [], first = ix.getX(wire);
    for (let v = 0; v < first; v += 6) {
      const a = new THREE.Vector3().fromBufferAttribute(p, v), b = new THREE.Vector3().fromBufferAttribute(p, v + 3), s0 = size.getZ(v), s1 = size.getZ(v + 3);
      expect((s1 - s0) * 0.8).toBeCloseTo(a.distanceTo(b), 3);
      for (let k = Math.floor(s0) + 1; k <= s1 + 1e-6; k++) dots.push(a.clone().lerp(b, (k - s0) / (s1 - s0)));
    }
    const bulbs: THREE.Vector3[] = [];
    for (let v = first; v < p.count; v += 4) { bulbs.push(new THREE.Vector3().fromBufferAttribute(p, v)); expect(size.getX(v)).toBe(0); expect(out.getZ(v)).toBe(0); }
    expect(dots.length).toBe(bulbs.length);
    dots.forEach((d, i) => expect(d.distanceTo(bulbs[i])).toBeLessThan(0.01));
    const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    (mesh.material as THREE.Material).onBeforeCompile(sh as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    expect(sh.uniforms.uSnowTop).toBe(surfaceUniforms.uSnowTop);
    // sníh mění jen sílu úseku a drát mezi body, ne barvu světel
    expect(sh.vertexShader.split('\n').filter((l) => l.includes('vColor') && l.includes('uSnowTop'))).toEqual([]);
    expect(sh.vertexShader).toContain('vLink = vec2(aSize.z');
    expect(sh.fragmentShader).toContain('wire = 0.35 * uSnowTop');
  });
});
