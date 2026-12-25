import { expect, it } from 'vitest';
import * as THREE from 'three';
import R from '@dimforge/rapier3d-compat';
import { AvatarFall } from '../../src/physics/AvatarFall';
import { Avatar } from '../../src/player/Avatar';

it('předá natočenou kostru fyzice beze skoku a uvolní i klouby', async () => {
  await R.init();
  const world = new R.World({x:0,y:-9.81,z:0});
  const avatar = new Avatar();
  avatar.root.position.set(13,2,-45); avatar.root.rotation.y = 1.8;
  avatar.animate(1/60,4,'bike');
  const before = avatar.bones.map(b => b.getWorldQuaternion(new THREE.Quaternion()));
  const fall = new AvatarFall(R,world,avatar,new THREE.Vector3(1,-2,3));
  try {
    expect(world.bodies.len()).toBe(14); expect(world.impulseJoints.len()).toBe(13);
    fall.pose();
    for (const [i,b] of avatar.bones.entries()) expect(b.getWorldQuaternion(new THREE.Quaternion()).angleTo(before[i])).toBeLessThan(.002);
    fall.dispose();
    expect(world.bodies.len()).toBe(0); expect(world.impulseJoints.len()).toBe(0);
  } finally { avatar.dispose(); world.free(); }
});
