import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, BODIES, CUT } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { DEFAULT_PALETTE, DUTIES, dutyArch, dutyPalette, syncMunicipalWear, tiedHair } from '../../src/player/dutyWear';

const colors = (a: Avatar) => (a as unknown as { palette: THREE.Color[] }).palette.map((c) => c.getHex());
const meshes = (a: Avatar) => { let n = 0; a.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; }); return n; };

describe('služební oděv v misích', () => {
  it('při nástupu a obnově směny má hráč oděv závozníka, při skončení si vrátí vlastní', () => {
    const player = new Avatar({ shirt: '#336699' }), mate = new Avatar();
    mate.setDuty('municipal');
    for (const shirt of [0x336699, 0x765432]) {
      player.setLook({ shirt: `#${shirt.toString(16)}` });
      syncMunicipalWear(player, true);
      expect(colors(player)[PART.TOP]).toBe(0xe8661a);
      expect(colors(player)[PART.SLEEVE]).toBe(colors(mate)[PART.SLEEVE]);
      syncMunicipalWear(player, false);
      expect(colors(player)[PART.TOP]).toBe(shirt);
    }
    player.setDuty('firefighter');
    for (const active of [true, false]) {
      syncMunicipalWear(player, active);
      expect(player.duty).toBe('firefighter');
    }
    player.dispose(); mate.dispose();
  });
  it('střih se mění jen v rámci téhož těla a kůže s vlasy zůstávají', () => {
    for (const duty of DUTIES) for (let arch = 0; arch < ARCHETYPES.length; arch++) {
      expect(ARCHETYPES[dutyArch(arch, duty)].body).toBe(ARCHETYPES[arch].body);
      const p = dutyPalette(DEFAULT_PALETTE, duty);
      expect([p[PART.SKIN], p[PART.HAIR]]).toEqual([DEFAULT_PALETTE[PART.SKIN], DEFAULT_PALETTE[PART.HAIR]]);
    }
    expect(ARCHETYPES[dutyArch(0, 'firefighter')].cut).toBe(CUT.JACKET);
  });
  it('jedna síť na postavu; null vrátí vlastní vzhled i po změně během služby', () => {
    const a = new Avatar({ shirt: '#336699' }), own = colors(a), arch = a.arch, count = a.mesh.geometry.attributes.position.count;
    for (const duty of DUTIES) {
      a.setDuty(duty);
      expect(a.duty).toBe(duty); expect(meshes(a)).toBe(1);
      const g = a.mesh.geometry, n = g.attributes.position.count;
      if (duty === 'nurse') expect(g.index!.count).toBeGreaterThan(0); else expect(n).toBeGreaterThan(count * 0.5);
      for (const v of g.attributes.position.array) expect(Number.isFinite(v)).toBe(true);
      for (const i of g.index!.array) expect(i).toBeLessThan(n);
      expect(g.index!.count / 3).toBeLessThan(1500);
    }
    a.setDuty(null);
    expect(colors(a)).toEqual(own); expect(a.arch).toBe(arch); expect(a.mesh.geometry.attributes.position.count).toBe(count);
    a.setDuty('firefighter');
    const uniform = colors(a);
    a.setLook({ shirt: '#aa2200' });
    expect(colors(a)).toEqual(uniform);
    a.setDuty(null);
    expect(colors(a)[PART.TOP]).toBe(0xaa2200);
    a.dispose();
  });
  it('dlouhé vlasy jsou v uniformě a ve výstražném svršku sepnuté, krátké i civilní zůstávají', () => {
    const woman = ARCHETYPES.findIndex((a) => BODIES[a.body].id === 'woman' && a.cut === CUT.JACKET), worn = (o: ConstructorParameters<typeof Avatar>[0]) => {
      const a = new Avatar({ arch: woman, ...o }), style = (a as unknown as { hairOf(o: unknown): string | undefined }).hairOf({ arch: woman, ...o });
      a.dispose();
      return style;
    };
    for (const careerUniform of ['ems-duty', 'police-duty'] as const) {
      expect(worn({ hairStyle: 'long', careerUniform }), careerUniform).toBe('ponytail');
      expect(worn({ hairStyle: 'short', careerUniform }), careerUniform).toBe('short');
    }
    expect(worn({ hairStyle: 'long' })).toBe('long');
    const vest = [...DEFAULT_PALETTE]; vest[PART.TOP] = 0xd7df37;
    expect(worn({ hairStyle: 'long', palette: vest })).toBe('ponytail');
    expect(tiedHair({ arch: woman, hairStyle: 'long' }, true), 'pod přilbou').toBe('bun');
  });

  it('dýchací přístroj je na zádech a maska před obličejem', () => {
    const plain = new Avatar(), ba = new Avatar();
    plain.setDuty('firefighter'); ba.setDuty('firefighter-ba');
    const reach = (a: Avatar, bone: number, sign: number) => {
      const g = a.mesh.geometry, p = g.attributes.position, s = g.attributes.skinIndex; let z = 0;
      for (let i = 0; i < p.count; i++) if (s.getX(i) === bone) z = Math.max(z, p.getZ(i) * sign);
      return z;
    };
    expect(reach(ba, BONE.CHEST, -1)).toBeGreaterThan(reach(plain, BONE.CHEST, -1) + 0.08);
    expect(reach(ba, BONE.HEAD, 1)).toBeGreaterThan(0.1);
    plain.dispose(); ba.dispose();
  });
});
