import { describe, expect, it } from 'vitest';
import { advanceCulturalWalk, KAMPA_WALK_STOPS } from '../../src/missions/culturalWalkLogic';

describe('vycházka po Kampě', () => {
  const [channel, park, mills] = KAMPA_WALK_STOPS;

  it('uzná zastavení v pořadí a po dokončení už nepostoupí', () => {
    expect(advanceCulturalWalk(0, mills, true)).toBe(0);
    expect(advanceCulturalWalk(0, channel, true)).toBe(1);
    expect(advanceCulturalWalk(1, channel, true)).toBe(1);
    expect(advanceCulturalWalk(1, park, true)).toBe(2);
    expect(advanceCulturalWalk(2, mills, true)).toBe(3);
    expect(advanceCulturalWalk(3, mills, true)).toBe(3);
  });

  it('postoupí jen při pěším příchodu k bodu', () => {
    expect(advanceCulturalWalk(0, channel, false)).toBe(0);
    expect(advanceCulturalWalk(0, { x: channel.x + 4.1, z: channel.z }, true)).toBe(0);
    expect(advanceCulturalWalk(0, { x: channel.x + 3.9, z: channel.z }, true)).toBe(1);
  });
});
