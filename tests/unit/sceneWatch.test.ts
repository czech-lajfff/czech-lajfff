import { describe, expect, it } from 'vitest';
import { attend, glances, HEAD_TURN, KEEP_AWAY, reachOf, sceneDistance, sceneNear, stepSceneWatch, stops, TORSO_TURN, WATCH_RANGE, type SceneSpot, type SceneWalker } from '../../src/city/sceneWatch';
import { groupReach, groupSlot } from '../../src/city/pedGroupLogic';
import { leashSag, LEASH } from '../../src/city/dogLogic';

const spot: SceneSpot = { x: 0, y: 0, z: 0, radius: 3.5 };

/** Chůze po ose x rychlostí 1,3 m/s; vrací nejmenší vzdálenost a dobu stání. */
function walk(ped: SceneWalker, seconds: number, spots: SceneSpot[] = [spot], sees = true, from = 100) {
  let min = Infinity, stood = 0;
  for (let t = 0; t < seconds; t += 0.1) {
    if (stepSceneWatch(ped, spots, 1, 0, from + t, sees)) stood += 0.1;
    else ped.x += ped.dir * 0.13;
    min = Math.min(min, ...spots.map((s) => sceneDistance(s, ped.x, ped.z)));
  }
  return { min, stood };
}

describe('kolemjdoucí u zásahu', () => {
  it('na okraji se zastaví, dívá se a vrátí se; odstup nejméně 4 m', () => {
    for (let seed = 0; seed < 21; seed++) {
      const ped: SceneWalker = { x: -24, y: 0, z: 0.5, dir: 1, seed };
      const r = walk(ped, 60);
      expect(r.min).toBeGreaterThan(KEEP_AWAY - 0.14);
      expect(r.stood).toBeGreaterThan(stops(seed) ? 5 : 1);
      expect(ped.dir).toBe(-1);
      expect(ped.x).toBeLessThan(-15);
    }
  });
  it('vedoucí skupiny se otočí dřív, aby odstup dodržel i člověk po jeho boku', () => {
    for (let n = 2; n <= 4; n++) for (const open of [false, true]) for (const mirror of [false, true]) for (let i = 1; i < n; i++)
      expect(Math.abs(groupSlot(i, n, open, false, mirror).lat - groupSlot(0, n, open, false, mirror).lat)).toBeLessThanOrEqual(groupReach(n) + 1e-9);
    for (const radius of [3.5, 15]) for (let n = 2; n <= 4; n++) for (let seed = 0; seed < 21; seed++) {
      const fire: SceneSpot = { ...spot, radius }, keep = Math.max(KEEP_AWAY, radius), reach = groupReach(n);
      // vedoucí by místo těsně minul, jeho soused o šířku skupiny blíž už ne
      const ped: SceneWalker = { x: -26, y: 0, z: keep + 0.4, dir: 1, seed };
      let min = Infinity;
      for (let t = 0; t < 90; t += 0.1) {
        if (!stepSceneWatch(ped, [fire], 1, 0, 100 + t, true, reach)) ped.x += ped.dir * 0.13;
        min = Math.min(min, sceneDistance(fire, ped.x, ped.z - reach));
      }
      expect(min).toBeGreaterThan(keep - 0.14);
      expect(ped.dir).toBe(-1);
    }
  });
  it('od hořícího domu couvnou na 8 m', () => {
    for (let seed = 0; seed < 12; seed++) {
      const r = walk({ x: -22, y: 0, z: 0.5, dir: 1, seed }, 60, [{ ...spot, radius: 8 }]);
      expect(r.min).toBeGreaterThan(7.8);
      expect(r.stood).toBeGreaterThan(1);
    }
  });
  it('kdo stál uvnitř, odejde ven a nevrací se', () => {
    const ped: SceneWalker = { x: -1, y: 0, z: 0, dir: 1, seed: 1 };
    walk(ped, 20);
    expect(ped.dir).toBe(-1);
    expect(ped.x).toBeLessThan(-15);
  });
  it('kolem vedoucí trasa zůstane průchozí a zastaví se asi třetina lidí, každý jen jednou', () => {
    let watchers = 0;
    for (let seed = 0; seed < 30; seed++) {
      const ped: SceneWalker = { x: -22, y: 0, z: 6, dir: 1, seed };
      const r = walk(ped, 60);
      expect(ped.x).toBeGreaterThan(9);
      if (r.stood > 0) { watchers++; expect(r.stood).toBeGreaterThan(4.5); expect(r.stood).toBeLessThan(11); }
    }
    expect(watchers).toBe(10);
  });
  it('u hořícího auta stojí aspoň 15 m daleko a kdo je blíž, poodejde', () => {
    const fire: SceneSpot = { ...spot, radius: 15 };
    for (let seed = 0; seed < 12; seed++) {
      expect(walk({ x: -30, y: 0, z: 0.5, dir: 1, seed }, 60, [fire]).min).toBeGreaterThan(14.8);
      const inside: SceneWalker = { x: -5, y: 0, z: 0.5, dir: 1, seed };
      walk(inside, 12, [fire]);
      expect(sceneDistance(fire, inside.x, inside.z)).toBeGreaterThan(15);
    }
    expect(reachOf(fire)).toBe(27);
  });
  it('za honičkou se jen ohlédnou: nikdo se nezastaví ani neobrátí', () => {
    const car: SceneSpot = { ...spot, radius: 0, passing: true };
    for (let seed = 0; seed < 12; seed++) {
      const ped: SceneWalker = { x: -20, y: 0, z: 2, dir: 1, seed };
      expect(walk(ped, 30, [car]).stood).toBe(0);
      expect(ped.dir).toBe(1);
      expect(ped.x).toBeGreaterThan(18);
    }
    expect(sceneNear([car], 5, 0, 0)).toBe(car);
    expect(sceneNear([car], 5, 0, 0, false)).toBeNull();
  });
  it('kdo na místo nevidí, nezastaví se, ale dovnitř stejně nevstoupí', () => {
    expect(walk({ x: -22, y: 0, z: 6, dir: 1, seed: 0 }, 60, [spot], false).stood).toBe(0);
    expect(walk({ x: -22, y: 0, z: 0.5, dir: 1, seed: 0 }, 60, [spot], false).min).toBeGreaterThan(3.8);
  });
  it('cesta nosítek k sanitce zůstane volná', () => {
    const s: SceneSpot = { ...spot, way: { x: 9, z: 0 } };
    for (let seed = 0; seed < 12; seed++) expect(walk({ x: 30, y: 0, z: 0.5, dir: -1, seed }, 60, [s]).min).toBeGreaterThan(3.8);
    expect(sceneDistance(s, 9, 5)).toBeCloseTo(5);
  });
  it('po odjezdu se rozejdou během pár sekund, ne všichni naráz', () => {
    const left = new Set<number>();
    for (let seed = 0; seed < 21; seed += 3) {
      const ped: SceneWalker = { x: -5, y: 0, z: 6, dir: -1, seed };
      expect(stepSceneWatch(ped, [spot], 1, 0, 100)).toBe(spot);
      const { stood } = walk(ped, 6, [], true, 100.1);
      expect(stood).toBeGreaterThan(0.3);
      expect(stood).toBeLessThan(3.3);
      expect(ped.sceneWatch).toBeUndefined();
      left.add(Math.round(stood * 10));
    }
    expect(left.size).toBeGreaterThan(4);
  });
  it('dění platí do 20 m, u požáru dál, a ne o patro výš', () => {
    expect(sceneNear([spot], WATCH_RANGE - 0.1, 0, 0)).toBe(spot);
    expect(sceneNear([spot], WATCH_RANGE + 0.1, 0, 0)).toBeNull();
    expect(sceneNear([{ ...spot, radius: 12 }], 23, 0, 0)).not.toBeNull();
    expect(sceneNear([spot], 5, 6, 0)).toBeNull();
    // jedoucí auto: vlastník posouvá místo, pozornost jde s ním
    const car: SceneSpot = { ...spot };
    car.x = 60;
    expect(sceneNear([car], 0, 0, 0)).toBeNull();
    expect(sceneNear([car], 50, 0, 0)).toBe(car);
  });
});

describe('kam se dívají', () => {
  const pose = { turn: 0, head: false };
  it('kdo stojí, natočí se k dění celý', () => {
    for (const off of [-3, -1, 0.4, 2.9]) expect(attend(off, true, false, pose)).toEqual({ turn: off, head: true });
  });
  it('kdo jde, natočí trup jen trochu, hlavu nejvýš o 70° a za záda se neohlíží', () => {
    for (let off = -3.1; off <= 3.1; off += 0.1) {
      const { turn, head } = attend(off, false, true, pose);
      expect(Math.abs(turn)).toBeLessThanOrEqual(TORSO_TURN);
      if (head) expect(Math.abs(off - turn)).toBeLessThanOrEqual(HEAD_TURN + 1e-9);
      else expect(Math.abs(off)).toBeGreaterThan(1.5);
    }
    expect(attend(0.5, false, false, pose)).toEqual({ turn: 0, head: false });
  });
  it('za chůze se střídá ohlédnutí a pohled před sebe', () => {
    let seen = 0;
    for (let t = 0; t < 45; t += 0.1) if (glances(7, t)) seen += 0.1;
    expect(seen).toBeGreaterThan(22);
    expect(seen).toBeLessThan(28);
  });
});

it('vodítko u nohou visí, napnuté je až na plnou délku', () => {
  expect(leashSag(0.7)).toBeGreaterThan(0.3);
  expect(leashSag(LEASH)).toBe(0);
  expect(leashSag(2)).toBe(0);
});
