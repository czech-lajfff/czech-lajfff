import * as THREE from 'three';
import { expect, it } from 'vitest';
import { routeColors } from './routePalette';
import { stopPoleMesh } from './stopProps';

it.each([['tram', 108], ['bus', 108], ['ferry', 72]])('fits the previous %s vertex budget with two painted faces', (mode, verts) => {
  const mesh = stopPoleMesh(mode);
  expect(mesh.verts).toBe(verts);
  for (const data of [mesh.pos, mesh.nrm, mesh.col]) expect(data.length).toBe(verts * 3);
  const faces = [0, 0];
  // první na řadě jsou čtyři boky sloupku
  const poleTop = Math.max(...mesh.pos.subarray(0, 24 * 3).filter((_, i) => i % 3 === 1));
  for (let i = 0; i < verts * 3; i += 9) {
    if (mesh.pos[i + 1] < 2.2 || mesh.nrm[i + 2] === 0) continue;
    const offset = Math.abs(mesh.pos[i + 2] + .02);
    if (offset < .0289 || offset > .0301) continue;
    expect(poleTop).toBeLessThan(Math.min(mesh.pos[i + 1], mesh.pos[i + 4], mesh.pos[i + 7]));
    faces[mesh.nrm[i + 2] < 0 ? 0 : 1]++;
  }
  // deska má na obou lících dva trojúhelníky siluety se sklem a dva pruhu
  expect(faces).toEqual([5, 5]);
  const stripe = new THREE.Color(routeColors(mode).color);
  let painted = 0;
  for (let i = 0; i < verts; i++) if (mesh.pos[i * 3 + 1] > 2.75 && Math.abs(mesh.col[i * 3] - stripe.r) < 1e-4 && Math.abs(mesh.col[i * 3 + 2] - stripe.b) < 1e-4) painted++;
  expect(painted).toBeGreaterThan(0);
});
