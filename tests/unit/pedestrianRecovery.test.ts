import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { ARCHETYPES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';

it.each(ARCHETYPES.map(({ id }, arch) => ({ id, arch })))('opora při vstávání postavy $id drží nad dlažbou', ({ arch }) => {
  const avatar = new Avatar({ arch, scale: 1.08 });
  try {
    const { mesh, root, bones, dims } = avatar;
    root.position.set(7.5, 23.2, -15.6);
    root.rotation.y = 1.35;
    const part = mesh.geometry.attributes.aPart;
    const shoe: number[] = [];
    for (let i = 0; i < part.count; i++) {
      if (part.getX(i) === PART.SHOES || part.getX(i) === PART.SOLE) shoe.push(i);
    }
    expect(shoe.length).toBeGreaterThan(0);

    const vertex = new Vector3();
    for (const side of [-1, 1]) {
      avatar.animate(0, 0);
      bones[BONE.PELVIS].position.set(0, dims.hipY * 0.26, 0);
      bones[BONE.PELVIS].rotation.set(0.25, 0.2, side * 1.28);
      bones[BONE.R_SHIN].rotation.x = 0.9;
      avatar.beginPedestrianRecovery(side);
      for (let i = 0; i <= 50; i++) {
        const progress = i / 50;
        avatar.posePedestrianRecovery(progress);
        root.updateMatrixWorld(true);
        mesh.computeBoundingBox();
        expect(mesh.boundingBox?.min.y, `nejnižší opora, fáze ${progress}, bok ${side}`).toBeCloseTo(0, 5);
        let lowestShoe = Infinity;
        for (const index of shoe) {
          mesh.getVertexPosition(index, vertex);
          lowestShoe = Math.min(lowestShoe, vertex.y * avatar.scale);
        }
        expect(lowestShoe, `podrážka, fáze ${progress}, bok ${side}`).toBeGreaterThanOrEqual(-0.02);
      }
    }
  } finally {
    avatar.dispose();
  }
});
