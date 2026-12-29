import { Ray, Vector3 } from 'three';
import type { DataTexture } from 'three';
import { expect, it } from 'vitest';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, proportions } from '../../src/people/archetypes';
import { PAINT_TEXELS } from '../../src/people/carried';
import { buildFigure } from '../../src/people/figure';
import { generatePerson } from '../../src/people/generator';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { PALETTE_SIZE, PART } from '../../src/people/rig';
import type { HeadWear } from '../../src/people/wear';

it('tvar se mění s oblečením bez změny geometrie nebo rukavic, dítě nedostane baret', () => {
  const people = new PeopleRenderer(), base = generatePerson(29, { month: 12, temp: 0 });
  const look = (body: number, head: HeadWear) => ({ ...base, arch: archetypeIndex(body, CUT.JACKET_WINTER), wear: { ...base.wear!, head } });
  const id = people.add(look(0, 'beanie'), 0, 0, -3);
  const read = () => {
    const data = (people as unknown as { pal: DataTexture }).pal.image.data as Float32Array;
    const start = id * PAINT_TEXELS * 4 + PALETTE_SIZE;
    return Array.from(data.slice(start, start + 4));
  };
  const geometry = people.mesh.getGeometryIdAt(id), original = read();
  expect(original.slice(0, 2)).toEqual([0, 0]);
  for (const head of ['slouch', 'pom', 'beret'] as const) {
    people.setLook(id, look(0, head));
    const [y, r, ...rest] = read(), body = proportions(BODIES[0]);
    expect(y).toBeCloseTo(-body.headY - 0.51 * body.headR);
    expect(r).toBeCloseTo(head === 'beret' ? -body.headR : 0.24);
    expect(rest).toEqual(original.slice(2));
    expect(people.mesh.getGeometryIdAt(id)).toBe(geometry);
  }
  people.setLook(id, look(5, 'pom'));
  expect(read()[1]).toBeCloseTo(0.14);
  for (const body of [4, 5, 6]) { // děti a senior s krempou
    people.setLook(id, look(body, 'beret'));
    expect(read().slice(0, 2)).toEqual([0, 0]);
  }
  people.setLook(id, look(0, 'beanie'));
  expect(read()).toEqual(original);
  people.dispose();
});

it('drdol pod zimní čepicí neprorůstá temenem', () => {
  const arch = archetypeIndex(7, CUT.COAT_WINTER);
  for (const level of [0, 1] as const) {
    const g = buildFigure(arch, level, 'bun'), rig = g.attributes.aRig;
    const p = proportions(BODIES[ARCHETYPES[arch].body]);
    const back = [...g.index!.array].filter((i) => rig.getY(i) === PART.HAIR && g.attributes.position.getZ(i) < p.headZ);
    expect(back.length).toBeGreaterThan(0);
    expect(Math.min(...back.map((i) => g.attributes.position.getZ(i)))).toBeGreaterThan(p.headZ - p.headR * 1.05);
    g.dispose();
  }
});

it('čepice kryje vrcholy i středy trojúhelníků čela, temene a vlasů nad nakloněným lemem', () => {
  for (const hair of ['bun', 'long', 'ponytail'] as const) for (const body of [0, 1, 2, 3, 4, 5, 7]) for (const level of [0, 1] as const) {
    const g = buildFigure(archetypeIndex(body, CUT.JACKET_WINTER), level, hair);
    const { headR: r, headY, headZ } = proportions(BODIES[body]);
    const { position, aRig } = g.attributes;
    const points: Vector3[] = [], cap: Vector3[][] = [];
    for (let i = 0; i < g.index!.count; i += 3) {
      const ids = [0, 1, 2].map(k => g.index!.getX(i + k));
      const part = aRig.getY(ids[0]);
      const tri = ids.map(k => new Vector3().fromBufferAttribute(position, k).sub(new Vector3(0, headY, headZ)));
      if (part === PART.ACCENT && tri.every(v => v.y > 0)) cap.push(tri);
      if (part === PART.SKIN || part === PART.HAIR) points.push(...tri, tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3));
    }
    const covered = points.filter(v => v.y >= (level ? 0.27 * r : 0.04 * r + (1.232 * r * Math.cos(0.46 * Math.PI) + Math.sin(0.12) * (v.z + 0.03 * r)) / Math.cos(0.12)));
    expect(covered.length).toBeGreaterThan(0);
    for (const shape of ['beanie', 'slouch', 'beret']) {
      // Stejný posun jako v shapeCap. Baret zkoušíme i na dětské hlavě, ačkoli se dětem nepřiděluje.
      const shell = cap.map(t => t.map(p => {
        const v = p.clone(), h = Math.max(0, v.y - 0.51 * r);
        if (shape === 'slouch') {
          v.y += (BODIES[body].kind === 'child' ? 0.14 : 0.24) * h * (1.8 - 9.5 * h);
          v.z -= 0.46 * h;
        } else if (shape === 'beret') v.x += (0.52 + 0.62 * v.x / r) * h;
        return v;
      }));
      const ray = new Ray(new Vector3(), new Vector3(0, 1, 0)), hit = new Vector3();
      const outside = covered.filter(v => {
        ray.origin.copy(v);
        return !shell.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit));
      });
      expect(outside.length, JSON.stringify({ body, level, shape, point: outside[0] })).toBe(0);
    }
    g.dispose();
  }
});
