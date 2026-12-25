import { expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { RoadSystem } from '../roads/RoadSystem';
import { MissionRunner as runner } from './MissionRunner';
import { job as pump } from './technical/pump.job';
import { TechnicalHelp } from './TechnicalHelp';

function rig(step: number) {
  const offers: { action(): void }[] = [], player = { mode: 'foot', heading: 0, workPose: null as string | null };
  const ctx = { cityPos: { x: 0, z: 0 }, outdoors: true, canTravel: true, input: { uiOpen: false }, player,
    offerInteraction: (o: { action(): void }) => { offers.push(o); } };
  const help = new TechnicalHelp(ctx as unknown as GameCtx, {} as RoadSystem, {} as never, { refuseSecond: () => false, record: vi.fn() }, vi.fn());
  let mission = runner.accept(runner.offer({ id: 'pump', kind: 'fire', base: 0, limit: 5000,
    objectives: pump.steps.map(s => ({ kind: 'interactHold', at: { x: 0, z: 0, radius: s.runs ? 30 : 3 }, seconds: s.seconds, keep: true })) }), { kind: 'foot' });
  mission = { ...mission, step };
  Object.assign(help, { call: { job: pump, mission, prop: {}, target: { x: 0, z: 0 }, elapsed: 0 } });
  const progress = () => (help as unknown as { call: { mission: { progress: number } } }).call.mission.progress;
  help.update(0.1); offers.at(-1)!.action(); help.update(1);
  return { ctx, player, help, progress };
}

it('ruční práce běží bez držení klávesy, nasednutím se zastaví a hotový díl zůstane', () => {
  const { ctx, player, help, progress } = rig(0);
  expect(progress()).toBeCloseTo(1);
  expect(player.workPose).toBe('tool');
  player.mode = 'vehicle'; ctx.canTravel = false;
  help.update(1);
  player.mode = 'foot'; ctx.canTravel = true;
  help.update(1);
  expect(progress()).toBeCloseTo(1);
  expect(player.workPose).toBeNull();
});

it('čerpadlo běží samo do 30 m od hráče', () => {
  const { ctx, player, help, progress } = rig(1);
  expect(player.workPose).toBeNull();
  ctx.cityPos.x = 20; help.update(1);
  expect(progress()).toBeCloseTo(2);
  ctx.cityPos.x = 40; help.update(1); ctx.cityPos.x = 20; help.update(1);
  expect(progress()).toBeCloseTo(2);
});

it('vstup do budovy výjezd jen pozastaví', () => {
  const { ctx, help, progress } = rig(1);
  ctx.outdoors = false; ctx.canTravel = false; help.update(60);
  expect(help.active).toBe(true);
  ctx.outdoors = true; ctx.canTravel = true; help.update(1);
  expect(progress()).toBeCloseTo(1);
});
