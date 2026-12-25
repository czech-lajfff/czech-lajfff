import { Scene } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { VehicleManager } from '../vehicles/Vehicles';
import { AmbulanceJob } from './AmbulanceJob';
import { FireCall } from './FireCall';
import { job as tree } from './technical/tree.job';
import { TechnicalHelp } from './TechnicalHelp';

const site = { x: 40, z: 0, edge: 3, heading: 0, street: 'Zkušební', width: 6, meters: 900 };
vi.mock('./incidentSites', async load => ({ ...await load<typeof import('./incidentSites')>(), pickIncident: () => site, nearestHydrant: () => null }));
vi.mock('./emsDispatch', async load => ({ ...await load<typeof import('./emsDispatch')>(),
  emsDispatch: () => ({ kind: { id: 'ems.kind', urgent: false, checks: [], transport: true }, steps: ['drive'], site, hospital: site, spec: {} }) }));

let duty: string | null = null;
const setDuty = vi.fn((d: string | null) => { duty = d; });
const ctx = {
  time: { today: { y: 2026, m: 6, d: 15 }, date: new Date(2026, 5, 15), hours: 12 }, cityPos: { x: 0, z: 0 }, canTravel: true, outdoors: true, scene: new Scene(),
  hud: { notify: vi.fn() }, audio: { stopWaterHiss: vi.fn() }, economy: { earn: vi.fn() }, input: { uiOpen: false },
  collision: { removeTile: vi.fn(), addSegs: vi.fn(), standAt: () => 0 }, terrain: { heightAt: () => 0 },
  world: { travelReady: () => false }, peds: { watchScene: () => () => {} }, player: { mode: 'foot', workPose: null, pos: { x: 0, y: 0, z: 0 }, avatar: { setDuty, setWork: vi.fn(), get duty() { return duty; } } },
} as unknown as GameCtx;
const last = () => setDuty.mock.lastCall?.[0];
beforeEach(() => setDuty.mockClear());

it.each(['done', 'cancelled'] as const)('záchranář má oděv od přijetí výzvy do konce (%s)', async state => {
  const van = { kind: 'ambulance', speed: 0, pos: { x: 0, z: 0 } };
  let end!: (m: { state: string }, payout: number) => void;
  const jobs = { busy: () => false, ratings: { ambulance: [] }, radio: { send: vi.fn() }, current: { id: 'x' },
    start: (_: string, __: unknown, h: { end: typeof end }) => { end = h.end; return true; } };
  const job = Object.create(AmbulanceJob.prototype) as AmbulanceJob;
  Object.assign(job, { ctx, vm: { current: van }, jobs, graph: () => ({}), traffic: () => null, sceneArgs: [0, 0, 0, () => ({ temp: 15 })], sequence: 0, scene: { clear: vi.fn() } });
  await (job as unknown as { accept(): Promise<void> }).accept();
  expect(last()).toBe('ems');
  end({ state }, 0);
  expect(last()).toBeNull();
});

it.each([true, false])('hasič má oděv od začátku výjezdu, po úspěchu až do odchodu od místa (úspěch %s)', success => {
  const vehicles = { current: null, onExit: [], onImpact: [], addVehicle: vi.fn(), removeVehicle: vi.fn() };
  const call = new FireCall(ctx, vehicles as unknown as VehicleManager, { stop: vi.fn(), release: vi.fn(), setWork: vi.fn(), intensity: 0 } as never,
    { setMissionPoint: vi.fn() }, { refuseSecond: () => false, record: vi.fn() }, () => null, { close: () => true, reopen: vi.fn(), parkedNear: () => [] });
  call.startAt('house', site as never, { x: 0, z: 0, h: 0 });
  expect(last()).toBe('firefighter');
  Object.assign(call, { settlePay: vi.fn() });
  (call as unknown as { finish(ok: boolean): void }).finish(success);
  call.update(0.1);
  expect(last()).toBe(success ? 'firefighter' : null);
  ctx.cityPos.x = 30;
  call.update(0.1);
  ctx.cityPos.x = 0;
  expect(last()).toBeNull();
});

it('technická pomoc oblékne hasiče a po zrušení mu vrátí vlastní oblečení', () => {
  const roads = { graph: {}, deps: { maps: { setMissionPoint: vi.fn() } }, traffic: { tryCloseEdge: () => true, reopenEdge: vi.fn() } };
  const help = new TechnicalHelp(ctx, roads as never, {} as never, { refuseSecond: () => false, record: vi.fn() }, vi.fn());
  expect((help as unknown as { start(j: typeof tree): boolean }).start(tree)).toBe(true);
  expect(last()).toBe('firefighter');
  (help as unknown as { finish(): void }).finish();
  expect(last()).toBeNull();
});
