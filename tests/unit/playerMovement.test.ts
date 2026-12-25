import { describe, expect, it, vi } from 'vitest';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';
import { buoyancy } from '../../src/player/swim';
import { glideStep } from '../../src/player/heroMotion';

function makeCollision(heightAt: (x: number, z: number) => number, pool: (x: number, z: number) => number = () => 0): Collision {
  const terrain = {
    bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
    heightAt,
    water: { pool, levels: [0, 0], levelAt: () => 0 },
  };
  return new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
}

function makeInput(axis: (negative: string, positive: string) => number = () => 0,
  pressed: (code: string) => boolean = () => false): Input {
  return {
    uiOpen: false,
    axis,
    isDown: () => false,
    pressed,
    takeEdges: () => [],
  } as unknown as Input;
}

const forward = (_negative: string, positive: string) => positive === 'KeyW' ? 1 : 0;

describe('pohyb hráče: okraje kroku a terénu', () => {
  it('běžný skok na rovině: hráč se odlepí a gravitace ho vrátí na zem', ({ onTestFinished }) => {
    let jump = true;
    const player = new Player(makeInput(forward, code => code === 'Space' && jump), makeCollision(() => 0));
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    let peak = player.pos.y;
    for (let i = 0; i < 60; i++) { player.update(1 / 60, 0); jump = false; peak = Math.max(peak, player.pos.y); }
    expect(peak).toBeGreaterThan(0.6);
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBeCloseTo(0, 5);
    expect(player.pos.z).toBeGreaterThan(0.5);
  });

  it('běžný schod: po schodu se vyjde i bez skoku', ({ onTestFinished }) => {
    const player = new Player(makeInput(forward), makeCollision((_x, z) => z > 0.5 ? 0.5 : 0));
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    for (let i = 0; i < 40; i++) player.update(1 / 60, 0);
    expect(player.pos.z).toBeGreaterThan(0.5);
    expect(player.pos.y).toBeCloseTo(0.5, 5);
    expect(player.onGround).toBe(true);
  });

  it('výskok na dosažitelný schod projde', ({ onTestFinished }) => {
    let jump = true;
    const player = new Player(makeInput(forward, code => code === 'Space' && jump), makeCollision((_x, z) => z > 0.5 ? 0.5 : 0));
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    for (let i = 0; i < 60; i++) { player.update(1 / 60, 0); jump = false; }
    expect(player.pos.z).toBeGreaterThan(0.5);
    expect(player.pos.y).toBeCloseTo(0.5, 5);
    expect(player.onGround).toBe(true);
  });

  it('výskok na vyšší zeď (1 m) nad krok 0,65 m skončí na její horní ploše', ({ onTestFinished }) => {
    let jump = false;
    const player = new Player(makeInput(forward, code => code === 'Space' && jump), makeCollision((_x, z) => z > 1.5 ? 1 : 0));
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    for (let i = 0; i < 20; i++) player.update(1 / 60, 0);
    jump = true; player.update(1 / 60, 0); jump = false;
    for (let i = 0; i < 60; i++) player.update(1 / 60, 0);
    expect(player.pos.z).toBeGreaterThan(1.5);
    expect(player.pos.y).toBeCloseTo(1, 5);
    expect(player.onGround).toBe(true);
  });

  it('šikmý pád do strmého svahu klouže podél něj z obou stran', ({ onTestFinished }) => {
    for (const side of [-1, 1] as const) for (const tangent of [-1, 1] as const) {
      const slope = (x: number) => Math.min(4, Math.max(0, side * x * 30));
      const player = new Player(
        makeInput((_neg, pos) => pos === 'KeyW' ? tangent : pos === 'KeyD' ? -side : 0),
        makeCollision(x => slope(x)),
      );
      onTestFinished(() => player.avatar.dispose());
      player.spawn(side * -0.06, 0);
      player.pos.y = 1.6; player.onGround = false; player.vel.set(side * 2.4, 0, tangent * 2.4);
      for (let i = 0; i < 15; i++) player.update(1 / 60, 0);
      expect(tangent * player.pos.z).toBeGreaterThan(0.2);
      expect(side * player.pos.x).toBeLessThan(0.08);
      expect(player.pos.y).toBeGreaterThanOrEqual(slope(player.pos.x) - 0.05);
      expect(player.pos.y).toBeLessThan(2.5);
    }
  });

  it('klouzání po strmém svahu zastaví stěna napříč vrstevnicí bez kolize', ({ onTestFinished }) => {
    const slope = (x: number) => Math.min(4, Math.max(0, x * 30));
    const m = 0.8, c = 0.8;
    const wall = (x: number, z: number) => (m * x + c - z) / Math.hypot(m, 1);
    for (const dt of [0.016, 0.02, 1 / 30, 0.05, 0.1]) {
      const collision = makeCollision(x => slope(x));
      collision.addSegs('wall', [{ ax: -2, az: m * -2 + c, bx: 2, bz: m * 2 + c, base: 0, top: 6, id: -1 }]);
      const player = new Player(makeInput((_neg, pos) => pos === 'KeyW' ? 1 : pos === 'KeyD' ? -1 : 0), collision);
      onTestFinished(() => player.avatar.dispose());
      player.spawn(-0.06, 0);
      player.pos.y = 1.6; player.onGround = false; player.vel.set(2.4, 0, 2.4);
      for (let t = 0; t < 0.5; t += dt) {
        player.update(dt, 0);
        expect(wall(player.pos.x, player.pos.z), `vzdálenost od stěny při dt=${dt}, t=${t.toFixed(3)}`)
          .toBeGreaterThanOrEqual(0.349);
      }
      expect(player.pos.z).toBeGreaterThan(0.1);
      expect(wall(player.pos.x, player.pos.z)).toBeGreaterThanOrEqual(0.349);
      expect(collision.resolve(player.pos.x, player.pos.z, 0.34, player.pos.y, 1.8).hit).toBe(false);
    }
  });

  it('pád do kouta mezi dvěma svahy se nezasekne ani neproklouzne', ({ onTestFinished }) => {
    const slope = (x: number, z: number) => Math.min(4, Math.max(0, x * 30, z * 30));
    const collision = makeCollision(slope);
    const player = new Player(makeInput((_neg, pos) => pos === 'KeyW' ? 1 : pos === 'KeyD' ? -1 : 0), collision);
    onTestFinished(() => player.avatar.dispose());
    player.spawn(-0.2, -0.2);
    player.pos.y = 1.6; player.onGround = false; player.vel.set(2.4, 0, 2.4);
    for (let i = 0; i < 30; i++) {
      player.update(1 / 60, 0);
      expect(player.pos.y).toBeGreaterThanOrEqual(slope(player.pos.x, player.pos.z) - 0.05);
    }
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBeCloseTo(slope(player.pos.x, player.pos.z), 1);
    expect(Math.max(player.pos.x, player.pos.z)).toBeLessThan(0.13);
    expect(Math.max(player.pos.x, player.pos.z)).toBeGreaterThan(-0.05);
  });

  it('výskok proti strmému svahu nepřeskočí krok na vrchol', ({ onTestFinished }) => {
    const collision = makeCollision((_x, z) => z > 0.5 ? 5 : 0);
    let jump = true;
    const player = new Player(makeInput(forward, code => code === 'Space' && jump), collision);
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    for (let i = 0; i < 30; i++) { player.update(1 / 60, 0); jump = false; }
    expect(player.pos.y).toBeLessThan(2);
    expect(player.pos.z).toBeLessThan(0.5);
  });

  it('záporný, nulový a NaN dt nepoškodí akumulátor ani nespustí pohyb', ({ onTestFinished }) => {
    const player = new Player(makeInput(forward), makeCollision(() => 0));
    onTestFinished(() => player.avatar.dispose());
    player.spawn(0, 0);
    player.update(-1, 0);
    player.update(Number.NaN, 0);
    player.update(0, 0);
    expect(player.pos.z).toBe(0);
    player.update(1 / 60, 0);
    expect(player.pos.z).toBeGreaterThan(0);
  });

  it('dlouhý snímek po pauze se ořízne na tři simulační kroky', () => {
    const distance = (dt: number) => {
      const player = new Player(makeInput(forward), makeCollision(() => 0));
      player.spawn(0, 0);
      player.update(dt, 0);
      const z = player.pos.z;
      player.avatar.dispose();
      return z;
    };
    expect(distance(10)).toBeCloseTo(distance(0.05), 12);
  });

  it('chůze je při 144, 60 a 20 Hz za stejný simulovaný čas stejně daleko', () => {
    const distance = (hz: number) => {
      const player = new Player(makeInput(forward), makeCollision(() => 0));
      player.spawn(0, 0);
      for (let i = 0; i < hz; i++) player.update(1 / hz, 0);
      const z = player.pos.z;
      player.avatar.dispose();
      return z;
    };
    const at60 = distance(60);
    expect(Math.abs(distance(144) - at60)).toBeLessThan(0.08);
    expect(Math.abs(distance(20) - at60)).toBeLessThan(0.08);
  });

  it('přechod země–voda: pád do řeky přejde v plavání a na břeh jde vylézt', ({ onTestFinished }) => {
    const collision = makeCollision((_x, z) => z > 1 ? -2.5 : 0, (_x, z) => z > 1 ? 1 : 0);
    let dir = 1;
    const player = new Player(makeInput((_neg, pos) => pos === 'KeyW' ? dir : 0), collision);
    onTestFinished(() => player.avatar.dispose());
    const emergency = vi.fn();
    player.onFallEmergency = emergency;
    player.spawn(0, 0.5);
    for (let i = 0; i < 90; i++) player.update(1 / 60, 0);
    expect(player.swimming).toBe(true);
    expect(player.onGround).toBe(false);
    expect(player.pos.y).toBeGreaterThan(-1.5);
    expect(player.pos.y).toBeLessThan(-1.0);
    dir = -1;
    for (let i = 0; i < 240; i++) player.update(1 / 60, 0);
    expect(player.swimming).toBe(false);
    expect(player.onGround).toBe(true);
    expect(Math.abs(player.pos.y)).toBeLessThan(0.05);
    expect(emergency).not.toHaveBeenCalled();
  });

  it('vztlak při nulovém a záporném dt nemění polohu ani rychlost', () => {
    for (const dt of [0, -1 / 60, -1]) {
      const next = buoyancy(8.3, -10, 9, 5, dt);
      expect(next.y).toBeCloseTo(8.3, 12);
      expect(next.vy).toBeCloseTo(-10, 12);
    }
  });

  it('vztlak při nulovém a záporném dt nezmění stav na dně ani pod dnem', () => {
    for (const [y, vy] of [[5, -3], [4, -2]] as const) {
      for (const dt of [0, -1 / 60, -1]) {
        expect(buoyancy(y, vy, 9, 5, dt)).toEqual({ y, vy });
      }
    }
  });

  it('plachtění při nulovém a záporném dt nemění rychlost', () => {
    const v = { x: 1, y: 0, z: 2, heading: 0.3 };
    for (const dt of [0, -1 / 60]) {
      expect(glideStep(v, 1, { x: 0, z: 0, speed: 0 }, 1, dt)).toEqual(v);
    }
  });
});
