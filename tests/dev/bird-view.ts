// Kontrolní pohled na modely ptáků (#1806): ?bird=peregrine|swift|kestrel&detail=0–3&bg=light|dark. Sloupce klouzání,
// mávání (křídla nahoře), střemhlavý let a sed; řádky z boku, shora a zezadu mírně shora (tak ho uvidí kamera).
import * as THREE from 'three';
import { createBirdModel, type BirdDetail, type BirdPose } from '../../src/birds/model';
import { BIRDS, type BirdId } from '../../src/birds/species';

const query = new URLSearchParams(location.search);
const id = (query.get('bird') ?? 'peregrine') as BirdId, detail = Number(query.get('detail') ?? 3) as BirdDetail;
const W = 480, H = 360, spec = BIRDS[id];
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W * 4, H * 3);
renderer.setScissorTest(true);
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(query.get('bg') === 'dark' ? 0x141a26 : 0xbcd3ec);
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
sun.position.set(2, 4, 3);
scene.add(sun, new THREE.HemisphereLight(0xcfe2ff, 0x6b604f, 1.5));
const model = createBirdModel(id, detail);
scene.add(model.group);
const poses: BirdPose[] = [
  { phase: 0, flap: 0, fold: 0, tail: 0.35, legs: 0 },
  { phase: 1.1, flap: 1, fold: 0, tail: 0.2, legs: 0 },
  { phase: 0, flap: 0, fold: 1, tail: 0, legs: 0 },
  { phase: 0, flap: 0, fold: 0, sit: 1, tail: 0, legs: 1 },
];
// směr od ptáka ke kameře (+z = dopředu)
const views: [number, number, number][] = [[1, 0.08, 0], [0, 1, -0.001], [0, 0.32, -1]];
const camera = new THREE.PerspectiveCamera(24, W / H, 0.01, 50);
views.forEach((dir, row) => poses.forEach((pose, col) => {
  model.pose(pose);
  const size = pose.fold || pose.sit ? spec.length * 1.5 : spec.span * 1.05;
  camera.position.set(...dir).normalize().multiplyScalar(size / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 0.95);
  camera.lookAt(0, 0, pose.fold || pose.sit ? -spec.length * 0.08 : 0);
  renderer.setViewport(col * W, (2 - row) * H, W, H);
  renderer.setScissor(col * W, (2 - row) * H, W, H);
  renderer.render(scene, camera);
}));
document.body.dataset.ready = `${renderer.info.render.triangles}`;
