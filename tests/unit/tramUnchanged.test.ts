// Vozy, kterých se sjednocení moderní tramvaje netýká (T3, KT8, historické), mají stejnou geometrii jako před ním (#1805).
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type * as THREE from 'three';
import { historicTramGeometry, tramGeometry } from '../../src/transit/models';
import { coach } from '../../src/vehicles/ultra/coach';
import { COACHES, COACH_PARTS } from '../../src/vehicles/ultra/coachTypes';

const hash = (...geometries: THREE.BufferGeometry[]): string => {
  const h = createHash('sha256');
  for (const g of geometries) for (const name of Object.keys(g.attributes).sort()) {
    const a = g.getAttribute(name).array;
    h.update(name).update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  return h.digest('hex').slice(0, 16);
};

const current = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const kind of ['short', 'kt8'] as const) {
    out[kind] = hash(tramGeometry(kind, 0), tramGeometry(kind, 1));
    for (const { key } of COACH_PARTS[kind]) for (const level of ['near', 'mid', 'far'] as const) {
      const c = coach(COACHES[key], level);
      out[`${key} ${level}`] = hash(c.body, c.glass);
    }
  }
  for (const part of ['motor', 'trailer'] as const) out[part] = hash(historicTramGeometry(part, 0), historicTramGeometry(part, 1));
  return out;
};

it('T3, KT8 a historická souprava zůstaly beze změny', () => {
  expect(current()).toMatchSnapshot();
}, 120_000);
