import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONE_LIFT, MAX_BEAMS, VehicleBeams, beamOf } from '../../src/vehicles/beams';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { SHELL_LAMPS, shellLamp } from '../../src/vehicles/ultra/carLamps';
import { SHELL_BODIES } from '../../src/vehicles/ultra/carShell';
import { packShell } from '../../src/vehicles/ultra/shellPack';
import { TRAM_LIFT } from '../../src/roads/roadGeometry';

const car = { x: 1, y: 2, z: 3, h: 0.5, length: 4.2, half: 0.6, headY: 0.65, tailY: 0.8, slope: 0.05, brake: false };

describe('světla vozidel', () => {
  it('ve dne nic, v noci jeden draw call do stropu vozidel', () => {
    const b = new VehicleBeams();
    b.begin(0);
    expect(b.add(car)).toBe(false);
    b.end();
    expect(b.mesh.visible).toBe(false);
    b.begin(1);
    for (let i = 0; i < MAX_BEAMS; i++) expect(b.add(car)).toBe(true);
    expect(b.add(car)).toBe(false);
    b.end();
    expect(b.mesh.visible).toBe(true);
    expect(b.mesh.geometry.instanceCount).toBe(MAX_BEAMS);
    b.begin(1);
    b.end();
    expect(b.mesh.visible).toBe(false);
    expect(b.mesh.geometry.instanceCount).toBe(0);
  });
  it('brzdová světla a konce soupravy: čelo bez zadních, konec bez předních světel', () => {
    const b = new VehicleBeams(), t = b.mesh.geometry.attributes.iTail;
    b.begin(1);
    b.add({ ...car, brake: true });
    b.add({ ...car, only: 'head' });
    b.add({ ...car, only: 'tail' });
    const row = (i: number) => [t.getX(i), t.getZ(i), t.getW(i)];
    expect([row(0), row(1), row(2)]).toEqual([[1, 1, 1], [0, 1, 0], [0, 0, 1]]);
  });
  it('jen široké vozidlo má paprsky vedle sebe a příznak nemění ostatní světla', () => {
    const b = new VehicleBeams(), t = b.mesh.geometry.attributes.iTail, flags = () => [t.getX(0), t.getX(1)].map((v) => [v >> 4 & 1, v & 15]);
    b.begin(1);
    b.add({ ...car, brake: true, blink: -1 });
    b.add({ ...car, brake: true, blink: -1, wide: true });
    expect(flags()).toEqual([[0, 5], [1, 5]]);
  });
  it('potkávací světla svítí ke krajnici dál a šířeji než k protisměru, autům i autobusu', () => {
    // spočítá přímo výrazy z shaderu; `right` = metry od osy vozu doprava, `ahead` = metry před vozem
    const m = new VehicleBeams().mesh.material, js = (glsl: string) => glsl.replace(/\b(float|vec2) /g, 'let ').replace(/\/\/.*$/gm, '');
    const math = 'const {exp,pow,abs,min}=Math,mix=(a,b,t)=>a+(b-a)*t,smoothstep=(a,b,v)=>{const u=Math.max(0,Math.min(1,(v-a)/(b-a)));return u*u*(3-2*u)};';
    const [, near, run, width] = /float s = ([\d.]+) \+ position\.y \* ([\d.]+), w = (.*);/.exec(m.vertexShader)!, lean = /r \* \(position\.x - (.*)\) \* w;/.exec(m.vertexShader)![1];
    // osa r je v shaderu levá strana vozu (dopředu × vlevo = dolů)
    expect(m.vertexShader).toContain('r = vec2(f.y, -f.x)');
    const cone = /if \(vKind < 0\.5\) \{([\s\S]*?)\} else if/.exec(m.fragmentShader)![1];
    const light = new Function('right', 'ahead', 'vWide', 'vKind = 0', `${math}const position={y:(ahead-${near})/${run}},w=${width},vUv={x:-right/w+${lean},y:position.y};if(position.y<0||position.y>1||(vKind===0&&abs(vUv.x)>1))return 0;if(vKind<0){vUv.x=-right+0.045*ahead;vUv.y=ahead;}let a;${js(cone)}return a;`) as (right: number, ahead: number, wide: number, kind?: number) => number;
    const b = new VehicleBeams();
    b.begin(1);
    b.add({ ...car, smoothCone: true });
    b.add({ ...car, smoothCone: true, wide: true });
    b.add({ ...car, wide: true });
    b.end();
    expect(b.mesh.geometry.instanceCount).toBe(3);
    expect([0, 1, 2].map(i => b.mesh.geometry.attributes.iTail.getX(i))).toEqual([64, 80, 16]);
    expect(m.vertexShader).toContain('if ((int(iTail.x) & 64) != 0) vKind = -1.0;');
    const own = (x: number, s: number) => light(x, s, 0, -1);
    expect(own(0, 3)).toBeLessThan(0.2);
    for (const x of [-0.6, 0.6]) expect(own(x, 3)).toBeCloseTo(own(0, 3), 5);
    const line = Array.from({ length: 101 }, (_, i) => own((i - 50) / 10, 8));
    const widthAtHalf = line.filter(v => v >= Math.max(...line) / 2).length / 10;
    expect(widthAtHalf).toBeGreaterThan(4.5);
    expect(widthAtHalf).toBeLessThan(5.5);
    expect(own(2, 16)).toBeGreaterThan(own(-2, 16));
    expect(own(1, 25)).toBe(0);
    expect(light(2.5, 8, 1, -1)).toBeGreaterThan(own(2.5, 8));
    expect(light(0, 3, 1, -1)).toBeCloseTo(own(0, 3), 5);
    expect(light(-3.5, 8, 1, -1)).toBeLessThan(0.01);
    const reach = (right: number, wide: number) => { let far = 0; for (let s = 1; s < 30; s += 0.5) if (light(right, s, wide) > 0.03) far = s; return far; };
    for (const wide of [0, 1]) {
      expect(reach(1.5, wide)).toBeGreaterThan(reach(-1.5, wide) + 6);
      expect(light(0, 4, wide)).toBeGreaterThan(0.25);
      // do osy protijedoucího pruhu (3,5 m vlevo) nesvítí nikde
      for (let s = 1; s < 30; s++) expect(light(-3.5, s, wide)).toBeLessThan(0.01);
    }
    expect(light(2.5, 8, 1)).toBeGreaterThan(0.15); expect(light(-2.5, 8, 1)).toBeLessThan(0.03);
  });
  it('záře sedí na svítilnách i v kopci: příď výš, záď níž, zadní světla ve vlastní rozteči', () => {
    const b = new VehicleBeams(), dim = b.mesh.geometry.attributes.iDim, t = b.mesh.geometry.attributes.iTail;
    b.begin(1);
    b.add({ ...car, rise: 0.1, tailHalf: 0.72 });
    expect(dim.getZ(0)).toBeCloseTo(0.65 + 0.21, 5);
    expect(dim.getW(0)).toBeCloseTo(0.8 - 0.21, 5);
    expect(dim.getY(0) * t.getW(0)).toBeCloseTo(0.72, 5);
  });
  it('světla osobních aut leží v obrysu karoserie', () => {
    for (const s of Object.values(BODY_SPECS)) {
      const b = beamOf(s);
      expect(b.half).toBeGreaterThan(0.3);
      expect(b.half).toBeLessThan(1.1);
      expect(b.headY).toBeGreaterThan(0.3);
      expect(b.tailY).toBeLessThan(s.height);
    }
  });
  it.each(SHELL_BODIES)('v Ultra sedí záře na středu svítilen karoserie %s', body => {
    const spec = BODY_SPECS[body], m = packShell(body, 'mid').solid, lamps = SHELL_LAMPS[body]!;
    for (const end of ['head', 'tail'] as const) shellLamp(m, end, spec.length / 2).forEach((v, k) => expect(Math.abs(v - lamps[end][k]), `${body} ${end} ${k}`).toBeLessThan(0.02));
  });

  it('záře policejního vozu má správné rozměry a odstup', () => {
    const b = new VehicleBeams(), dim = b.mesh.geometry.attributes.iDim, inset = b.mesh.geometry.attributes.iInset;
    b.begin(1);
    b.add({ ...car, ...beamOf(BODY_SPECS.police, SHELL_LAMPS.police) });
    expect([dim.getY(0), dim.getW(0), inset.getY(0)]).toEqual([0.68, 0.82, 0.08].map((v) => Math.fround(v)));
  });

  it('kužel leží nad pásem trati, přechody i stopčárami', () => {
    const line = readFileSync('src/roads/RoadMeshes.ts', 'utf8').split('\n').find((l) => l.startsWith('float rlift'))!, lifts = (line.match(/0\.\d+/g) ?? []).map(Number);
    expect(lifts.length).toBeGreaterThan(2);
    // pás přizpůsobený terénu smí být ještě o 4 cm výš
    expect(CONE_LIFT).toBeGreaterThan(TRAM_LIFT + Math.max(...lifts) + 0.04);
  });
});
