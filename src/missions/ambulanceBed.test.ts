import { Scene, Vector3, type Mesh } from 'three';
import { expect, it } from 'vitest';
import type { Avatar } from '../player/Avatar';
import { AmbulanceScene, bendForks, makeStretcher } from './AmbulanceScene';

it('kolega dojde k prázdným nosítkům a bez skoku je odveze do sanitky', () => {
  const s = new AmbulanceScene(new Scene(), { add: () => 1, remove: () => {} } as never, () => 0, () => ({ temp: 15 }) as never);
  s.show({ patient: { x: 0, z: 0, heading: 0.4 }, posture: 'sit', seed: 3 } as never);
  const van = { x: 9, z: 4 };
  s.fetchBed(van);
  for (let i = 0; i < 600 && !s.bedReady; i++) s.update(0.05);
  expect(s.bedReady).toBe(true);
  const { stretcher, colleague } = s as unknown as { stretcher: { position: { x: number; z: number }; visible: boolean }; colleague: { root: { position: { x: number; z: number }; visible: boolean } } };
  const bed = stretcher.position, man = colleague.root.position;
  s.returnBed(van);
  let last = { bx: bed.x, bz: bed.z, mx: man.x, mz: man.z }, jump = 0;
  for (let i = 0; i < 600 && stretcher.visible; i++) {
    s.update(0.05);
    jump = Math.max(jump, Math.hypot(bed.x - last.bx, bed.z - last.bz), Math.hypot(man.x - last.mx, man.z - last.mz));
    last = { bx: bed.x, bz: bed.z, mx: man.x, mz: man.z };
  }
  expect(stretcher.visible || colleague.root.visible).toBe(false);
  expect(jump).toBeLessThan(0.2);
  expect(Math.hypot(bed.x - van.x, bed.z - van.z)).toBeLessThan(0.2);
  s.clear();
});

it('při převozu oba drží madla, kolega jde bez skoku a kola na obrubníku stojí na zemi', () => {
  // Obrubník 14 cm napříč cestou: vozovka začíná za z = 3.
  const ground = (_: number, z: number) => z > 3 ? 0 : 0.14;
  const s = new AmbulanceScene(new Scene(), { add: () => 1, remove: () => {} } as never, ground, () => ({ temp: 15 }) as never);
  s.show({ patient: { x: 0, z: 0, heading: 0 }, posture: 'lie', seed: 3 } as never);
  s.fetchBed({ x: 0, z: 9 });
  for (let i = 0; i < 900 && !s.bedReady; i++) s.update(0.05);
  s.lift();
  const inner = s as unknown as { stretcher: Mesh; colleague: Avatar; patient: Avatar; holding: boolean };
  const { stretcher, colleague, patient } = inner, man = colleague.root.position;
  const start = { x: stretcher.position.x, z: stretcher.position.z - 1.45 };
  let last = man.clone(), jump = 0, tilt = 0, hand = 0, wheel = 0, lift = 0;
  for (let i = 0; i < 400; i++) {
    const z = start.z + Math.max(0, i - 80) * 1.3 / 60;
    s.push({ x: start.x, z }, 0, 1 / 60);
    s.update(1 / 60);
    jump = Math.max(jump, Math.hypot(man.x - last.x, man.z - last.z));
    last = man.clone();
    tilt = Math.max(tilt, stretcher.rotation.x);
    stretcher.updateMatrixWorld(true);
    // žádné kolo se neboří pod zem a žádné nevisí
    for (const wz of [-0.68, 0.68]) {
      const bottom = stretcher.localToWorld(new Vector3(0.27, 0, wz)), y = Math.max(...[-0.095, -0.06, 0, 0.06, 0.095].map(d => ground(0, bottom.z + d) + Math.sqrt(0.01 - d * d) - 0.1));
      wheel = Math.max(wheel, Math.abs(bottom.y - y));
    }
    if (i < 120) continue;
    expect(inner.holding).toBe(true);
    for (const side of [0, 1] as const) {
      const bar = stretcher.localToWorld(new Vector3(side ? 0.21 : -0.21, 0.95, 1));
      hand = Math.max(hand, colleague.palmPoint(side).distanceTo(bar));
    }
    lift = Math.max(lift, Math.abs(patient.root.position.y - stretcher.position.y));
  }
  expect(jump).toBeLessThan(0.08);
  expect(tilt).toBeGreaterThan(0.08);
  expect(wheel).toBeLessThan(0.02);
  expect(hand).toBeLessThan(0.05);
  expect(lift).toBeLessThan(0.001);
  s.clear();
});

it('všechny díly nosítek na sebe navazují a kola stojí na zemi', () => {
  const mesh = makeStretcher(), p = mesh.geometry.attributes.position;
  mesh.geometry.computeBoundingBox();
  expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0, 3);
  expect(p.count / 3).toBeLessThan(2600);
});

it('na zkroucené zemi (obrubník napříč) stojí všechna čtyři kola', () => {
  const ground = (x: number, z: number) => x + z > 0 ? 0.14 : 0;
  const s = new AmbulanceScene(new Scene(), { add: () => 1, remove: () => {} } as never, ground, () => ({ temp: 15 }) as never);
  s.show({ patient: { x: 0, z: 0, heading: 0 }, posture: 'lie', seed: 3 } as never);
  const inner = s as unknown as { stretcher: Mesh; standBed(p: { x: number; z: number }, heading: number): void };
  let worst = 0, bent = 0;
  for (let d = -1; d <= 1; d += 0.05) {
    inner.standBed({ x: 0, z: d }, 0);
    const mesh = inner.stretcher, p = mesh.geometry.attributes.position, v = new Vector3();
    mesh.updateMatrixWorld(true);
    const low = [Infinity, Infinity, Infinity, Infinity];
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0.21) continue;
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      const k = (p.getX(i) > 0 ? 1 : 0) + (p.getZ(i) > 0 ? 2 : 0);
      low[k] = Math.min(low[k], v.y - ground(v.x, v.z));
    }
    // Kolo se smí o hranu obrubníku opřít z boku, pod povrch u své osy ale nesmí a viset také ne.
    [0, 1, 2, 3].forEach(k => {
      const at = mesh.localToWorld(new Vector3(k & 1 ? 0.27 : -0.27, 0, k & 2 ? 0.68 : -0.68));
      if (Math.abs(at.x + at.z) > 0.13) worst = Math.max(worst, Math.abs(low[k]));
    });
    bent = Math.max(bent, Math.abs((mesh.userData as { twist?: number }).twist ?? 0));
  }
  expect(bent).toBeGreaterThan(0.02);
  expect(worst).toBeLessThan(0.015);
  bendForks(inner.stretcher, 0);
  expect((inner.stretcher.userData as { twist: number }).twist).toBe(0);
  s.clear();
});

it('po přeložení je pacient připoutaný dvěma pásy těsně nad tělem', () => {
  const s = new AmbulanceScene(new Scene(), { add: () => 1, remove: () => {} } as never, () => 0, () => ({ temp: 15 }) as never);
  s.show({ patient: { x: 0, z: 0, heading: 0.4 }, posture: 'sit', seed: 3 } as never);
  s.fetchBed({ x: 0, z: 5 });
  for (let i = 0; i < 900 && !s.bedReady; i++) s.update(0.05);
  const inner = s as unknown as { stretcher: Mesh; straps: { mesh: Mesh } | null };
  s.lift();
  s.update(0.05);
  expect(inner.straps).toBeNull();
  for (let i = 0; i < 30; i++) s.update(0.05);
  const g = inner.straps!.mesh.geometry;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  expect(max.x).toBeLessThan(0.33);
  // pás končí u rámu pod podložkou a hrudní leží pod rameny
  expect(min.y).toBeLessThan(0.56);
  expect(min.z).toBeGreaterThan(-0.46);
  expect(max.y).toBeGreaterThan(0.78);
  expect(max.y).toBeLessThan(1.05);
  // hrudník směrem k hlavě (−z), nohy ke druhému konci
  expect(min.z).toBeLessThan(-0.25);
  expect(max.z).toBeGreaterThan(0.2);
  expect(g.attributes.position.count / 3).toBeLessThan(600);
  s.clear();
  expect(inner.straps).toBeNull();
});
