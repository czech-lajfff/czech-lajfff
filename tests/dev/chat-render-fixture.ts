import * as THREE from 'three';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson } from '../../src/people/generator';
import { STATE } from '../../src/people/rig';

/** Fixed renderer control: identical pedestrian appearances, poses, camera and lighting in each checkout. */
export function measureChatPedestrians(): { apart: number; pair: number; triangles: number } {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setSize(640, 360, false);
  renderer.shadowMap.enabled = false;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 640 / 360, 0.1, 100);
  camera.position.set(0, 2, 8); camera.lookAt(0, 1, 0); camera.updateMatrixWorld();
  scene.add(new THREE.AmbientLight(0xffffff, 1));
  const people = new PeopleRenderer();
  const view = new PedRender(people, 8);
  scene.add(people.mesh, view.umbrellas, view.luggage, view.phones);
  const poses: PedPose[] = [1, 2].map((seed, index) => ({
    seed, x: index === 0 ? -1 : 1, y: 0, z: 0, h: 0, state: STATE.WALK,
    umbrella: false, umbrellaColor: 0, look: generatePerson(seed, { temp: 12, month: 5 }, 'adult'), draw: null,
  }));
  view.write(poses, false, 0, camera.position);
  people.update(0, camera); renderer.render(scene, camera);
  const apart = renderer.info.render.calls;
  const pairPoses = poses.map((pose, index) => ({ ...pose, x: index === 0 ? -0.5 : 0.5 }));
  view.write(pairPoses, false, 0, camera.position);
  people.update(0, camera); renderer.render(scene, camera);
  const pair = renderer.info.render.calls, triangles = renderer.info.render.triangles;
  renderer.dispose(); people.dispose();
  return { apart, pair, triangles };
}
