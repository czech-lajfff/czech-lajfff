// Okraje oděvu barvou (#1778): límec, manžety a lemy nesmí splynout s kůží ani s vlasy a nepřidávají geometrii.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARCHETYPES, BODIES, cutParts, proportions } from '../../src/people/archetypes';
import { edgeLevel, hemLevel } from '../../src/people/edges';
import { buildFigure, POCKET_SHADE } from '../../src/people/figure';
import { HAIR_YOUNG } from '../../src/people/generator';
import { roundFigure } from '../../src/people/limbJoints';
import { JOINT, JOINT_STRIDE, PART } from '../../src/people/rig';
import { acquireAvatarGeometry, releaseAvatarGeometry } from '../../src/player/avatarRig';

const SKIN = [0xf3d2b8, 0xeac0a0, 0xd9a47c, 0xc08a62, 0x9a6845, 0x6e4a32], HAIR = [...HAIR_YOUNG, 0x9a9a9a, 0xb8b8b4, 0xd8d6d0, 0x6e6a66, 0xc8c2b8];
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const level = (c: number) => Math.sqrt(0.2126 * linear((c >> 16 & 255) / 255) + 0.7152 * linear((c >> 8 & 255) / 255) + 0.0722 * linear((c & 255) / 255));

/** polohy okraje (m uvnitř pruhu) vrcholů dílu `part` na kloubu `joint`; `from` = 2 límec a manžety, 6 lemy */
const edges = (g: ReturnType<typeof buildFigure>, part: number, joint: number, from = 2): number[] => {
  const rig = g.attributes.aRig;
  return Array.from({ length: rig.count }, (_, i) => i)
    .filter((i) => Math.round(rig.getY(i)) === part && Math.floor(rig.getX(i) + 0.01) % JOINT_STRIDE === joint && rig.getZ(i) < -0.5 && rig.getZ(i) > -8.5 && (rig.getZ(i) < -4.5) === (from === 6))
    .map((i) => -rig.getZ(i) - from);
};
const flagged = (g: ReturnType<typeof buildFigure>): number => Array.from({ length: g.attributes.aRig.count }, (_, i) => g.attributes.aRig.getZ(i)).filter((z) => z !== 0).length;

describe('okraje oděvu', () => {
  it('krok jasu od látky je vidět a nesplyne s žádnou pletí ani vlasy', () => {
    for (let cloth = 0; cloth <= 1.0001; cloth += 0.005) for (const s of SKIN.map(level)) for (const h of HAIR.map(level)) {
      const e = edgeLevel(cloth, s, h), at = `látka ${cloth.toFixed(3)}, kůže ${s.toFixed(2)}, vlasy ${h.toFixed(2)}`;
      expect(Math.abs(e - cloth), at).toBeGreaterThan(0.089);
      expect(Math.min(Math.abs(e - s), Math.abs(e - h)), at).toBeGreaterThanOrEqual(0.05);
    }
  });

  it('bez překážky je krok nejjemnější, tmavá látka světleji a ostatní tmavší', () => {
    for (const cloth of [0.02, 0.15, 0.29]) expect(edgeLevel(cloth, 2, 2)).toBeCloseTo(cloth + 0.09, 6);
    for (const cloth of [0.31, 0.5, 0.9, 1]) expect(edgeLevel(cloth, 2, 2)).toBeCloseTo(cloth - 0.09, 6);
  });

  it('lem je o krok tmavší, u skoro černé látky nepatrně světlejší a sukně tam lem nemá', () => {
    const peak = (c: number) => Math.sqrt(linear(Math.max(c >> 16 & 255, c >> 8 & 255, c & 255) / 255));
    const hem = (c: number, skirt = false) => hemLevel(level(c), peak(c), skirt);
    // sytý vínový kabát má malý jas, ale černý není: světlejší lem by na něm svítil
    for (const c of [0x5a1e26, 0x7a1e22, 0xc8352e, 0x2e4a3a, 0x8a6a48, 0x2a3446]) {
      expect(hem(c), c.toString(16)).toBeCloseTo(level(c) - 0.09, 6);
      expect(hem(c), c.toString(16)).toBeGreaterThan(0);
      expect(hem(c, true), c.toString(16)).toBe(hem(c));
    }
    // černá, antracit, tmavé námořnická a lahvová
    for (const c of [0x1c1c1f, 0x2a2a2e, 0x1e2638, 0x2e3a2e]) {
      expect(hem(c), c.toString(16)).toBeCloseTo(level(c) + 0.06, 6);
      expect(hem(c, true), c.toString(16)).toBeNull();
    }
  });

  it('po výměně LOD0 za LOD1 lem končí ve stejné výšce', () => {
    // hranice pruhu = výška, kde poloha v pruhu přejde nulou; na LOD0 i LOD1 ji nese každý vrchol dílu s lemem
    const hems = (g: ReturnType<typeof buildFigure>) => {
      const rig = g.attributes.aRig, pos = g.attributes.position, out = new Map<string, number>();
      for (let i = 0; i < rig.count; i++) {
        const z = rig.getZ(i);
        if (z > -4.5 || z <= -6.5) continue;
        out.set(`${Math.round(rig.getY(i))}:${Math.floor(rig.getX(i) + 0.01) % JOINT_STRIDE}`, pos.getY(i) + (-z - 6));
      }
      return out;
    };
    ARCHETYPES.forEach((a, i) => {
      if (cutParts(a.cut).tall === 'mitre') return; // Mikuláš má nohy v rouchu ke kotníkům, lem na holeni není vidět
      const near = hems(roundFigure(i)), far = hems(buildFigure(i, 1, undefined, false, true));
      expect([...far.keys()].sort(), a.id).toEqual([...near.keys()].sort());
      for (const [part, y] of near) expect(Math.abs(far.get(part)! - y), `${a.id} ${part}`).toBeLessThan(0.015);
    });
  });

  it('hráči okraje ani světlejší klopa nepřibyly: jeho síť nese ztmavení jen v barvě dílu', () => {
    ARCHETYPES.forEach((a, i) => {
      const cut = cutParts(a.cut);
      if (!(cut.jacket || cut.coat) || cut.tall) return;
      const g = acquireAvatarGeometry(i, undefined, undefined, false), part = g.attributes.aPart;
      // dvě klopy po pěti vrcholech v barvě drobností; bunda ani kabát pásek nemají
      expect(Array.from({ length: part.count }, (_, v) => part.getX(v)).filter((p) => p === PART.DETAIL).length, a.id).toBe(10);
      releaseAvatarGeometry(i, undefined, undefined, false);
    });
  });

  it('zblízka má každá postava límec (s bundou a kabátem) a manžety na obou rukou', () => {
    ARCHETYPES.forEach((a, i) => {
      const cut = cutParts(a.cut), g = roundFigure(i);
      // manžeta: spodní prstenec v pruhu, loketní nad ním
      for (const joint of [JOINT.L_FOREARM, JOINT.R_FOREARM]) {
        const s = edges(g, PART.SLEEVE, joint);
        expect(Math.max(...s), a.id).toBeCloseTo(0.035, 2);
        expect(Math.min(...s), a.id).toBeLessThan(-0.1);
      }
      expect(edges(g, PART.TOP, JOINT.NONE).filter((s) => Math.abs(s - 0.1) < 1e-4).length, a.id).toBeGreaterThanOrEqual(10);
      // nohavice mají lem jen bez sukně
      expect(edges(g, PART.SHIN, JOINT.L_SHIN, 6).length > 0, a.id).toBe(!cut.skirt);
      for (const [part, on] of [[PART.BOTTOM, cut.skirt], [PART.TOP, cut.jacket || cut.coat]] as const) expect(edges(g, part, JOINT.NONE, 6).length > 0, a.id).toBe(on);
      g.dispose();
    });
  });

  it('klopa kapsy je zblízka jen stín látky, v Ultra zůstává v barvě drobností', () => {
    ARCHETYPES.forEach((a, i) => {
      const cut = cutParts(a.cut);
      if (!(cut.jacket || cut.coat) || cut.tall) return;
      const shaded = (g: ReturnType<typeof buildFigure>) => { const rig = g.attributes.aRig; return Array.from({ length: rig.count }, (_, v) => v).filter((v) => Math.abs(rig.getZ(v) - POCKET_SHADE) < 1e-6).map((v) => Math.round(rig.getY(v))); };
      const near = roundFigure(i), ultra = buildFigure(i, 0, undefined, true);
      expect(shaded(near), a.id).toEqual(Array(10).fill(PART.TOP));
      expect(shaded(ultra), a.id).toEqual([]);
      near.dispose(); ultra.dispose();
    });
  });

  it('na LOD1 má konec předloktí barvu dlaně', () => {
    ARCHETYPES.forEach((a, i) => {
      const g = buildFigure(i, 1, undefined, false, true), rig = g.attributes.aRig;
      for (const joint of [JOINT.L_FOREARM, JOINT.R_FOREARM]) {
        const hand = Array.from({ length: rig.count }, (_, v) => v).filter((v) => Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE === joint && rig.getZ(v) < -8.5).map((v) => -rig.getZ(v) - 10);
        expect(Math.max(...hand), a.id).toBeGreaterThan(0.1);
        expect(Math.min(...hand), a.id).toBeLessThan(-0.1);
      }
      g.dispose();
    });
  });

  it('na LOD1 neprochází kůže hlavy vlasy ani čepicí', () => {
    const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), s = new THREE.Vector3(), hit = new THREE.Vector3();
    ARCHETYPES.forEach((arch, i) => {
      const p = proportions(BODIES[arch.body]), centre = new THREE.Vector3(0, p.headY, p.headZ);
      const g = buildFigure(i, 1, undefined, false, true), pos = g.attributes.position, rig = g.attributes.aRig, ix = g.index!;
      const skin: number[][] = [], cover: number[][] = [];
      for (let t = 0; t < ix.count; t += 3) {
        const v = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
        if (Math.min(...v.map((k) => pos.getY(k))) < p.headY - p.headR * 1.3) continue;
        const part = Math.round(rig.getY(v[0]));
        if (part === PART.SKIN) skin.push(v);
        else if (part === PART.HAIR || part === PART.ACCENT || part === PART.SPARE) cover.push(v);
      }
      const corner = (v: number[]) => [a.fromBufferAttribute(pos, v[0]), b.fromBufferAttribute(pos, v[1]), c.fromBufferAttribute(pos, v[2])] as const;
      let worst = 0;
      for (const v of skin) for (let u = 0; u <= 6; u++) for (let w = 0; u + w <= 6; w++) {
        const [p0, p1, p2] = corner(v);
        s.set(0, 0, 0).addScaledVector(p0, u / 6).addScaledVector(p1, w / 6).addScaledVector(p2, 1 - (u + w) / 6);
        if (s.y < p.headY + p.headR * 0.3) continue;
        const depth = s.distanceTo(centre);
        ray.set(centre, s.clone().sub(centre).normalize());
        let top = 0;
        for (const f of cover) if (ray.intersectTriangle(...corner(f), false, hit)) top = Math.max(top, hit.distanceTo(centre));
        if (top) worst = Math.max(worst, depth - top);
      }
      expect(worst, arch.id).toBeLessThan(0.0005);
      g.dispose();
    });
  });

  it('na LOD1 navazuje stehno na holeň bez schodu', () => {
    ARCHETYPES.forEach((a, i) => {
      const g = buildFigure(i, 1, undefined, false, true), rig = g.attributes.aRig, pos = g.attributes.position;
      if (cutParts(a.cut).tall === 'mitre') return;
      const width = (joint: number, end: 'top' | 'low') => {
        const v = Array.from({ length: pos.count }, (_, k) => k).filter((k) => Math.floor(rig.getX(k) + 0.01) % JOINT_STRIDE === joint);
        const y = (end === 'top' ? Math.max : Math.min)(...v.map((k) => pos.getY(k))), x = v.filter((k) => Math.abs(pos.getY(k) - y) < 1e-4).map((k) => pos.getX(k));
        return Math.max(...x) - Math.min(...x);
      };
      for (const [thigh, shin] of [[JOINT.L_THIGH, JOINT.L_SHIN], [JOINT.R_THIGH, JOINT.R_SHIN]]) expect(width(thigh, 'low'), a.id).toBeLessThan(width(shin, 'top') + 0.005);
      g.dispose();
    });
  });

  it('ostatní sítě okraje nenesou', () => {
    for (let i = 0; i < ARCHETYPES.length; i++) for (const g of [buildFigure(i, 0), buildFigure(i, 0, undefined, true), buildFigure(i, 1), buildFigure(i, 1, undefined, true), buildFigure(i, 2)]) {
      expect(flagged(g)).toBe(0);
      g.dispose();
    }
  });
});
