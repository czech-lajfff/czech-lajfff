import { describe, expect, it } from 'vitest';
import { bind, logical, physical } from '../../src/settings/bindings';
import { migrateSettings } from '../../src/settings/Settings';
import { stick } from '../../src/core/gamepad';

describe('překlad fyzických kláves', () => {
  it('prohodí obsazenou klávesu a uvolněnou klávesou nespustí původní akci', () => {
    const b = bind(bind({}, 'KeyW','KeyI'), 'KeyP','KeyI');
    expect(logical(b,'KeyI')).toBe('KeyP');
    expect(logical(b,'KeyP')).toBe('KeyW');
    expect(logical(b,'KeyW')).toBe('');
    expect(logical(b,'Escape')).toBe('Escape');
    expect(physical(b,'KeyW')).toBe('KeyP');
    expect(migrateSettings({v:2,bindings:b}).bindings).toEqual(b);
  });
  it('ponechá O pro fotorežim i při načtení nastavení', () => {
    expect(bind({}, 'KeyW', 'KeyO')).toEqual({});
    expect(migrateSettings({v:2,bindings:{KeyW:'KeyO'}}).bindings).toEqual({});
  });
  it('zachová nastavení v1 a odmítne kolizi z úložiště', () => {
    expect(migrateSettings({v:1,muted:true})).toMatchObject({v:4, muted:true,bindings:{},streetFights:false});
    expect(migrateSettings({v:2,bindings:{KeyW:'KeyS'}}).bindings).toEqual({});
  });
  it('odfiltruje drift a zachová krajní výchylky', () => {
    for (const x of [-0.17,0,0.18]) expect(Math.abs(stick(x))).toBe(0);
    expect(stick(-1)).toBeCloseTo(-1);
    expect(stick(0.59)).toBeCloseTo(0.5);
  });
});
