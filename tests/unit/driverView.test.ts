// Místo řidiče tramvaje: oči v kabině prvního článku, volný výhled čelním sklem, pult s pákou a displejem.
import { coachLight } from '../../src/transit/UltraTransit';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { shownDistance } from '../../src/transit/driverDisplay';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { archetypeIndex, CUT } from '../../src/people/archetypes';
import { bodyIndex, PLAYER_BODIES } from '../../src/player/playerLook';
import { posedEye } from '../../src/vehicles/boatView';
import { cabFrame, deskRig, displayMatrix, DRIVER_ROOT, driverEye, drivenInside, DRIVER_PITCH, plainFront } from '../../src/transit/driverView';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import { MAT } from '../../src/vehicles/ultra/parts';
import { packCoach, unpackMesh, WHEEL_SCALE } from '../../src/vehicles/ultra/shellPack';
import { DISPLAY, HAND_REST, LEVER, TRAM_EYE } from '../../src/vehicles/ultra/tramDesk';

const c = COACHES['articulated-0'];
const ultraNode = () => { const node = new THREE.Object3D(); node.userData.ultraCabin = { front: { matrix: new THREE.Matrix4(), floor: c.floor, half: c.half } }; return node; };
const eyeOf = (node: THREE.Object3D) => driverEye(cabFrame(node, new THREE.Matrix4()), { pos: new THREE.Vector3(), heading: 9, pitch: 9 });
const hit = (mesh: THREE.Mesh, eye: THREE.Vector3, dir: THREE.Vector3) => new THREE.Raycaster(eye, dir.normalize(), 0.1, 12).intersectObject(mesh)[0];
const look = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const shape = (g: THREE.BufferGeometry) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

it.each(['jednoduchý vůz', 'Ultra'])('%s: řidič vidí na trať, pod sklem má pult a za sebou příčku', (kind) => {
  const mesh = shape(kind === 'Ultra' ? unpackMesh(packCoach('articulated-0', 'near').solid) : drivenInside()), { pos, heading, pitch } = eyeOf(kind === 'Ultra' ? ultraNode() : new THREE.Object3D());
  expect([heading, pitch]).toEqual([0, DRIVER_PITCH]);
  for (const yaw of [-0.45, -0.2, 0, 0.2, 0.45]) for (const p of [-0.25, -0.1, 0, 0.1]) expect(hit(mesh, pos, look(yaw, p)), `${yaw}/${p}`).toBeUndefined();
  expect(hit(mesh, pos, look(0, -0.85)).distance).toBeLessThan(1.3);
  expect(hit(mesh, pos, look(Math.PI, -0.95)).distance).toBeLessThan(1.3);
}, 60_000);

it('přístroje a displej míří k řidiči a nic je nezakrývá, páka je v dosahu levé ruky', () => {
  const packed = packCoach('articulated-0', 'near').solid, g = unpackMesh(packed), mesh = shape(g), node = ultraNode(), { pos } = eyeOf(node), mat = g.getAttribute('aInfo'), seen = (m: number) => {
    const at = new THREE.Vector3(), p = g.getAttribute('position'), v = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < mat.count; i++) if (mat.getX(i) === m) { at.add(v.fromBufferAttribute(p, i)); n++; }
    return at.divideScalar(n);
  };
  const gauge = hit(mesh, pos, seen(MAT.GAUGE).sub(pos));
  expect(mat.getX(gauge.face!.a)).toBe(MAT.GAUGE);
  expect(gauge.face!.normal.dot(new THREE.Vector3().subVectors(pos, gauge.point).normalize())).toBeGreaterThan(0.95);
  const m = displayMatrix(cabFrame(node, new THREE.Matrix4()), new THREE.Matrix4()), corner = (x: number, y: number) => new THREE.Vector3(x, y, 0).applyMatrix4(m);
  expect(new THREE.Vector3().setFromMatrixColumn(m, 2).normalize().dot(corner(0, 0).sub(pos).negate().normalize())).toBeGreaterThan(0.95);
  for (const x of [-0.48, 0.48]) for (const y of [-0.48, 0.48]) {
    const to = corner(x, y).sub(pos), far = to.length();
    expect(hit(mesh, pos, to).distance, `${x}/${y}`).toBeGreaterThan(far - 0.001);
  }
  // text není zrcadlený: pravý okraj plochy je pro řidiče vpravo (−x)
  expect(corner(0.5, 0).x).toBeLessThan(corner(-0.5, 0).x);
  expect(corner(0.5, 0).distanceTo(corner(-0.5, 0))).toBeCloseTo(DISPLAY.size[0]);
  expect(new THREE.Vector3(0.2, TRAM_EYE[1] - 0.25, TRAM_EYE[2] - 0.1).distanceTo(new THREE.Vector3(LEVER.at[0], LEVER.at[1] + LEVER.reach, LEVER.at[2]))).toBeLessThan(0.65);
  // páku otáčí stejný kód jako zadní kola: 1 v poslední složce, střed v kloubu
  const k = WHEEL_SCALE / 32767; let n = 0;
  for (let i = 0; i < packed.aInfo.length / 4; i++) {
    const row = packed.aInfo[i * 4 + 3];
    if (Math.abs(packed.wheels[row * 4 + 3] * k - 1) < 0.01) { n++; expect(packed.wheels[row * 4 + 2] * k).toBeCloseTo(c.half + LEVER.at[2], 2); }
  }
  expect(n).toBeGreaterThan(100);
}, 60_000);

it('oči jedou s vozem, natočí se s ním a ve stoupání se dívají podél trati', () => {
  const node = new THREE.Object3D(), [y, z] = plainFront();
  node.position.set(100, 20, -50); node.rotation.y = Math.PI / 2;
  const eye = eyeOf(node);
  expect(eye.heading).toBeCloseTo(Math.PI / 2);
  expect(eye.pos.y).toBeCloseTo(20 + y + TRAM_EYE[1]);
  expect(eye.pos.x).toBeCloseTo(100 + z + TRAM_EYE[2]);
  expect(eye.pos.z).toBeCloseTo(-50);
  node.rotation.set(-0.08, 0, 0);
  expect(eyeOf(node).pitch).toBeCloseTo(DRIVER_PITCH - 0.08);
});

it('vzdálenost na displeji se mění po krocích', () => {
  expect([743, 208, 87, 14.4, -3].map(shownDistance)).toEqual([750, 200, 90, 14, 0]);
});

it.each(PLAYER_BODIES)('postava %s: oči u kamery, levá dlaň na páce v celém výkyvu a pravá na pultu', (body) => {
  const a = new Avatar({ arch: archetypeIndex(bodyIndex(body), CUT.CASUAL) });
  a.root.position.set(...DRIVER_ROOT);
  for (const pull of [0, 1, -1]) {
    const rig = deskRig(pull);
    a.animate(1 / 60, 0, 'sit', rig); a.animate(1, 0, 'sit', rig);
    a.root.updateMatrixWorld(true);
    const eye = posedEye(a.bones, a.dims, new THREE.Vector3()).multiplyScalar(a.scale).add(a.root.position);
    expect(eye.distanceTo(new THREE.Vector3(...TRAM_EYE)), `oči ${pull}: ${eye.toArray()}`).toBeLessThan(0.13);
    const palm = (b: number) => a.bones[b].localToWorld(new THREE.Vector3(0, -(a.dims.forearm + a.dims.handLen * 0.5), 0));
    const swing = pull * LEVER.swing, knob = new THREE.Vector3(LEVER.at[0], LEVER.at[1] + LEVER.reach * Math.cos(swing), LEVER.at[2] + LEVER.reach * Math.sin(swing));
    expect(palm(BONE.L_FOREARM).distanceTo(knob), `páka ${pull}`).toBeLessThan(0.08);
    expect(palm(BONE.R_FOREARM).distanceTo(new THREE.Vector3(...HAND_REST)), `pult ${pull}`).toBeLessThan(0.08);
  }
  a.dispose();
});

it('v noci má kabina, ze které hráč řídí, tlumené světlo a ve dne stejné jako ostatní články', () => {
  expect(coachLight(0, true)).toBe(coachLight(0, false));
  expect(coachLight(1, true)).toBeGreaterThan(0);
  expect(coachLight(1, true)).toBeLessThan(coachLight(1, false) / 5);
});
