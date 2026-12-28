import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import type { StreetParking } from '../../src/vehicles/StreetParking';
import type { Maps } from '../../src/ui/Maps';
import { RoadMissions } from '../../src/missions/RoadMissions';
import { TowJob } from '../../src/missions/TowJob';

function setup() {
  const truck = { speed: 0 };
  const ctx = { scene: new THREE.Scene(), hud: { notify: vi.fn() } } as unknown as GameCtx;
  const vm = { current: truck, onImpact: [], onEnter: [], onExit: [] } as unknown as VehicleManager;
  const maps = {} as Maps;
  const missions = new RoadMissions(ctx, vm, maps, () => false, () => false);
  const graph = vi.fn(() => ({}) as never);
  const tow = new TowJob(ctx, vm, {} as StreetParking, graph, maps, missions);
  missions.registerResumable(tow);
  const inner = tow as unknown as { truck: unknown; mission: unknown; accept(): void; pickTarget(): unknown };
  inner.truck = truck;
  const pick = vi.spyOn(inner, 'pickTarget').mockReturnValue(undefined);
  return { missions, tow, inner, pick };
}

describe('odtahová služba a jediná práce najednou', () => {
  it('rozjetá zakázka brání jiné práci a po skončení ji zase pustí', () => {
    const { missions, tow, inner } = setup();
    expect(missions.busy()).toBe(false);
    inner.mission = { state: 'active' };
    expect(missions.busy()).toBe(true);
    expect(missions.activeTitle()).toBe(tow.label);
    inner.mission = null;
    expect(missions.busy()).toBe(false);
  });

  it('během jiné práce zakázku nevydá', () => {
    const { missions, inner, pick } = setup();
    missions.registerService({ kind: 'fire', active: true, title: 'Hasiči', panel: () => null });
    inner.accept();
    expect(pick).not.toHaveBeenCalled();
  });

  it('bez jiné práce zakázku hledá', () => {
    const { inner, pick } = setup();
    inner.accept();
    expect(pick).toHaveBeenCalled();
  });
});
