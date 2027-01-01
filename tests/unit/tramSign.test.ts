import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Polyline } from '../../src/core/util';
import { TRAM_TYPES } from '../../src/transit/models';
import { railAxis, seatSections, TRAM_SEATS, type RailHit } from '../../src/transit/tramSeat';
import { carrySign, endMatrix, TramSeat } from '../../src/transit/tramSections';
import { LineSignAtlas } from '../../src/transit/Transit';

/** kolej: oblouk o poloměru r se středem v počátku */
const arc = (r: number) => { const p: number[] = []; for (let a = -1.5; a <= 1.5; a += 0.01) p.push(r * Math.sin(a), r * Math.cos(a)); return p; };
const onArc = (r: number) => (x: number, z: number): RailHit[] => { const k = r / Math.hypot(x, z); return [{ x: x * k, z: z * k, y: 0 }]; };

const line = { route: { short: '2', mode: 'tram' }, variant: { headsign: 'Sídliště Petřiny' } };
// plátno se kreslí až při nahrání na kartu, pro geometrii cedule stačí prázdné
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) });
const atlas = new LineSignAtlas([line] as never);

describe('cedule linky na článkové tramvaji', () => {
  it.each(['modern', 'kt8'] as const)('%s: v oblouku i na rovině sedí obě tabule na plášti prvního článku', (kind) => {
    const plan = TRAM_SEATS[kind], type = TRAM_TYPES[kind], first = plan.sections[0], mid = (first.z0 + first.z1) / 2;
    for (const r of [20, 25, 60, 1e4]) {
      const track = new Polyline(r > 1000 ? [0, -100, 0, 100] : arc(r)), seat = new TramSeat(plan);
      const axis = railAxis((t) => track.sample(t), track.length, track.length / 2, plan.half, r > 1000 ? () => [] : onArc(r));
      const node = new THREE.Object3D(), whole = seat.set(seatSections(plan, axis));
      node.position.set(whole.x, 0, whole.z); node.rotation.y = whole.h; node.userData.seat = seat;
      const sign = atlas.make(line as never, type.sign, type);
      node.add(sign);
      // nejdřív v oblouku, pak bez oblouku a znovu: nic se nesmí nasčítat
      for (const bent of [true, false, true]) carrySign(sign, node, bent && seat.bent);
      node.updateMatrixWorld(true);
      // z prostoru světa do souřadnic prvního článku (v něm je postavený i plášť)
      const back = seat.sectionMatrix(0, 0, new THREE.Matrix4()).invert(), position = sign.geometry.attributes.position, v = new THREE.Vector3();
      const plain = atlas.make(line as never, type.sign, type).geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(sign.matrixWorld).applyMatrix4(back);
        expect(v.distanceTo(new THREE.Vector3().fromBufferAttribute(plain, i)), `${kind} r=${r} vrchol ${i}`).toBeLessThan(0.05);
        // tabule patří prvnímu článku a nepřesahuje do kloubu
        expect(v.z).toBeGreaterThan(first.z0); expect(Math.abs(v.z - mid)).toBeLessThan((first.z1 - first.z0) / 2 + 0.05);
      }
    }
  });
});

describe('světla článkové tramvaje', () => {
  it.each(['modern', 'kt8'] as const)('%s: v oblouku svítí z čela předního a zádi zadního článku', (kind) => {
    const plan = TRAM_SEATS[kind], track = new Polyline(arc(20)), seat = new TramSeat(plan);
    const node = new THREE.Object3D(), whole = seat.set(seatSections(plan, railAxis((t) => track.sample(t), track.length, track.length / 2, plan.half, onArc(20))));
    node.position.set(whole.x, 0, whole.z); node.rotation.y = whole.h; node.userData.seat = seat;
    for (const [end, z] of [['head', plan.half], ['tail', -plan.half]] as const) {
      const lamp = new THREE.Vector3(0.85, 1, z).applyMatrix4(endMatrix(node, end, new THREE.Matrix4())), at = { x: 0, z: 0 };
      seat.place(0.85, z, at);
      expect(Math.hypot(lamp.x - at.x, lamp.z - at.z), end).toBeLessThan(0.05);
    }
  });
});
