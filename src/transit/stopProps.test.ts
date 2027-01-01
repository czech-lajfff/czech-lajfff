import { expect, it } from 'vitest';
import { stopPoleMesh } from './stopProps';

it.each([['tram', 108], ['bus', 108], ['ferry', 72]])('fits the previous %s vertex budget with two painted faces', (mode, verts) => {
  const mesh = stopPoleMesh(mode);
  expect(mesh.verts).toBe(verts);
  for (const data of [mesh.pos, mesh.nrm, mesh.col]) expect(data.length).toBe(verts * 3);
  const faces = [0, 0];
  const poleTop = Math.max(...mesh.pos.subarray(0, 36 * 3).filter((_, i) => i % 3 === 1));
  for (let i = 0; i < verts * 3; i += 9) {
    if (mesh.pos[i + 1] < 2.2 || mesh.nrm[i + 2] === 0) continue;
    const offset = Math.abs(mesh.pos[i + 2] + .02);
    if (offset < .0289 || offset > .0301) continue;
    expect(poleTop).toBeLessThan(Math.min(mesh.pos[i + 1], mesh.pos[i + 4], mesh.pos[i + 7]));
    faces[mesh.nrm[i + 2] < 0 ? 0 : 1]++;
  }
  expect(faces).toEqual([3, 3]);
});
