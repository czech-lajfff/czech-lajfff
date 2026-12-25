import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { lookArch, type PlayerLook } from '../../src/player/playerLook';
import { stature } from '../../src/player/playerTraits';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { driverDrop, seatDrop } from '../../src/vehicles/cockpit';
import { driverRig } from '../../src/vehicles/driverRig';

const person = (look: Partial<PlayerLook>) => ({ cut: 'casual', hair: 'short', ...look }) as PlayerLook;

describe('výška postavy za volantem', () => {
  it('nejmenší i nejvyšší postava se vejde pod střechu každého vozu i s čepicí', () => {
    for (const look of [person({ body: 'senior-woman', traits: '0' }), person({ body: 'man' }), person({ body: 'man', traits: 'k' })]) {
      for (const spec of Object.values(BODY_SPECS)) {
        const avatar = new Avatar({ arch: lookArch(look), scale: stature(look) }), head = avatar.bones[BONE.HEAD], at = new Vector3();
        avatar.root.updateMatrixWorld(true);
        const crown = avatar.height - head.getWorldPosition(at).y, seat = spec.seatY - driverDrop(spec, avatar.height);
        avatar.root.position.y = seat;
        // usedání se rozloží do několika snímků, měří se až ustálená póza
        for (let i = 0; i < 30; i++) avatar.animate(0.05, 0, 'sit', driverRig(spec, seat, 0, false));
        avatar.root.updateMatrixWorld(true);
        expect(head.getWorldPosition(at).y + crown, `${spec.body} ${avatar.height.toFixed(2)} m`).toBeLessThan(spec.shape.roof - 0.05);
        avatar.dispose();
      }
    }
  });

  it('lokty řidiče zůstanou pod rameny i u blízkého volantu', () => {
    for (const look of [person({ body: 'senior-woman', traits: '0' }), person({ body: 'man' }), person({ body: 'man', traits: 'k' })]) for (const spec of Object.values(BODY_SPECS)) for (const cabin of [false, true]) {
      const avatar = new Avatar({ arch: lookArch(look), scale: stature(look) }), at = new Vector3();
      const seat = spec.seatY - Math.max(driverDrop(spec, avatar.height), cabin ? 0.22 : 0);
      avatar.root.position.y = seat;
      for (let i = 0; i < 30; i++) avatar.animate(0.05, 0, 'sit', driverRig(spec, seat, 0, cabin));
      avatar.root.updateMatrixWorld(true);
      const y = (bone: number) => avatar.bones[bone].getWorldPosition(at).y;
      for (const [upper, fore] of [[BONE.L_UPPER_ARM, BONE.L_FOREARM], [BONE.R_UPPER_ARM, BONE.R_FOREARM]]) expect(y(fore), `${spec.body} ${avatar.height.toFixed(2)} m ${cabin}`).toBeLessThan(y(upper) - 0.05);
      avatar.dispose();
    }
  });

  it('ruce řidiče drží věnec volantu při každé výšce, zvenku i z kabiny', () => {
    for (const look of [person({ body: 'senior-woman', traits: '0' }), person({ body: 'man' }), person({ body: 'man', traits: 'k' })]) for (const spec of Object.values(BODY_SPECS)) for (const ultra of [false, true]) {
      const avatar = new Avatar({ arch: lookArch(look), scale: stature(look) }), at = new Vector3();
      const seat = spec.seatY - driverDrop(spec, avatar.height), [, y, z] = spec.cockpit.wheel;
      avatar.root.position.set(0, seat, spec.cockpit.seatZ);
      for (let i = 0; i < 30; i++) avatar.animate(0.05, 0, 'sit', driverRig(spec, seat, 0, ultra));
      avatar.root.updateMatrixWorld(true);
      for (const fore of [BONE.L_FOREARM, BONE.R_FOREARM]) {
        // střed dlaně leží na věnci, ne nad volantem
        const { forearm, handLen, armTilt } = avatar.dims, reach = forearm + handLen * 0.5;
        avatar.bones[fore].localToWorld(at.set((fore === BONE.L_FOREARM ? 1 : -1) * Math.sin(armTilt) * reach, -Math.cos(armTilt) * reach, 0));
        const off = Math.hypot(at.x, at.y - y, at.z - z) - driverRig(spec, seat, 0, ultra).wheelRim!.radius;
        expect(Math.abs(off), `${spec.body} ${avatar.height.toFixed(2)} m ${ultra} ${at.toArray().map((n) => n.toFixed(2))} / ${y} ${z}`).toBeLessThan(0.015);
      }
      avatar.dispose();
    }
  });

  it('běžně vysoký řidič sedí jako dřív', () => {
    for (const body of ['sedan', 'hatchback', 'estate', 'suv', 'van'] as const) expect(driverDrop(BODY_SPECS[body], 1.79)).toBeCloseTo(seatDrop(BODY_SPECS[body]));
    // v kupé je střecha tak nízko, že o centimetr níž sedí i on
    expect(driverDrop(BODY_SPECS.coupe, 1.79) - seatDrop(BODY_SPECS.coupe)).toBeLessThan(0.015);
  });
});
