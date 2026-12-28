import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';

const avatar = () => new Avatar({ arch: 0 });
const tilt = (a: Avatar) => a.bones[BONE.PELVIS].rotation.x;

describe('póza po teleportu', () => {
  it('neprolíná z plavání', () => {
    const a = avatar(), b = avatar();
    for (let i = 0; i < 30; i++) a.animate(1 / 30, 1, 'swim');
    a.animate(1 / 60, 0); b.animate(1 / 60, 0);
    expect(Math.abs(tilt(a) - tilt(b))).toBeGreaterThan(0.5); // bez teleportu se prolíná
    for (let i = 0; i < 30; i++) a.animate(1 / 30, 1, 'swim');
    a.snapPose(); a.animate(1 / 60, 0);
    expect(tilt(a)).toBeCloseTo(tilt(b), 2);
  });

  it('nevstává z lehu', () => {
    const a = avatar();
    a.animate(1 / 60, 0);
    const y = a.bones[BONE.PELVIS].position.y;
    a.bones[BONE.PELVIS].position.y = 0.1;
    a.beginStanding(); a.animate(1 / 60, 0);
    expect(a.bones[BONE.PELVIS].position.y).toBeLessThan(y - 0.3);
    a.bones[BONE.PELVIS].position.y = 0.1;
    a.beginStanding(); a.snapPose(); a.animate(1 / 60, 0);
    expect(a.bones[BONE.PELVIS].position.y).toBeCloseTo(y, 2);
  });
});
