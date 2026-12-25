import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';

afterEach(() => { setUltraPeople(false); vi.restoreAllMocks(); });

it('tvar hlavy z rysů obličeje zůstane po připojení podrobné postavy i po návratu z první osoby', async () => {
  setUltraPeople(true);
  const shape = new THREE.Vector3(1.05, 0.97, 0.99);
  vi.spyOn(UltraFigure, 'create').mockImplementation(async (_look, bones) => {
    bones[BONE.HEAD].scale.copy(shape);
    return { group: new THREE.Group(), bones, headScale: shape, gear: {}, setFirstPerson() {}, dispose() {} } as unknown as UltraFigure;
  });
  const avatar = new Avatar();
  await vi.waitFor(() => expect((avatar as unknown as { ultra: unknown }).ultra).not.toBeNull());
  const head = avatar.bones[BONE.HEAD].scale;
  expect(head.toArray()).toEqual(shape.toArray());
  avatar.firstPersonArms = true; avatar.firstPerson = true;
  expect(head.x).toBeLessThan(0.01);
  avatar.firstPerson = false;
  expect(head.toArray()).toEqual(shape.toArray());
  // jednoduchá postava má hlavu beze změny
  setUltraPeople(false); (avatar as unknown as { dropUltra(): void }).dropUltra();
  expect(head.toArray()).toEqual([1, 1, 1]);
  avatar.dispose();
});
