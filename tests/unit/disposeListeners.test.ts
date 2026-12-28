import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { trackDisposeListeners } from '../../src/render/disposeListeners';

describe('posluchače uvolnění vedlejšího rendereru', () => {
  it('po otevření a zavření jich na sdílené geometrii a textuře nepřibývá, cizí zůstanou', () => {
    const geometry = new THREE.BufferGeometry(), texture = new THREE.Texture(), add = THREE.EventDispatcher.prototype.addEventListener;
    let city = 0;
    geometry.addEventListener('dispose', () => city++);
    const tracker = trackDisposeListeners();
    let preview = 0;
    for (let open = 0; open < 3; open++) {
      // obnovený kontext = nové funkce posluchačů, stejně jako v three.js
      const onDispose = () => preview++;
      tracker.run(() => { geometry.addEventListener('dispose', onDispose); geometry.addEventListener('dispose', onDispose); texture.addEventListener('dispose', onDispose); });
      tracker.release();
    }
    geometry.dispose(); texture.dispose();
    expect([city, preview]).toEqual([1, 0]);
    expect(THREE.EventDispatcher.prototype.addEventListener).toBe(add);
  });

  it('po výjimce v kreslení vrátí původní metodu', () => {
    const add = THREE.EventDispatcher.prototype.addEventListener;
    expect(() => trackDisposeListeners().run(() => { throw new Error('shader'); })).toThrow('shader');
    expect(THREE.EventDispatcher.prototype.addEventListener).toBe(add);
  });
});
