import { describe, expect, it } from 'vitest';
import { bridgeLampAnchors, bridgeLampCollision, bridgeLampFootprint } from '../../src/world/bridgeDecorationLayout';
import { HISTORIC_DECKS, historicLayout } from '../../src/world/historicBridgeLayout';
import { MANES_FRAME, manesOrnaments } from '../../src/world/manesBridgeLayout';

describe('bridge decoration layout', () => {
  const cech = historicLayout(HISTORIC_DECKS[0]).lamps.map(p => ({ ...p, y: 1, design: 'cech' as const }));
  const legii = historicLayout(HISTORIC_DECKS[1]).lamps.map(p => ({ ...p, y: 2, design: 'legii' as const }));
  const manes = manesOrnaments().lamps.map(({ s, o }) => ({ ...MANES_FRAME.at(s, o), y: 3, head: 5.25 }));
  const anchors = bridgeLampAnchors([...cech, ...legii], manes);

  it('přebírá ověřené počty poloh všech tří mostů a přiřadí hlavu lampy', () => {
    expect(anchors.filter(p => p.design === 'cech')).toHaveLength(12);
    expect(anchors.filter(p => p.design === 'legii')).toHaveLength(16);
    expect(anchors.filter(p => p.design === 'manes')).toHaveLength(10);
    expect(anchors.filter(p => p.design === 'cech').every(p => p.head === 5.05)).toBe(true);
    expect(anchors.filter(p => p.design === 'legii').every(p => p.head === 8.65)).toBe(true);
    expect(anchors.filter(p => p.design === 'manes').every(p => p.head === 5.25)).toBe(true);
  });

  it('odvodí čtvercovou stopu a čtyři nízké kolizní stěny podle světového natočení', () => {
    const p = { x: 10, z: 20, y: 4, yaw: Math.PI / 2 };
    const corners = bridgeLampFootprint(p);
    expect(corners).toHaveLength(4);
    expect(corners.reduce((sum, [x]) => sum + x, 0) / 4).toBeCloseTo(p.x);
    expect(corners.reduce((sum, [, z]) => sum + z, 0) / 4).toBeCloseTo(p.z);
    const walls = bridgeLampCollision(p);
    expect(walls).toHaveLength(4);
    expect(walls.every(w => w.base === 3.92 && w.top === 5.35)).toBe(true);
    for (const w of walls) expect(Math.hypot(w.bx - w.ax, w.bz - w.az)).toBeCloseTo(0.52, 8);
  });
});
