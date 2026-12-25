import { MeshStandardMaterial } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLampLight } from '../../src/world/lampLight';
import { applyFloodlight } from '../../src/world/floodlight';
import { isNightVariant, nightOnly, setNightVariant, withNightVariant } from '../../src/world/nightVariant';
import { Buildings } from '../../src/world/Buildings';

const defines = (m: MeshStandardMaterial) => (m as unknown as { defines: Record<string, string> }).defines;

afterEach(() => { setNightVariant(false); });

describe('denní a noční varianta programu', () => {
  it('přepne jen materiály s variantami a jen při změně', () => {
    const wall = new MeshStandardMaterial(), other = new MeshStandardMaterial();
    withNightVariant(wall);
    const v = wall.version, o = other.version;
    expect(setNightVariant(false)).toBe(false);
    expect(wall.version).toBe(v);
    expect(setNightVariant(true)).toBe(true);
    expect(isNightVariant()).toBe(true);
    expect(wall.version).toBe(v + 1);
    expect(defines(wall)).toMatchObject({ STANDARD: '', NIGHT_VARIANT: '', NIGHT_ON: '' });
    expect(other.version).toBe(o);
    setNightVariant(false);
    expect(defines(wall)).not.toHaveProperty('NIGHT_ON');
    expect(defines(wall)).toHaveProperty('NIGHT_VARIANT');
  });
  it('materiál založený v noci dostane noční variantu', () => {
    setNightVariant(true);
    const m = new MeshStandardMaterial();
    withNightVariant(m);
    expect(defines(m)).toHaveProperty('NIGHT_ON');
  });
  it('světlo lamp a reflektorů je v shaderu domu celé v noční části', () => {
    const m = new MeshStandardMaterial();
    applyFloodlight(m, 'buildings');
    applyLampLight(m, 'wall');
    const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
    m.onBeforeCompile(sh as never, null as never);
    const [open, close] = nightOnly('|').split('|').map((s) => s.trim());
    // ve dne (noční části vynechané) nezbude z obou světel nic
    const day = (src: string) => src.split(open).map((part, i) => (i ? part.slice(part.lastIndexOf(close) + close.length) : part)).join('');
    for (const src of [sh.vertexShader, sh.fragmentShader]) {
      expect(src).toMatch(/[uv]Lamp/);
      expect(src).toMatch(/vFlood/);
      expect(day(src)).not.toMatch(/uLamp|vLamp|Flood/);
    }
  });
  it('výpočet zavřené rolety a světové souřadnice se ve dne z kompilované varianty odstraní', () => {
    const material = new Buildings({} as never).material;
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>\n#include <roughnessmap_fragment>',
    };
    material.onBeforeCompile(shader as never, null as never);
    const [open, close] = nightOnly('|').split('|').map((s) => s.trim());
    const day = (src: string) => src.split(open).map((part, i) => (i ? part.slice(part.lastIndexOf(close) + close.length) : part)).join('');
    expect(shader.vertexShader).toContain('vHackWorld');
    expect(shader.fragmentShader).toContain('uShopShutterDrop');
    expect(day(shader.vertexShader)).not.toMatch(/vHackWorld|hackWorld/);
    expect(day(shader.fragmentShader)).not.toMatch(/uShopShutter|nearFront|lowerEdge/);
  });
});
