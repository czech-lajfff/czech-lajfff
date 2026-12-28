import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXTENSION_PATCHES, HALF_PATCHES, MORPH_PATCHES, patchThree, THREE_VERSION } from '../../scripts/patch-three.mjs';

type Update = (object: unknown, geometry: THREE.BufferGeometry, program: unknown) => void;

/** skutečný `WebGLMorphtargets` z three po úpravě, s náhradní kartou; vrací texturu, kterou by shader dostal */
function morphTargets() {
  const source = patchThree(readFileSync('node_modules/three/src/renderers/webgl/WebGLMorphtargets.js', 'utf8'), THREE_VERSION, MORPH_PATCHES)
    .replace(/^import .*$/gm, '').replace(/^export .*$/m, '');
  const make = new Function('FloatType', 'DataArrayTexture', 'Vector4', 'Vector2', `${source}; return WebGLMorphtargets;`)(THREE.FloatType, THREE.DataArrayTexture, THREE.Vector4, THREE.Vector2);
  const { update } = make({}, { maxTextureSize: 4096 }, {}) as { update: Update };
  return (geometry: THREE.BufferGeometry): THREE.DataArrayTexture => {
    let texture!: THREE.DataArrayTexture;
    const program = { getUniforms: () => ({ setValue: (_gl: unknown, name: string, value: THREE.DataArrayTexture) => { if (name === 'morphTargetsTexture') texture = value; } }) };
    update({ morphTargetInfluences: [0] }, geometry, program);
    return texture;
  };
}

const morph = () => [new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 3)];
function geometry(position: THREE.BufferAttribute[], morphAttributes?: THREE.BufferGeometry['morphAttributes']) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  g.morphAttributes = morphAttributes ?? { position };
  return g;
}

describe('sdílená textura morfů', () => {
  it('geometrie se společnými morfy mají jednu texturu, s vlastními svou', () => {
    const texture = morphTargets(), base = geometry(morph()), variant = geometry([], base.morphAttributes), other = geometry(morph());
    expect(texture(variant)).toBe(texture(base));
    expect(texture(other)).not.toBe(texture(base));
    expect(Array.from((texture(base).image.data as Float32Array).slice(0, 8))).toEqual([1, 2, 3, 0, 4, 5, 6, 0]);
  });

  it('po uvolnění geometrie, která texturu založila, si ji zbylé založí znovu', () => {
    const texture = morphTargets(), base = geometry(morph()), variant = geometry([], base.morphAttributes), first = texture(base);
    let freed = 0;
    first.addEventListener('dispose', () => freed++);
    base.dispose();
    expect(freed).toBe(1);
    const again = texture(variant);
    expect(again).not.toBe(first);
    expect(texture(variant)).toBe(again);
  });

  it('nainstalované three má verzi, pro kterou jsou úpravy ověřené, a jde upravit i podruhé', () => {
    const { version } = JSON.parse(readFileSync('node_modules/three/package.json', 'utf8')) as { version: string };
    expect(version).toBe(THREE_VERSION);
    expect(JSON.parse(readFileSync('package.json', 'utf8')).dependencies.three).toBe(THREE_VERSION);
    const built = patchThree(readFileSync('node_modules/three/build/three.module.js', 'utf8'), version);
    for (const [, to] of [...EXTENSION_PATCHES, ...MORPH_PATCHES, ...HALF_PATCHES]) expect(built).toContain(to);
    expect(patchThree(built, version)).toBe(built);
  });

  it('jiná verze nebo jiný tvar zdroje instalaci zastaví', () => {
    expect(() => patchThree('', '0.189.0')).toThrow(/ověřené pro/);
    expect(() => patchThree('', THREE_VERSION)).toThrow(/Změnil se WebGL backend/);
  });
});
