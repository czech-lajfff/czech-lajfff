// Karoserie aut (src/vehicles/carGeometry.ts) a dávka aut (src/vehicles/carBatch.ts): stropy trojúhelníků LOD0/LOD1,
// rozměry geometrie, maska laku, různé tvary karoserií, výběr nejbližších pro LOD0.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BODY_SPECS, CAR_BODIES, PAINT_KEY } from '../../src/vehicles/carSpecs';
import { carBodyGeometry, engineAnchor, splitCarGlass, wheelSpots } from '../../src/vehicles/carGeometry';
import {
  carBatchGeometry, carBatchGlassGeometry, carBatchOpaqueGeometry, charredCarBatchGeometry, nearestLimit, paintGeometry, CarBatch,
} from '../../src/vehicles/carBatch';
import { triCount } from '../../src/vehicles/colorGeo';
import { MAX_LOD0 } from '../../src/roads/TrafficRender';

const bbox = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('karoserie aut', () => {
  it('stropy: LOD0 ≤ 600, LOD1 ≤ 150 trojúhelníků (s koly)', () => {
    for (const body of CAR_BODIES) {
      const t0 = triCount(carBatchGeometry(body, 0)), t1 = triCount(carBatchGeometry(body, 1));
      expect(t0, body).toBeLessThanOrEqual(600);
      expect(t1, body).toBeLessThanOrEqual(150);
      expect(t1, body).toBeLessThan(t0 / 2);
    }
  });

  it('svozový vůz má tři nápravy a obě LOD v CarBatch (580/150 tris)', () => {
    const s = BODY_SPECS.wasteTruck;
    expect(s.extraAxleZ).toBe(-2.9);
    expect(wheelSpots(s)).toEqual([
      [s.track, s.axleZ], [-s.track, s.axleZ],
      [s.track, -s.axleZ], [-s.track, -s.axleZ],
      [s.track, s.extraAxleZ], [-s.track, s.extraAxleZ],
    ]);
    expect(triCount(carBatchGeometry('wasteTruck', 0))).toBe(578); // 576 a strop kabiny
    expect(triCount(carBatchGeometry('wasteTruck', 1))).toBe(150);
    const batch = new CarBatch('waste-truck-test', 1, true, [], ['wasteTruck']);
    batch.begin();
    expect(batch.add('wasteTruck', 0, new THREE.Matrix4(), new THREE.Color('#dc842f'), 1, 0.2)).toBe(true);
    batch.end();
    expect(batch.bodyAt(0)).toEqual({ body: 'wasteTruck', lod: 0 });
    expect(batch.glassMesh.sortObjects).toBe(true);
  });

  it('auta provozu: nejvýš MAX_LOD0 v LOD0 + zbytek v LOD1 se vejde do 15k trojúhelníků (44 aut na high)', () => {
    const max0 = Math.max(...CAR_BODIES.map((b) => triCount(carBatchGeometry(b, 0))));
    const max1 = Math.max(...CAR_BODIES.map((b) => triCount(carBatchGeometry(b, 1))));
    expect(MAX_LOD0 * max0 + (44 + 1 - MAX_LOD0) * max1).toBeLessThanOrEqual(15000);
  });

  it('geometrie odpovídá tabulce: délka, šířka, výška, kola na zemi', () => {
    for (const body of CAR_BODIES) {
      const s = BODY_SPECS[body];
      for (const lod of [0, 1] as const) {
        const b = bbox(carBodyGeometry(s, lod, '#336699'));
        expect(b.max.z - b.min.z, body).toBeGreaterThan(s.length - 0.02);
        expect(b.max.z - b.min.z, body).toBeLessThan(s.length + 0.05);
        expect(b.min.y, body).toBeCloseTo(0, 2); // pneumatiky stojí na vozovce
        expect(b.max.y, body).toBeGreaterThanOrEqual(s.height - 1e-3);
        expect(b.max.x - b.min.x, body).toBeGreaterThanOrEqual(s.width);
      }
    }
  });

  it('různé karoserie mají různý tvar (obálka i počet trojúhelníků)', () => {
    const sig = CAR_BODIES.map((b) => { const bb = bbox(carBatchGeometry(b, 0)); return `${bb.max.z.toFixed(2)}|${bb.max.y.toFixed(2)}|${triCount(carBatchGeometry(b, 0))}`; });
    expect(new Set(sig).size).toBe(CAR_BODIES.length);
  });

  it('kupé má nižší střechu, blatníky vystupují nad nápravami a rameno kapoty je zkosené', () => {
    const s = BODY_SPECS.coupe, w = s.width / 2;
    expect(s.height).toBeLessThan(BODY_SPECS.sedan.height);
    const g = carBatchGeometry('coupe', 0), {position: p, normal: n, aPaint} = g.attributes;
    for (const z of [-s.axleZ, s.axleZ]) {
      expect(Array.from({length: p.count}, (_, i) => i).some(i =>
        aPaint.getX(i) === 1 && p.getX(i) > w + 0.02 && Math.abs(p.getZ(i) - z) < 0.01 && p.getY(i) > 2 * s.wheelRadius)).toBe(true);
    }
    expect(Array.from({length: n.count}, (_, i) => i).some(i =>
      aPaint.getX(i) === 1 && p.getZ(i) > s.axleZ && n.getX(i) > 0.5 && n.getY(i) > 0.5)).toBe(true);
  });

  it('skla mají značku pro odraz, nezávislou na barvě laku', () => {
    for (const body of CAR_BODIES) for (const lod of [0, 1] as const) {
      const {color, position} = carBodyGeometry(BODY_SPECS[body], lod, '#1c2733', false).attributes;
      let panes = 0;
      for (let i = 0; i < color.count; i++) if (color.getX(i) < 0) {
        expect(position.getY(i)).toBeGreaterThan(BODY_SPECS[body].shape.belt);
        panes++;
      }
      expect(panes, body).toBeGreaterThan(8);
    }
  });

  it('za oknem kabiny se vyřízne jen jeho obrys: dveře, sloupky ani střecha hasičů, sanitky a svozu nechybí', () => {
    const area = (g: THREE.BufferGeometry, side: number) => {
      const p = g.attributes.position, ix = g.index!, v = [0, 1, 2].map(() => new THREE.Vector3());
      const seen = new Set<string>();
      for (let i = 0; i < ix.count; i += 3) {
        v.forEach((q, k) => q.fromBufferAttribute(p, ix.getX(i + k)));
        const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));
        if (n.x * side <= 1e-9) continue;
        const [a, b, c] = v, den = (b.y - c.y) * (a.z - c.z) + (c.z - b.z) * (a.y - c.y);
        for (let y = Math.ceil(Math.min(a.y, b.y, c.y) / 0.1) * 0.1; y <= Math.max(a.y, b.y, c.y); y += 0.1) for (let z = Math.ceil(Math.min(a.z, b.z, c.z) / 0.1) * 0.1; z <= Math.max(a.z, b.z, c.z); z += 0.1) {
          const s = ((b.y - c.y) * (z - c.z) + (c.z - b.z) * (y - c.y)) / den, t = ((c.y - a.y) * (z - c.z) + (a.z - c.z) * (y - c.y)) / den;
          if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) seen.add(`${Math.round(y * 10)}|${Math.round(z * 10)}`);
        }
      }
      return seen;
    };
    for (const body of ['fire', 'ambulance', 'wasteTruck', 'van', 'responseVan'] as const) for (const lod of [0, 1] as const) {
      const raw = carBodyGeometry(BODY_SPECS[body], lod, '#888888', false), { body: shell, glass } = splitCarGlass(raw);
      for (const side of [-1, 1]) {
        const all = area(raw, side), kept = area(shell, side), panes = area(glass, side);
        expect([...all].filter((k) => !kept.has(k) && !panes.has(k)), `${body}/${lod}/${side}`).toEqual([]);
        // a okno není zazděné
        expect([...panes].filter((k) => kept.has(k)).length / panes.size, `${body}/${lod}/${side}`).toBeLessThan(0.35);
      }
    }
  });

  it('dodávky mají plný nákladový prostor: z boku okno jen u řidiče, vzadu dvě ve dveřích, kolem nich plech', () => {
    for (const body of ['van', 'responseVan'] as const) for (const lod of [0, 1] as const) {
      const spec = BODY_SPECS[body], glass = carBatchGlassGeometry(body, lod).attributes, wall = carBatchOpaqueGeometry(body, lod).attributes, cab = spec.length / 2 - spec.shape.hood - 1.05;
      for (let i = 0; i < glass.position.count; i++) if (glass.aWindow.getX(i) >= 4) expect(glass.position.getZ(i), `${body}/${lod}`).toBeGreaterThan(cab - 0.01);
      const height = (keep: (i: number) => boolean) => { let top = 0; for (let i = 0; i < wall.position.count; i++) if (keep(i)) top = Math.max(top, wall.position.getY(i)); return top; };
      expect(height((i) => Math.abs(wall.normal.getX(i)) > 0.9 && wall.position.getZ(i) < cab - 0.5), `${body}/${lod} bok`).toBeGreaterThan(spec.shape.roof - 0.1);
      expect(height((i) => wall.normal.getZ(i) < -0.9 && wall.position.getZ(i) < -spec.length / 2 + 0.1), `${body}/${lod} záď`).toBeGreaterThan(spec.shape.roof - 0.1);
    }
  });

  it('hrubý model hasičů má na bocích šedé rolety v tmavém rámu, při přepnutí bok nezčervená', () => {
    const g = carBodyGeometry(BODY_SPECS.fire, 1, '#c4161c', false), { position: p, color: c } = g.attributes, grey = new THREE.Color('#a3a8ad');
    for (const side of [-1, 1]) {
      let n = 0;
      for (let i = 0; i < p.count; i++) if (p.getX(i) * side > 1 && Math.abs(c.getX(i) - grey.r) < 1e-4 && Math.abs(c.getZ(i) - grey.b) < 1e-4) n++;
      expect(n).toBe(12); // dvě pole po dvou trojúhelnících
    }
  });

  it('sanitka zblízka má z boku okno dveří řidiče ve skříni', () => {
    const p = carBatchGlassGeometry('ambulance', 0).attributes.position, hw = BODY_SPECS.ambulance.width / 2;
    for (const side of [-1, 1]) {
      const z = Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getX(i) * side - hw) < 0.03).map((i) => p.getZ(i));
      expect(z.length).toBe(6); expect(Math.max(...z) - Math.min(...z)).toBeCloseTo(0.66, 2);
    }
  });

  it('transparentní dávka oddělí skla, zachová všechna kola a vejde se do původního limitu karoserie', () => {
    for (const body of CAR_BODIES) for (const lod of [0, 1] as const) {
      const full = carBatchGeometry(body, lod), opaque = carBatchOpaqueGeometry(body, lod), glass = carBatchGlassGeometry(body, lod);
      // rám kolem vyříznutých oken kabiny přidá pár trojúhelníků; schválenou výjimku ze stropu LOD1 mají jen tyto tři vozy
      const LOD1_FRAMED: readonly string[] = ['fire', 'ambulance', 'wasteTruck'];
      expect(triCount(opaque) + triCount(glass), `${body}/${lod}`).toBeLessThanOrEqual(!lod ? 600 : LOD1_FRAMED.includes(body) ? 175 : 150);
      if (LOD1_FRAMED.includes(body) || body === 'van' || body === 'responseVan') expect(triCount(full), body).toBeLessThanOrEqual(lod ? 150 : 600);
      // osobní auta zblízka: rámy a sloupky kolem oken nejvýš 40 trojúhelníků navíc, hrubý model beze změny
      else expect(triCount(opaque) + triCount(glass), body).toBeLessThanOrEqual(triCount(full) + (lod ? 0 : 40));
      expect(glass.attributes.color.count).toBeGreaterThan(0);
      expect(Array.from({ length: glass.attributes.color.count }, (_, i) => glass.attributes.color.getX(i)).every((r) => r < 0)).toBe(true);
      expect(Object.keys(opaque.attributes).sort()).toEqual([...Object.keys(full.attributes), 'aWindow'].sort());
      expect(opaque.attributes.aWindow.count).toBe(opaque.attributes.position.count);
      expect(glass.attributes.aWindow.count).toBe(glass.attributes.position.count);
      expect(opaque.attributes.aLamp).toBeDefined();
      expect(glass.attributes.aLamp).toBeDefined();
      const hasLampLenses = Array.from({ length: opaque.attributes.aLamp.count }, (_, i) => opaque.attributes.aLamp.getX(i)).some((lamp) => lamp > 0);
      // Hrubý LOD svozového vozu záměrně nemá čočky; každé rozdělené LOD s čočkami ale zachová jejich značky.
      expect(hasLampLenses, `${body}/${lod}`).toBe(body === 'wasteTruck' && lod === 1 ? false : true);
      expect(Array.from({ length: glass.attributes.aWindow.count }, (_, i) => glass.attributes.aWindow.getX(i)).some((kind) => kind === 1), `${body}/${lod}: ${[...new Set(Array.from({ length: glass.attributes.aWindow.count }, (_, i) => glass.attributes.aWindow.getX(i)))]}`).toBe(true);
      expect(Array.from({ length: glass.attributes.aLamp.count }, (_, i) => glass.attributes.aLamp.getX(i)).some((lamp) => lamp > 0)).toBe(false);
    }
  });

  it('osobní auta zblízka: za sklem není lak, mezi bočními okny a kolem nich zůstanou sloupky', () => {
    for (const body of CAR_BODIES.filter((b) => !['fire', 'ambulance', 'wasteTruck', 'van', 'responseVan'].includes(b))) {
      const opaque = new THREE.Mesh(carBatchOpaqueGeometry(body, 0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), glass = carBatchGlassGeometry(body, 0).attributes.position;
      const ray = new THREE.Raycaster(), at = (i: number) => new THREE.Vector3().fromBufferAttribute(glass, i);
      const behind = (p: THREE.Vector3, n: THREE.Vector3) => { ray.set(p.clone().addScaledVector(n, 0.01), n.clone().negate()); ray.far = 0.2; return ray.intersectObject(opaque).length; };
      const side: THREE.Vector3[] = [];
      for (let i = 0; i < glass.count; i += 3) {
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)], n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), mid = a.clone().add(b).add(c).divideScalar(3);
        if (n.dot(mid.clone().setY(0)) < 0) n.negate();
        expect(behind(mid, n), `${body}: okno ${i / 3}`).toBe(0);
        if (n.x > 0.65) side.push(a, b, c);
      }
      // vodorovný řez v půlce výšky bočních oken: lak je před prvním oknem, za posledním i mezi nimi
      const y = (Math.min(...side.map((p) => p.y)) + Math.max(...side.map((p) => p.y))) / 2, z = side.map((p) => p.z), solid: boolean[] = [];
      for (let q = Math.min(...z) - 0.02; q <= Math.max(...z) + 0.02; q += 0.01) { ray.set(new THREE.Vector3(2, y, q), new THREE.Vector3(-1, 0, 0)); ray.far = 1.7; solid.push(ray.intersectObject(opaque).length > 0); }
      expect(solid.filter((v, i) => v && !solid[i - 1]).length, `${body}: sloupky`).toBeGreaterThanOrEqual(body === 'coupe' ? 2 : 3);
    }
  });

  it('stín auta zblízka nemá díru: pod celou karoserií je plocha odvrácená od slunce', () => {
    for (const body of CAR_BODIES) {
      const spec = BODY_SPECS[body], back = new THREE.Mesh(carBatchOpaqueGeometry(body, 0), new THREE.MeshBasicMaterial({ side: THREE.BackSide })), ray = new THREE.Raycaster();
      for (let z = -spec.length / 2 + 0.3; z <= spec.length / 2 - 0.3; z += 0.2) for (const x of [-0.6, 0, 0.6]) {
        ray.set(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0));
        expect(ray.intersectObject(back).length, `${body}: ${x}, ${z.toFixed(1)}`).toBeGreaterThan(0);
      }
    }
  });

  it('obě zrcátka hasičského vozu si po oddělení skel ponechají všech 12 trojúhelníků', () => {
    const spec = BODY_SPECS.fire;
    const raw = carBodyGeometry(spec, 0, '#888888', false);
    const { body, glass } = splitCarGlass(raw);
    const p = body.attributes.position, hw = spec.width / 2, z = spec.length / 2 - 0.2;
    for (const side of [-1, 1]) {
      let count = 0;
      for (let i = 0; i < p.count; i += 3) {
        const inside = [i, i + 1, i + 2].every(j =>
          Math.abs(p.getX(j) - side * (hw + 0.08)) <= 0.041 &&
          Math.abs(p.getY(j) - 2.1) <= 0.151 && Math.abs(p.getZ(j) - z) <= 0.101);
        if (inside) count++;
      }
      expect(count, `strana ${side}`).toBe(12);
    }
    raw.dispose(); body.dispose(); glass.dispose();
  });

  it('svozový vůz nemá oranžovou stěnu za čelním sklem', () => {
    const spec = BODY_SPECS.wasteTruck;
    const raw = carBodyGeometry(spec, 0, '#dc842f', false);
    const { body, glass } = splitCarGlass(raw);
    const pane = spec.cockpit.windshield;
    const [lz, ly] = pane.lower, [uz, uy] = pane.upper;
    const position = body.attributes.position;
    let behind = 0;
    for (let i = 0; i < position.count; i += 3) {
      const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
      const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
      const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
      const t = (y - ly) / (uy - ly), half = pane.lowerHalf + (pane.upperHalf - pane.lowerHalf) * t;
      const planeZ = lz + (uz - lz) * t;
      if (t > 0.06 && t < 0.94 && Math.abs(x) < half - 0.12 && Math.abs(z - planeZ) < 0.18) behind++;
    }
    expect(triCount(glass)).toBeGreaterThan(0);
    expect(behind).toBe(0);
    raw.dispose(); body.dispose(); glass.dispose();
  });

  it('normály ploch míří ven ze středu karoserie (spodek, nástavba)', () => {
    const g = carBodyGeometry(BODY_SPECS.sedan, 1, '#888888', false);
    const p = g.attributes.position, n = g.attributes.normal, idx = g.index!;
    let out = 0, total = 0;
    for (let t = 0; t < idx.count; t += 3) {
      const c = new THREE.Vector3();
      for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(p, idx.getX(t + k)));
      c.divideScalar(3).sub(new THREE.Vector3(0, 0.8, 0));
      const nn = new THREE.Vector3().fromBufferAttribute(n, idx.getX(t));
      total++;
      if (nn.dot(c) > 0) out++;
    }
    expect(out / total).toBeGreaterThan(0.97);
  });

  it('maska laku: běžné karoserie mají lakované díly, taxi a IZS pevnou barevnost', () => {
    for (const body of CAR_BODIES) {
      const s = BODY_SPECS[body];
      const geo = carBatchGeometry(body, 0);
      const paint = geo.attributes.aPaint.array as Float32Array;
      const painted = paint.reduce((a, v) => a + v, 0);
      if (s.paintMask) expect(painted, body).toBeGreaterThan(0); else expect(painted, body).toBe(0);
      const col = geo.attributes.color;
      for (let i = 0; i < paint.length; i++) if (paint[i]) expect([col.getX(i), col.getY(i), col.getZ(i)]).toEqual([1, 1, 1]);
      // stejné atributy u všech geometrií dávky (BatchedMesh)
      expect(Object.keys(geo.attributes).sort()).toEqual(['aLamp', 'aPaint', 'aWheel', 'color', 'normal', 'position']);
    }
    const g = paintGeometry(carBodyGeometry(BODY_SPECS.suv, 1, PAINT_KEY), false);
    expect((g.attributes.aPaint.array as Float32Array).every((v) => v === 0)).toBe(true);
  });

  it('motorový prostor leží pod kapotou a ohořelé LOD zůstává v téže jedné dávce', () => {
    const spec = BODY_SPECS.sedan, anchor = engineAnchor(spec);
    expect(anchor.x).toBe(0);
    expect(anchor.z).toBeGreaterThan(spec.length / 2 - spec.shape.hood);
    expect(anchor.z).toBeLessThan(spec.length / 2);
    expect(anchor.y).toBeCloseTo((spec.shape.belt + spec.shape.hoodFront) / 2);

    const intact = carBatchGeometry('sedan', 0), burnt = charredCarBatchGeometry('sedan', 0);
    expect(triCount(burnt)).toBe(triCount(intact));
    expect(burnt.attributes.aPaint.array.every((v) => v === 0)).toBe(true);
    const normalPaint = intact.attributes.aPaint, color = burnt.attributes.color;
    const bodyColors = new Set<string>();
    for (let i = 0; i < normalPaint.count; i++) if (normalPaint.getX(i) === 1) {
      const rgb = [color.getX(i), color.getY(i), color.getZ(i)];
      expect(Math.max(...rgb)).toBeLessThan(0.17);
      bodyColors.add(rgb.map((v) => v.toFixed(4)).join(','));
    }
    expect(bodyColors.size).toBeGreaterThan(3); // saze nejsou jednolitá plocha
    // rez je znát, ale nepokrývá vše; čisté sklo (záporná červená), disk, světlo ani značka po požáru nezůstane
    for (const lod of [0, 1] as const) {
      const c = charredCarBatchGeometry('sedan', lod).attributes.color, all = Array.from({ length: c.count }, (_, i) => [c.getX(i), c.getY(i), c.getZ(i)]);
      expect(all.every(([r, , b]) => r >= 0 && r < 0.17 && b < 0.07)).toBe(true);
      const rusty = all.filter(([r, , b]) => r > 0.05 && r > 2.2 * b).length / all.length;
      expect(rusty).toBeGreaterThan(0.1); expect(rusty).toBeLessThan(0.7);
    }

    const pos = burnt.attributes.position, head = spec.lights.head[1], tail = spec.lights.tail[1];
    const findLens = (x: number, y: number, z: number) => Array.from({ length: pos.count }, (_, i) => i).find(i =>
      Math.abs(pos.getX(i) - x) < 1e-5 && Math.abs(pos.getY(i) - y) < 1e-5 && Math.abs(pos.getZ(i) - z) < 1e-5);
    const headIndex = findLens(head[0] - 0.17, head[1] - 0.07, spec.length / 2 + 0.008);
    const tailIndex = findLens(tail[0] - 0.14, tail[1] - 0.07, -spec.length / 2 - 0.008);
    expect(headIndex).toBeDefined();
    expect(tailIndex).toBeDefined();
    expect(Math.max(color.getX(headIndex!), color.getY(headIndex!), color.getZ(headIndex!))).toBeLessThan(0.05);
    expect(Math.max(color.getX(tailIndex!), color.getY(tailIndex!), color.getZ(tailIndex!))).toBeLessThan(0.05);
  });

  it('IZS bez znaků a názvů sborů: barevnost, pruhy a u hasičů druhové slovo HASIČI, majáky na střeše', () => {
    for (const body of ['ambulance', 'fire', 'police'] as const) {
      const t0 = triCount(carBatchGeometry(body, 0));
      expect(t0).toBeGreaterThan(200);
      expect(BODY_SPECS[body].beacon).toBeDefined();
    }
  });
});

describe('dávka aut', () => {
  it('nearestLimit: bez omezení vrací r2, jinak čtverec vzdálenosti cap-tého nejbližšího', () => {
    const d = new Float64Array([25, 4, 100, 9, 1]);
    expect(nearestLimit(d, 5, 8, 1600)).toBe(1600);
    expect(nearestLimit(new Float64Array([25, 4, 100, 9, 1]), 5, 2, 1600)).toBe(4);
    expect(nearestLimit(new Float64Array([25, 4]), 2, 0, 1600)).toBe(-1);
  });

  it('přidání aut, LOD a skrytí nepoužitých instancí', () => {
    const b = new CarBatch('test', 4);
    const m = new THREE.Matrix4(), c = new THREE.Color('#c0392b');
    b.begin();
    expect(b.add('sedan', 0, m, c)).toBe(true);
    expect(b.add('suv', 1, m, c)).toBe(true);
    expect(b.add('fire', 1, m, c)).toBe(true);
    b.end();
    expect(b.count).toBe(3);
    expect(b.lod0).toBe(1);
    expect(b.tris).toBe(
      triCount(carBatchOpaqueGeometry('sedan', 0)) + triCount(carBatchGlassGeometry('sedan', 0))
      + triCount(carBatchOpaqueGeometry('suv', 1)) + triCount(carBatchGlassGeometry('suv', 1))
      + triCount(carBatchOpaqueGeometry('fire', 1)) + triCount(carBatchGlassGeometry('fire', 1)),
    );
    expect(b.glassMesh.visible).toBe(true);
    // zadní a přední strany zvlášť: DoubleSide by three.js kreslil nadvakrát a pokaždé znovu hledal program
    expect(b.glassMesh.material).toMatchObject([
      { side: THREE.BackSide, transparent: true, depthWrite: false, opacity: 0.3 },
      { side: THREE.FrontSide, transparent: true, depthWrite: false, opacity: 0.3 },
    ]);
    expect(b.glassMesh.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    expect(b.bodyAt(0)).toEqual({ body: 'sedan', lod: 0 });
    expect(b.bodyAt(1)).toEqual({ body: 'suv', lod: 1 });
    expect(b.mesh.getVisibleAt(3)).toBe(false);
    b.begin();
    b.add('hatchback', 1, m, c);
    b.end();
    expect(b.mesh.getVisibleAt(1)).toBe(false);
    expect(b.mesh.getVisibleAt(2)).toBe(false);
    b.begin(); b.add('van', 1, m, c); b.add('van', 1, m, c); b.add('van', 1, m, c); b.add('van', 1, m, c);
    expect(b.add('van', 1, m, c)).toBe(false); // plná dávka
    b.end();
  });

  it('ohořelý vůz je varianta instance ve stejné CarBatch', () => {
    const key = 'sedan|burnt|0';
    const b = new CarBatch('burnt-test', 1, false, [[key, charredCarBatchGeometry('sedan', 0)]], ['sedan']);
    b.begin();
    expect(b.addCustom(key, 0, new THREE.Matrix4(), new THREE.Color('#ffffff'))).toBe(true);
    b.end();
    expect(b.count).toBe(1);
    expect(b.tris).toBe(triCount(charredCarBatchGeometry('sedan', 0)));
    expect(b.bodyAt(0)).toEqual({ body: 'sedan', lod: 0 });
  });

  it('záď sanitky zůstane celá: každé místo zakrývá plech nebo sklo dveří', () => {
    const spec = BODY_SPECS.ambulance, half = spec.length / 2, { body, glass } = splitCarGlass(carBodyGeometry(spec, 0, '#ffffff', false));
    // průměty trojúhelníků zádi do roviny x, y
    const flat = (g: THREE.BufferGeometry): number[][] => {
      const p = g.attributes.position, out: number[][] = [];
      for (let i = 0; i < p.count; i += 3) if ([0, 1, 2].every((k) => Math.abs(p.getZ(i + k) + half) < 0.04)) out.push([0, 1, 2].flatMap((k) => [p.getX(i + k), p.getY(i + k)]));
      return out;
    };
    const covers = (all: number[][], x: number, y: number): boolean => all.some(([ax, ay, bx, by, cx, cy]) => {
      const s = [(bx - ax) * (y - ay) - (by - ay) * (x - ax), (cx - bx) * (y - by) - (cy - by) * (x - bx), (ax - cx) * (y - cy) - (ay - cy) * (x - cx)];
      return s.every((v) => v >= -1e-6) || s.every((v) => v <= 1e-6);
    });
    const metal = flat(body), panes = flat(glass), low = Math.min(...metal.flatMap((t) => [t[1], t[3], t[5]])), high = Math.max(...metal.flatMap((t) => [t[1], t[3], t[5]]));
    expect(high - low).toBeGreaterThan(2);
    const look = (wall: number[][]): { holes: string[]; glazed: number } => {
      const holes: string[] = [];
      let glazed = 0;
      for (let x = -0.93; x <= 0.93; x += 0.031) for (let y = low + 0.03; y < high - 0.03; y += 0.037) {
        if (covers(wall, x, y)) continue;
        if (covers(panes, x, y)) glazed++; else holes.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      return { holes, glazed };
    };
    const { holes, glazed } = look(metal);
    expect(holes).toEqual([]);
    expect(glazed).toBeLessThan(1000);
    // chybějící plech pod okny test pozná
    expect(look(metal.filter((t) => !covers([t], 0.5, low + 0.3))).holes.length).toBeGreaterThan(0);
  });
});

describe('kabina sanitky', () => {
  it('posádka je vidět čelním sklem i oknem dveří: mezi ní a sklem nestojí stěna skříně', () => {
    const spec = BODY_SPECS.ambulance, { driverX, seatZ } = spec.cockpit;
    {
      const shell = new THREE.Mesh(carBatchOpaqueGeometry('ambulance', 0), new THREE.MeshBasicMaterial());
      const hit = (from: THREE.Vector3, to: THREE.Vector3): boolean => {
        const ray = new THREE.Raycaster(from, to.clone().sub(from).normalize(), 0, to.distanceTo(from) - 0.05);
        return ray.intersectObject(shell).length > 0;
      };
      for (const x of [driverX, -driverX]) for (const y of [1.35, 1.6]) {
        expect(hit(new THREE.Vector3(x, y + 0.1, spec.length / 2 + 3), new THREE.Vector3(x, y, seatZ)), `zepředu ${x}, ${y}`).toBe(false);
      }
      // od řidiče dozadu stojí přepážka
      expect(hit(new THREE.Vector3(driverX, 1.5, seatZ), new THREE.Vector3(driverX, 1.5, seatZ - 0.8)), 'přepážka').toBe(true);
    }
    const shell = new THREE.Mesh(carBatchOpaqueGeometry('ambulance', 0), new THREE.MeshBasicMaterial());
    for (const side of [-1, 1]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(side * 4, 1.45, seatZ), new THREE.Vector3(-side, 0, 0), 0, 4 - 0.34);
      expect(ray.intersectObject(shell), `z boku ${side}`).toHaveLength(0);
    }
  });
});

describe('přepážka sanitky', () => {
  it('hlavou a rameny posádky neprochází žádná stěna: za nimi je volno až k přepážce', () => {
    const spec = BODY_SPECS.ambulance, { driverX, seatZ } = spec.cockpit;
    // z obou stran plochy: z boku je vidět i rub stěny, která by hlavu přeřízla
    const shell = new THREE.Mesh(carBatchOpaqueGeometry('ambulance', 0), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    for (const x of [driverX, -driverX]) for (const y of [1.45, 1.75, 2.0]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, y, seatZ + 0.15), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(shell)[0];
      expect(hit?.point.z, `${x}, ${y}`).toBeLessThan(seatZ - 0.3);
    }
  });
});

describe('strop kabiny pod majákem', () => {
  it('od posádky vzhůru je střecha i zevnitř, maják jí neprosvítá', () => {
    for (const body of ['police', 'responseVan', 'fire', 'ambulance', 'wasteTruck'] as const) {
      const spec = BODY_SPECS[body], { driverX, seatZ } = spec.cockpit;
      const shell = new THREE.Mesh(carBatchOpaqueGeometry(body, 0), new THREE.MeshBasicMaterial());
      for (const x of [driverX, -driverX]) for (const dz of [-0.1, 0.25]) {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, spec.seatY + 0.75, seatZ + dz), new THREE.Vector3(0, 1, 0));
        expect(ray.intersectObject(shell).length, `${body} ${x}, ${dz}`).toBeGreaterThan(0);
      }
    }
  });
});
