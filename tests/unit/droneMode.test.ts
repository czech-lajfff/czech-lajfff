import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DroneMode } from '../../src/drone/DroneMode';
import { toLocal } from '../../src/geo/proj';
import { droneZoneAt, droneZoneDistance } from '../../src/drone/zones';
import { DRONE_SIGNAL, droneSignal, smoothSignal } from '../../src/drone/signal';
import { createGimbal, GIMBAL, gimbalFov, moveGimbal, stepGimbal } from '../../src/drone/gimbal';
import { bestPack, chargePacks, DRONE_CHARGE_SECONDS, DRONE_PRICES, DRONE_RENT_SECONDS, FPV_DEFAULTS, hasDrone, loseDrone, readGarage, settleRent } from '../../src/drone/garage';
import { createOrbit, followStep, stepOrbit, stepRoute, yawCommand, type RoutePlan } from '../../src/drone/autopilot';
import { acroYaw, createAcro, stepAcro, stickCurve } from '../../src/drone/acro';
import { DroneFlight } from '../../src/vehicles/DroneFlight';
import type { DroneInput } from '../../src/vehicles/droneModel';
import type { DroneSpaceQueries } from '../../src/vehicles/droneSpace';

const still = { x: 0, y: 0, z: 0 };
const input: DroneInput = { forward: 0, right: 0, vertical: 0, yaw: 0, wind: still };
const floor: DroneSpaceQueries = { surface: () => ({ y: 0, water: false }), covered: () => false, nearestShore: () => null,
  sweep: (from, to, r) => to.y < r && from.y >= r ? { fraction: (from.y - r) / (from.y - to.y), normal: { x: 0, y: 1, z: 0 } } : null };
const flying = (at = { x: 0, y: 30, z: 0 }, world = floor) => {
  const f = new DroneFlight(at, world);
  f.mode = { phase: 'flying', offerReturn: false, reason: null };
  return f;
};

describe('zóny pro drony', () => {
  const at = (lat: number, lon: number) => droneZoneAt(...toLocal(lat, lon) as [number, number])?.code ?? null;
  it('zná Hrad, Vltavu a Dejvice a nechá volné Staroměstské náměstí', () => {
    expect(at(50.0909, 14.4005)).toBe('LKP1');
    expect(at(50.0885, 14.4135)).toBe('LKP329');
    expect(at(50.0995, 14.394)).toBe('LKP330');
    expect(at(50.0875, 14.4213)).toBeNull();
    expect(at(50.08778, 14.42275)).toBeNull();
  });
  it('měří vzdálenost k hranici', () => {
    expect(droneZoneDistance(...toLocal(50.0909, 14.4005) as [number, number])).toBe(0);
    const d = droneZoneDistance(0, 0);
    expect(d).toBeGreaterThan(100); expect(d).toBeLessThan(700);
  });
});

describe('signál a závěs kamery', () => {
  it('signál slábne se vzdáleností a za domy rychleji', () => {
    expect(droneSignal(0, true)).toBe(1);
    expect(droneSignal(400, true)).toBeLessThan(droneSignal(400, false));
    expect(droneSignal(DRONE_SIGNAL.blockedRange, true)).toBe(0);
    expect(droneSignal(NaN, false)).toBe(0);
    expect(smoothSignal(smoothSignal(1, 0, 0.5), 0, 0.5)).toBeCloseTo(smoothSignal(1, 0, 1), 10);
  });
  it('omezí sklon i přiblížení a dojezd nezávisí na délce snímku', () => {
    let g = moveGimbal(createGimbal(), -10, 100);
    expect(g.targetPitch).toBe(GIMBAL.min); expect(g.targetZoom).toBe(GIMBAL.maxZoom);
    const once = stepGimbal(g, 0.2);
    for (let i = 0; i < 20; i++) g = stepGimbal(g, 0.01);
    expect(g.pitch).toBeCloseTo(once.pitch, 8);
    expect(gimbalFov(1)).toBeCloseTo(GIMBAL.baseFov); expect(gimbalFov(4)).toBeLessThan(17);
  });
});

describe('půjčení dronu', () => {
  it('ze starého nebo poškozeného uložení vznikne prázdný sklad', () => {
    for (const raw of [undefined, null, 5, { packs: ['x'], parked: { x: 1 }, fpv: { fov: 999, rate: NaN } }]) {
      const g = readGarage(raw, 1000);
      expect(hasDrone(g, 1000)).toBe(false);
      expect(g.packs).toEqual([1, 1, 1]); expect(g.parked).toBeNull();
      expect(g.fpv.rate).toBe(FPV_DEFAULTS.rate); expect(g.fpv.fov).toBeLessThanOrEqual(120);
    }
  });
  it('přežije uložení a načtení, nabíjí a vybere nejplnější baterii', () => {
    const g = readGarage({ rentUntil: 5000, packs: [0.1, 0.5, 0.2], chargedAt: 1000, parked: { x: 1, y: 2, z: 3 } }, 1000);
    expect(readGarage(JSON.parse(JSON.stringify(g)), 1000)).toEqual(g);
    expect(bestPack(g)).toBe(1);
    chargePacks(g, 1000 + DRONE_CHARGE_SECONDS / 2);
    expect(g.packs.map(p => +p.toFixed(3))).toEqual([0.6, 1, 0.7]);
  });
  it('půjčovna účtuje ztrátu, vlastní dron ne', () => {
    const g = readGarage({ rentUntil: 1000 + DRONE_RENT_SECONDS, parked: still }, 1000);
    expect(settleRent(g, 2000)).toBe(0);
    expect(settleRent(g, 1001 + DRONE_RENT_SECONDS)).toBe(DRONE_PRICES.loss);
    expect(settleRent(g, 1002 + DRONE_RENT_SECONDS)).toBe(0);
    expect(loseDrone(readGarage({ owned: true }, 0))).toBe(0);
  });
});

describe('automatické lety', () => {
  const fly = (f: DroneFlight, next: () => ReturnType<typeof stepOrbit>, seconds: number) => {
    let time = 0;
    for (; time < seconds; time += 0.05) {
      const step = next();
      if (step.done) return time;
      f.update(0.05, input, 'none', { target: step.target, speed: step.speed, yaw: step.look ? yawCommand(f.state.yaw, Math.atan2(step.look.x - f.state.position.x, step.look.z - f.state.position.z)) : 0 });
    }
    return Infinity;
  };
  it('obletí celou památku v dané vzdálenosti a dívá se na ni', () => {
    const f = flying({ x: 60, y: 30, z: 0 });
    const plan = createOrbit(f.state.position, { x: 0, z: 0, ground: 0, top: 60, label: 'x' }, 115);
    let worst = 0;
    const time = fly(f, () => {
      if (plan.travelled > 0.5) worst = Math.max(worst, Math.abs(Math.hypot(f.state.position.x, f.state.position.z) - plan.radius));
      return stepOrbit(plan, f.state.position);
    }, 240);
    expect(time).toBeLessThan(200);
    expect(worst).toBeLessThan(6);
    expect(f.state.position.y).toBeCloseTo(51, 0);
    const look = Math.atan2(-f.state.position.x, -f.state.position.z);
    expect(Math.cos(look - f.state.yaw)).toBeGreaterThan(0.9);
    f.dispose();
  });
  it('projde body trasy v pořadí', () => {
    const f = flying(), plan: RoutePlan = { kind: 'route', points: [{ x: 40, z: 0 }, { x: 40, z: 40 }], next: 0, height: 30 };
    expect(fly(f, () => stepRoute(plan, f.state.position), 60)).toBeLessThan(60);
    expect(plan.next).toBe(1);
    expect(f.state.position.z).toBeGreaterThan(37);
    f.dispose();
  });
  it('při sledování drží místo za hráčem', () => {
    const step = followStep({ x: 10, y: 0, z: 0 }, 0, false);
    expect(step.target.z).toBeLessThan(0); expect(step.target.x).toBeCloseTo(10); expect(step.done).toBe(false);
  });
  it('přeletí dům v cestě a cestou domů nejdřív vystoupá', () => {
    // Blok 40–60 m daleko, vysoký 50 m.
    const inside = (p: { x: number; y: number }, r: number) => p.x > 40 - r && p.x < 60 + r && p.y < 50 + r;
    const world: DroneSpaceQueries = { ...floor, surface: x => ({ y: x > 40 && x < 60 ? 50 : 0, water: false }), sweep: (a, b, r) => {
      for (let i = 1; i <= 60; i++) {
        const f = i / 60, p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        if (inside(p, r)) return { fraction: (i - 1) / 60, normal: a.y >= 50 + r ? { x: 0, y: 1, z: 0 } : { x: -Math.sign(b.x - a.x), y: 0, z: 0 } };
      }
      return floor.sweep(a, b, r);
    } };
    const f = flying({ x: 0, y: 20, z: 0 }, world);
    for (let t = 0; t < 90 && f.state.position.x < 95; t += 0.05) f.update(0.05, input, 'none', { target: { x: 100, y: 30, z: 0 }, speed: 8, yaw: 0 });
    expect(f.state.position.x).toBeGreaterThan(94);
    f.returnAltitude = 60;
    f.update(0.05, input, 'return');
    for (let t = 0; t < 120 && f.airborne; t += 0.05) f.update(0.05, input);
    expect(f.airborne).toBe(false);
    expect(Math.abs(f.state.position.x)).toBeLessThan(2);
    f.dispose();
  });
});

describe('náraz a výškový limit', () => {
  it('nad limitem dál nestoupá, při návratu smí', () => {
    const f = flying({ x: 0, y: 118, z: 0 }); f.ceiling = 120;
    for (let i = 0; i < 100; i++) f.update(0.05, { ...input, vertical: 1 });
    expect(f.state.position.y).toBeLessThan(122);
    f.dispose();
  });
  it('strop platí i při přistání nad řekou bez dosažitelného břehu', () => {
    const f = new DroneFlight({ x: 0, y: 118, z: 0 }, { ...floor, surface: () => ({ y: 0, water: true }) });
    f.mode = { phase: 'landing', offerReturn: false, reason: 'battery' }; f.ceiling = 120;
    for (let i = 0; i < 100; i++) f.update(0.05, { ...input, vertical: 1 });
    expect(f.landingLost).toBe(true);
    expect(f.state.position.y).toBeGreaterThan(117);
    expect(f.state.position.y).toBeLessThan(122);
    f.dispose();
  });
  it('po nárazu spadne na zem a zůstane ležet', () => {
    const f = flying({ x: 0, y: 20, z: 0 });
    f.crash();
    for (let i = 0; i < 200 && f.airborne; i++) f.update(0.05, input);
    expect(f.airborne).toBe(false);
    expect(f.state.position.y).toBeLessThan(0.6);
    f.dispose();
  });
  it('s prázdnou baterií se neudrží', () => {
    const f = new DroneFlight({ x: 0, y: 20, z: 0 }, floor, 0.0001);
    f.mode = { phase: 'flying', offerReturn: false, reason: null };
    for (let i = 0; i < 200 && f.airborne; i++) f.update(0.1, input);
    expect(f.crashed).toBe(true); expect(f.airborne).toBe(false);
    f.dispose();
  });
  it('hráč zruší návrat, dokud má baterii', () => {
    const f = flying({ x: 0, y: 30, z: 0 }); f.state.position.x = 50;
    f.update(0.05, input, 'return'); expect(f.mode.phase).toBe('returning');
    f.update(0.05, input, 'resume'); expect(f.mode.phase).toBe('flying');
    f.dispose();
  });
});

describe('FPV', () => {
  const level = { ...FPV_DEFAULTS }, acro = { ...FPV_DEFAULTS, acro: true };
  const run = (sticks: Partial<Record<'pitch' | 'roll' | 'yaw' | 'throttle', number>>, settings: typeof level, seconds: number, dt = 1 / 60) => {
    let s = createAcro({ x: 0, y: 50, z: 0 }, still, 0);
    for (let t = 0; t < seconds - 1e-9; t += dt) s = stepAcro(s, { pitch: 0, roll: 0, yaw: 0, throttle: 0, ...sticks }, still, settings, dt);
    return s;
  };
  it('srovnaný režim visí na místě a náklonem letí dopředu a doprava', () => {
    const hover = run({}, level, 3);
    expect(hover.position.y).toBeCloseTo(50, 1);
    const forward = run({ pitch: 1 }, level, 3);
    expect(forward.position.z).toBeGreaterThan(8); expect(Math.abs(forward.position.y - 50)).toBeLessThan(3);
    expect(run({ roll: 1 }, level, 2).position.x).toBeLessThan(-3);
  });
  it('acro udělá přemet a po puštění páky náklon drží', () => {
    let flipped = false, s = createAcro({ x: 0, y: 50, z: 0 }, still, 0);
    for (let i = 0; i < 60; i++) {
      s = stepAcro(s, { pitch: 1, roll: 0, yaw: 0, throttle: 0 }, still, acro, 1 / 60);
      flipped ||= new THREE.Vector3(0, 1, 0).applyQuaternion(s.attitude).y < -0.9;
    }
    expect(flipped).toBe(true);
    let held = run({ pitch: 1 }, acro, 0.1);
    for (let i = 0; i < 60; i++) held = stepAcro(held, { pitch: 0, roll: 0, yaw: 0, throttle: 0 }, still, acro, 1 / 60);
    const angle = held.attitude.angleTo(new THREE.Quaternion());
    for (let i = 0; i < 60; i++) held = stepAcro(held, { pitch: 0, roll: 0, yaw: 0, throttle: 0 }, still, acro, 1 / 60);
    expect(held.attitude.angleTo(new THREE.Quaternion())).toBeCloseTo(angle, 3);
  });
  it('dráha skoro nezávisí na snímkové frekvenci a kurz se přenese zpět', () => {
    const a = run({ pitch: 0.6 }, level, 2, 1 / 120), b = run({ pitch: 0.6 }, level, 2, 1 / 30);
    expect(Math.abs(a.position.z - b.position.z)).toBeLessThan(0.2);
    expect(acroYaw(createAcro(still, still, 1.2))).toBeCloseTo(1.2);
    expect(stickCurve(1, 0.6)).toBe(1); expect(stickCurve(0.5, 0.6)).toBeLessThan(0.5);
  });
});

describe('časovač návratu dronu', () => {
  it('zastaralý časovač z leave(true) nesmí ukončit nový let ani volat rig.snap pod jiným zatměním', () => {
    vi.useFakeTimers();
    const prevDoc = globalThis.document;
    const classes = new Set<string>();
    const fade = { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } };
    globalThis.document = { getElementById: (id: string) => (id === 'fade' ? fade : null) } as unknown as Document;
    try {
      const snaps = vi.fn();
      const disposedA = vi.fn(), disposedB = vi.fn();
      const g = {
        fading: false,
        player: { pos: new THREE.Vector3() },
        world: { isAreaLoaded: () => true },
        rig: { snap: snaps },
      };
      const proto = DroneMode.prototype as unknown as {
        leave(far: boolean): void;
        clearLeaveTimer(): void;
      };
      const self = {
        g,
        flight: { dispose: disposedA } as unknown,
        plan: null, photoDue: false, leaving: false, calm: false,
        leaveTimer: null as ReturnType<typeof setTimeout> | null,
        remote: { removeFromParent() {} },
        hud: { remove() {} },
        syncParked() {},
        clearLeaveTimer: proto.clearLeaveTimer,
      };
      // 1) Zahájíme leave(true), ale než uplyne 360 ms, začne jiný let.
      proto.leave.call(self, true);
      expect(classes.has('on')).toBe(true);
      const flightB = { dispose: disposedB };
      self.flight = flightB;
      vi.advanceTimersByTime(400);
      expect(disposedA).not.toHaveBeenCalled();
      expect(disposedB).not.toHaveBeenCalled();
      expect(self.flight).toBe(flightB);
      expect(snaps).not.toHaveBeenCalled();
      expect(self.leaving).toBe(false);

      // 2) Zahájíme leave(true) a během čekání spustí hra vlastní zatmění (g.fading = true).
      proto.leave.call(self, true);
      g.fading = true;
      vi.advanceTimersByTime(400);
      expect(disposedB).toHaveBeenCalledTimes(1);
      expect(snaps).not.toHaveBeenCalled();
    } finally {
      globalThis.document = prevDoc;
      vi.useRealTimers();
    }
  });
});
