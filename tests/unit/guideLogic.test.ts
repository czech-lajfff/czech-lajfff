import { describe, expect, it } from 'vitest';
import {
  distance, ESCORT_RADIUS, GROUP_SIZE, inStop, offerTour, paceSample, STOP_RADIUS, STOP_SECONDS, WAIT_DISTANCE,
} from '../../src/missions/guideLogic';

const stop = { x: 100, z: -50 };

describe('guideLogic zastávky a tempo', () => {
  it('inStop je uvnitř zastávky včetně středu a hráčovy pozice přesně na hranici', () => {
    expect(inStop(stop, stop)).toBe(true);
    expect(inStop({ x: stop.x + STOP_RADIUS, z: stop.z }, stop)).toBe(true);
    expect(inStop({ x: stop.x, z: stop.z - STOP_RADIUS }, stop)).toBe(true);
    expect(inStop({ x: stop.x - STOP_RADIUS + 0.001, z: stop.z }, stop)).toBe(true);
  });

  it('inStop odmítne těsně za hranicí, na diagonále nad poloměrem i neplatnou polohu', () => {
    expect(inStop({ x: stop.x + STOP_RADIUS + 0.001, z: stop.z }, stop)).toBe(false);
    // Diagonála těsně uvnitř (5,4 a 7,19) projde, těsně venku (7,21) už ne.
    expect(inStop({ x: stop.x + 5.4, z: stop.z + 7.19 }, stop)).toBe(true);
    expect(inStop({ x: stop.x + 5.4, z: stop.z + 7.21 }, stop)).toBe(false);
    expect(inStop({ x: Number.NaN, z: stop.z }, stop)).toBe(false);
  });

  it('nabídka prohlídky nese escortní dosah ESCORT_RADIUS a zastávkovou zónu STOP_RADIUS u každé zastávky', () => {
    expect(ESCORT_RADIUS).toBe(6);
    expect(WAIT_DISTANCE).toBe(10);
    const offer = offerTour();
    expect(offer.objectives).toHaveLength(3);
    for (const objective of offer.objectives) {
      expect(objective.kind).toBe('escort');
      if (objective.kind !== 'escort') continue;
      expect(objective.radius).toBe(ESCORT_RADIUS);
      expect(objective.at.radius).toBe(STOP_RADIUS);
      expect(objective.seconds).toBe(STOP_SECONDS);
      expect(objective.count).toBe(GROUP_SIZE);
    }
  });

  it('paceSample začne čekat až po překročení WAIT_DISTANCE, přesně na hranici ještě ne', () => {
    expect(paceSample(false, WAIT_DISTANCE)).toEqual({ waiting: false, roughEvents: 0 });
    expect(paceSample(false, WAIT_DISTANCE + 0.001)).toEqual({ waiting: true, roughEvents: 1 });
    expect(paceSample(false, 0)).toEqual({ waiting: false, roughEvents: 0 });
  });

  it('paceSample s hysterezí přestane čekat až pod 7 m, aniž by znovu počítalo hrubou událost', () => {
    expect(paceSample(true, 7)).toEqual({ waiting: false, roughEvents: 0 });
    expect(paceSample(true, 7.001)).toEqual({ waiting: true, roughEvents: 0 });
    expect(paceSample(true, WAIT_DISTANCE + 5)).toEqual({ waiting: true, roughEvents: 0 });
  });

  it('distance počítá eukleidovsky v obou osách a nezávisí na pořadí bodů', () => {
    expect(distance({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(5);
    expect(distance({ x: 3, z: 4 }, { x: 0, z: 0 })).toBe(5);
    expect(distance({ x: -2, z: 7 }, { x: -2, z: 7 })).toBe(0);
    expect(distance({ x: 0, z: 0 }, { x: 0, z: -9 })).toBe(9);
  });
});
