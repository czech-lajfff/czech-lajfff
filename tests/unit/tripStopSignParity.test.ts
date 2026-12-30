import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { Transit } from '../../src/transit/Transit';
import { funicularPose } from '../../src/transit/funicularPlatforms';
import { signSpot } from '../../src/transit/funicularTrack';
import { StopProps } from '../../src/transit/stopProps';
import { tramPole } from '../../src/transit/stopStand';
import { STOP_SIDE } from '../../src/transit/trackGeom';

it('sdílené osazení zachová polohu všech označníků nad stejnými vstupy', () => {
  const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
  const stops = routes.filter(({ mode }) => mode !== 'metro' && mode !== 'rail')
    .flatMap(({ mode, variants }) => variants.flatMap(({ stops }) => stops.map((stop, i) => {
      const before = stops[Math.max(0, i - 1)], after = stops[Math.min(stops.length - 1, i + 1)];
      const h = Math.atan2(after.x - before.x, after.z - before.z);
      return { ...stop, mode, h };
    })));
  expect(stops.length).toBeGreaterThan(4900);

  const ground = () => 0;
  const funicularPoses = new Map(stops.filter(s => s.mode === 'funicular')
    .map(s => [s.name, funicularPose(ground, s.x, s.z, s.h)]));
  const world = {
    tiles: new Map(),
    tramClear: {
      blocked: (x: number) => Math.round(x) % 23 === 0,
      fitStop: (x: number, z: number, ox: number, oz: number) => ({ x: x + ox * 0.3, z: z + oz * 0.3 }),
    },
  };
  const drawn = (props: StopProps) => {
    const points: number[][] = [];
    props.collect(0, 0, 1_000_000, (_mesh, x, y, z, h) => points.push([x, y, z, h]));
    return points;
  };

  // Původní výběr směru a osazení mobiliáře nad stejnými souřadnicemi a terénem.
  const signed = new Set<string>();
  const previous = stops.flatMap(st => {
    const pose = st.mode === 'funicular' ? funicularPoses.get(st.name) : undefined;
    const at = pose && signSpot(st.name, pose);
    if (!at) return [{ x: st.x, z: st.z, h: st.h, mode: st.mode }];
    if (signed.has(st.name)) return [];
    signed.add(st.name);
    return [{ ...at, h: st.h, mode: st.mode }];
  });
  const original = new StopProps(previous, ground, ground, (x, z, ox, oz, mode) =>
    mode === 'tram' || mode === 'bus' || mode === 'trolleybus'
      ? tramPole(world, x - ox * STOP_SIDE, z - oz * STOP_SIDE, ox, oz, STOP_SIDE)
      : world.tramClear.fitStop(x, z, ox, oz));

  const transit = Object.assign(Object.create(Transit.prototype), {
    stops, funicularPoses, poles: new Map(), registerUltra: () => {},
    ctx: { world, collision: { groundAt: () => ({ y: 0 }) }, terrain: { waterLevelNear: ground } },
  }) as { stopProps: StopProps; buildStopProps(): void };
  transit.buildStopProps();
  expect(drawn(transit.stopProps)).toEqual(drawn(original));
});
