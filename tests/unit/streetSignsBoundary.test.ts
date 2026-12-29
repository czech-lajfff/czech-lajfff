import { describe, expect, it } from 'vitest';
import { StreetSigns } from '../../src/roads/StreetSigns';
import type { GameCtx } from '../../src/core/ctx';
import type { SignPlace } from '../../src/roads/signs';
import { Navigation } from '../../src/roads/Navigation';
import type { Route } from '../../src/roads/RoadGraph';

describe('StreetSigns hranice dílů a dlaždic', () => {
  it('stejnou značku blíž než 4 m přes hranici 125 m i 500 m nepřidá podruhé', () => {
    const added: string[] = [];
    const ctx = {
      world: {
        tiles: new Map([['0,0', {}], ['1,0', {}]]),
        onTileLoaded: [],
        onTileUnloaded: [],
      },
      terrain: { isPortalCut: () => false },
      collision: {
        standAt: () => 0,
        groundAt: () => ({ y: 0 }),
        addSegs: (k: string) => added.push(k),
        removeTile: () => {},
      },
      camera: { position: { x: 0, z: 0 } },
    } as unknown as GameCtx;
    const signs = new StreetSigns(ctx);
    const byPart: Record<string, SignPlace[]> = {
      '0,0/0': [{ kind: 'crossing', x: 124.5, z: 10, h: 0 }],
      '0,0/1': [
        { kind: 'crossing', x: 125.5, z: 10, h: 0 }, // duplicitní přes hranici 125 m
        { kind: 'giveWay', x: 125.5, z: 10, h: 0 },  // jiný druh → ponechat
      ],
      '0,0/3': [{ kind: 'crossing', x: 499.0, z: 10, h: 0 }],
      '1,0/0': [{ kind: 'crossing', x: 500.5, z: 10, h: 0 }], // duplicitní přes hranici 500 m
    };
    signs.signsOfTile = (key, part = -1) => byPart[`${key}/${part}`] ?? [];
    for (const id of Object.keys(byPart)) {
      (signs as unknown as { addPart(id: string): void }).addPart(id);
    }
    expect(signs.stats.total).toBe(3);
    expect(signs.stats.byKind.crossing).toBe(2);
    expect(signs.stats.byKind.giveWay).toBe(1);
    expect(added.length).toBe(3);
  });
});

describe('Navigation updateLine bez NaN v tunelu', () => {
  it('nulový úsek pod zemí ani chybějící tunnelFloor nezapíše do bufferu NaN', () => {
    const pos = new Float32Array(200);
    const uv = new Float32Array(200);
    const line = {
      visible: false,
      geometry: {
        setDrawRange: () => {},
        attributes: { position: { needsUpdate: false }, uv: { needsUpdate: false } },
      },
    };
    const fake = {
      route: {
        mode: 'car',
        steps: [],
        points: [0, 0, 0, 0, 0, 10],
        cum: [0, 0, 10],
        length: 10,
        time: 1,
        underground: new Map([[0, { tube: 1, edge: 0, s0: 0, s1: 0 }]]),
      } as Route,
      mode: 'car',
      progress: 0,
      lineRoute: null,
      lineAt: -1e9,
      linePos: pos,
      lineUV: uv,
      lineLen: { value: 0 },
      line,
      atMissionPoint: false,
      graph: () => null,
      ctx: {
        player: { mode: 'vehicle', pos: { x: 0, y: 0, z: 0 } },
        collision: { groundAt: () => ({ y: 5 }) },
      },
    };
    (Navigation.prototype as unknown as { updateLine(this: typeof fake): void }).updateLine.call(fake);
    expect(line.visible).toBe(true);
    expect(pos.every(Number.isFinite)).toBe(true);
    expect(uv.every(Number.isFinite)).toBe(true);
  });
});
