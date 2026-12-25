import { Matrix4, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { HOSE_LIFT, HOSE_SEGMENTS, HoseLine, hosePath, NOZZLE_AHEAD, NOZZLE_LENGTH, nozzleGrip, nozzleMouth, truckOutlet } from '../../src/effects/hoseLine';
import { Avatar } from '../../src/player/Avatar';

it('hadice leží na zemi, začíná u vozu a k proudnici se zvedá zezadu', () => {
  const from = new Vector3(0, 0.7, 0), to = new Vector3(0, 1.1, 12);
  const path = hosePath(from, to, (x) => x * 0.1, 0.03, 0);
  expect(path[0].distanceTo(from)).toBe(0);
  expect(path.at(-1)!.distanceTo(to)).toBe(0);
  for (const p of path.slice(1, -2)) expect(p.y).toBeCloseTo(p.x * 0.1 + 0.03 + HOSE_LIFT, 6);
  const hip = path.at(-2)!;
  expect(hip.z).toBeLessThan(to.z);
  expect(hip.y).toBeGreaterThan(0.6);
});

it('ústí proudnice drží před dlaní ve směru proudu, i při naklánění a otáčení', () => {
  const palm = new Vector3(3, 1.2, -4), hose = new HoseLine('C'), m = new Matrix4(), tip = new Vector3();
  for (const yaw of [0, 1.3, -2.6]) for (const pitch of [-0.4, 0, 0.7]) {
    const mouth = nozzleMouth(palm, yaw, pitch, new Vector3());
    expect(mouth.distanceTo(palm)).toBeCloseTo(NOZZLE_AHEAD, 6);
    expect(mouth.y - palm.y).toBeCloseTo(Math.sin(pitch) * NOZZLE_AHEAD, 6);
    // výstup smí být tentýž vektor jako dlaň
    expect(nozzleMouth(palm.clone(), yaw, pitch, tip).distanceTo(mouth)).toBeLessThan(1e-9);
    hose.hold(new Vector3(), mouth, () => 0, yaw, pitch);
    hose.mesh.getMatrixAt(HOSE_SEGMENTS + 1, m);
    expect(new Vector3(0, 0.5, 0).applyMatrix4(m).distanceTo(mouth)).toBeLessThan(1e-5);
  }
  hose.dispose();
});

it('hadice vychází z boku cisterny a vůz obejde, ať hasič stojí kdekoli', () => {
  for (const heading of [0, 1.1, -2.4]) for (const [x, z] of [[0.3, 9], [-0.4, 12], [4, 7], [-6, 0], [2, -8], [0.2, -7]]) {
    const s = Math.sin(heading), c = Math.cos(heading), truck = { pos: { x: 5, y: 0, z: -3 }, heading };
    const to = new Vector3(5 + c * x + s * z, 1.1, -3 - s * x + c * z), from = new Vector3(), hose = new HoseLine('C'), m = new Matrix4(), p = new Vector3();
    const local = (v: Vector3) => ({ x: (v.x - 5) * c - (v.z + 3) * s, z: (v.x - 5) * s + (v.z + 3) * c });
    const via = truckOutlet(truck, to, from);
    expect(Math.abs(local(from).x)).toBeCloseTo(1.08, 6);
    // hasič míří od vozu
    hose.lay(from, to, () => 0, Math.atan2(to.x - 5, to.z + 3), via);
    let last = from.clone();
    for (let i = 0; i < HOSE_SEGMENTS; i++) {
      hose.mesh.getMatrixAt(i, m);
      const a = p.set(0, -0.5, 0).applyMatrix4(m).clone(), b = p.set(0, 0.5, 0).applyMatrix4(m).clone(), l = local(b);
      expect(a.distanceTo(last)).toBeLessThan(0.08);
      expect(Math.abs(l.x) < 1.02 && Math.abs(l.z) < 3.35, `pod vozem ${l.x.toFixed(2)} ${l.z.toFixed(2)} pro ${x},${z}`).toBe(false);
      last = b;
    }
    expect(last.distanceTo(to)).toBeLessThan(0.08);
    hose.dispose();
  }
});

it('hasič drží proudnici oběma rukama', () => {
  for (const pitch of [-0.4, 0, 0.6]) {
    const a = new Avatar();
    a.setWork({ pitch, ...nozzleGrip(pitch) });
    for (let i = 0; i < 90; i++) a.animate(1 / 60, 0, 'hose');
    const mouth = nozzleMouth(a.palmPoint(0), 0, pitch, new Vector3()), dir = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    // pravá dlaň leží na ose proudnice, ne vedle ní
    const back = a.palmPoint(1).sub(mouth), along = -back.dot(dir);
    expect(back.addScaledVector(dir, along).length()).toBeLessThan(0.03);
    expect(along).toBeGreaterThan(0.4);
    expect(along).toBeLessThan(NOZZLE_LENGTH + 0.05);
    a.dispose();
  }
});
