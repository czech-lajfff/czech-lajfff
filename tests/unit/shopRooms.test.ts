// Vnitřek a svícení výloh bez Ultra: otevírací doba nejbližšího podniku, kód v délce podél zdi a jeho čtení v shaderu.
import { preparedTest } from '../lib/preparedTest';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import SHOP_HOURS from '../../src/data/shopHours.json';
import { packShopFront, planShopFront } from '../../src/world/shopFrontPlan';
import { addShopRooms, bayRooms, frontRooms, openRoomFronts, packRooms, ROOM, ROOM_STEP, roomAt, roomFragment, roomLit, roomOpen, roomOpenGlsl, roomShops, roomVertex, wallU } from '../../src/world/shopRooms';
import { openRooms, ROOM_HOURS } from '../../src/world/shopHours';
import { addShopKinds, SHOP_KIND } from '../../src/world/ultra/shopKinds';
import { loadShops, nearestHours, realHours, shopTiles, tileLine } from '../../tools/shop-room-hours';

const pois = [{ id: 1, x: 3, z: 2, k: 'pub' }, { id: 2, x: 15, z: 3, k: 'pharmacy' }, { id: 3, x: 9, z: 40, k: 'bank' }, { id: 4, x: 9, z: 1, k: 'tram_stop' }];

const shops = roomShops(pois), kindOf = (hours: number): number => ROOM_HOURS[hours].room;

describe('vnitřek výloh podle druhu podniku', () => {
  it('pole dostane druh nejbližší provozovny, bez ní obchod nebo služby', () => {
    const rooms = bayRooms(0, 0, 1, 0, 18, shops).map(kindOf);
    expect([rooms[0], rooms[rooms.length - 1]]).toEqual([ROOM.bar, ROOM.pharmacy]);
    expect(new Set(rooms).size).toBe(2);
    expect([ROOM.shop, ROOM.office]).toContain(kindOf(bayRooms(100, 100, 1, 0, 18, shops)[0]));
  });

  it('dva druhy na průčelí projdou kódem beze ztráty, u více zůstane většina', () => {
    for (const rooms of [[0], [4, 4, 4], [2, 2, 3], [1, 0, 0, 0, 0, 0, 0, 0], [3, 3, 3, 3, 3, 3, 3, 4], [15, 15, 15, 15, 15, 15, 15, 14]]) {
      expect(rooms.map((_, i) => roomAt(packRooms(rooms), i))).toEqual(rooms);
    }
    const three = [1, 1, 2, 3, 3], code = packRooms(three);
    expect(three.filter((k, i) => roomAt(code, i) === k).length).toBe(4);
  });

  it('délka podél zdi zůstane na dva centimetry a výklady Ultra ji čtou stejně', () => {
    const packed = packShopFront(18, planShopFront(18, [3, 15]));
    const make = (coded: boolean) => {
      const position = new Float32Array([0, 0, 0, 18, 0, 0, 18, 9, 0, 0, 9, 0, 30, 0, 0, 40, 0, 0, 40, 9, 0]);
      const extra = new Float32Array([0, 0, packed, 0, 18, 0, packed, 0, 18, 9, packed, 0, 0, 9, packed, 0, 0, 0, 10, 0, 10, 0, 10, 0, 10, 9, 10, 0]);
      const index = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6]);
      if (coded) expect(addShopRooms({ position, extra, index }, shops)).toBe(1);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(position, 3)).setAttribute('aFac', new THREE.BufferAttribute(extra, 4));
      g.setAttribute('aGab', new THREE.BufferAttribute(new Float32Array(28), 4)).setAttribute('aGabEnds', new THREE.BufferAttribute(new Float32Array(21), 3));
      return g.setIndex(new THREE.BufferAttribute(index, 1));
    };
    const plain = make(false), coded = make(true), f = coded.getAttribute('aFac');
    expect(f.getX(1)).toBeGreaterThan(ROOM_STEP);
    for (let i = 0; i < f.count; i++) expect(Math.abs(wallU(f.getX(i)) - plain.getAttribute('aFac').getX(i))).toBeLessThan(0.016);
    // zeď bez výlohy se nemění
    expect([4, 5, 6].map((i) => f.getX(i))).toEqual([0, 10, 10]);
    const code = Math.floor((f.getX(1) + 0.5) / ROOM_STEP);
    expect([roomAt(code, 0), roomAt(code, 7)].map(kindOf)).toEqual([ROOM.bar, ROOM.pharmacy]);
    const table = new Map([[2, { kind: SHOP_KIND.pharmacy, week: 15, sat: 15, sun: true }]]);
    for (const g of [plain, coded]) addShopKinds(g, pois, table);
    expect(Array.from(coded.getAttribute('aGab').array)).toEqual(Array.from(plain.getAttribute('aGab').array));
  });

  it('shader čte stejný krok a pět druhů', () => {
    expect(roomVertex).toContain(`/ ${ROOM_STEP}.0`);
    for (const k of [1, 2, 3, 4]) expect(roomFragment).toContain(`roomKind == ${k}u`);
  });
});

describe('otevírací doba výloh bez Ultra', () => {
  const at = (h: number, day = 0): number[] => { const m = openRooms([h, day]); return ROOM_HOURS.flatMap((_, i) => (m >> i) & 1 ? [i] : []); };
  const rooms = (list: number[]): number[] => [...new Set(list.map(kindOf))];

  it('obchod po zavření zhasne, restaurace zavírá ve 22 až 23 h, bar svítí přes půlnoc', () => {
    expect(rooms(at(17))).toEqual([ROOM.shop, ROOM.table, ROOM.bar, ROOM.pharmacy]);
    expect(rooms(at(20.5))).toEqual([ROOM.shop, ROOM.table, ROOM.bar]);
    expect(at(22.5).map((i) => ROOM_HOURS[i].days[0]![1])).toEqual([23, 25]);
    expect(rooms(at(24.5))).toEqual([ROOM.bar]);
    expect(rooms(at(12, 2))).not.toContain(ROOM.office);
    expect(at(12).length + at(17).length).toBeGreaterThan(20);
  });

  it('kód má místo pro šestnáct dob a každý druh místnosti aspoň jednu', () => {
    expect(ROOM_HOURS.length).toBe(16);
    expect(rooms(ROOM_HOURS.map((_, i) => i))).toEqual(Object.values(ROOM));
    expect(roomFragment).toContain(`uint[16](${ROOM_HOURS.map((h) => `${h.room}u`).join(', ')})`);
  });

  it('část podniků zavírá o 12 minut později, okna jednoho stejně', () => {
    const code = packRooms([0, 0]), lit = (h: number, len: number) => [0, 1].map((bay) => roomOpen(openRooms([h, 0]), code, bay, len));
    expect([lit(18.9, 6), lit(19.1, 6), lit(19.1, 6.05), lit(19.3, 6.05)]).toEqual([[true, true], [false, false], [true, true], [false, false]]);
    expect(new Set(Array.from({ length: 10 }, (_, i) => lit(19.1, 6 + i * 0.05)[0])).size).toBe(2);
    expect(roomLit).toContain('roomOpen(bi, len)');
    expect(roomOpenGlsl).toContain('(int(len * 20.0 + 0.5) + hours) & 1');
  });

  it('chodník svítí jen před otevřenými poli', () => {
    const front = { ax: 0, az: 0, bx: 18, bz: 0, nx: 0, nz: 1, start: 0, run: 18 }, list = [{ x: 3, z: 2, hours: 0 }, { x: 15, z: 3, hours: 12 }];
    const rooms = frontRooms(front, list), at20 = openRoomFronts({ ...front, rooms }, openRooms([20, 0]));
    expect([roomAt(rooms, 0), roomAt(rooms, 7)]).toEqual([0, 12]);
    expect(at20).toHaveLength(1);
    expect([at20[0].ax > 3, at20[0].bx]).toEqual([true, 18]);
    expect(openRoomFronts({ ...front, rooms }, openRooms([17, 0]))).toHaveLength(1);
    expect(openRoomFronts({ ...front, rooms }, openRooms([4, 0]))).toEqual([]);
  });

  preparedTest('data odpovídají dlaždicím a zavírací hodině z Ultra', 4, function* () {
    const table = loadShops(), lines = SHOP_HOURS as Record<string, string>;
    yield;
    const list = [...shopTiles()];
    yield;
    let all = 0, near = 0, tiles = 0, late = 0;
    const third = Math.ceil(list.length / 3);
    for (const [i, { key, pois: own }] of list.entries()) {
      if (i && i % third === 0) yield;
      const line = tileLine(own, table), known = own.filter((p) => roomShops([p]).length);
      expect(lines[key] ?? '', key).toBe(line);
      if (line) tiles++;
      known.forEach((p, i) => {
        const hours = ROOM_HOURS[parseInt(line[i], 16)], real = realHours(table.get(p.id)!)[0], used = hours.days[0];
        expect(hours.room).toBe(kindOf(roomShops([p])[0].hours));
        all++;
        if (used && real && used[1] > real[1] + 1) late++; // svítí víc než hodinu po zavření
        if (!real ? !used : used && Math.abs(real[1] - used[1]) <= 1) near++;
      });
    }
    expect(Object.keys(lines).length).toBe(tiles);
    expect(near / all).toBeGreaterThan(0.9);
    expect(late / all).toBeLessThan(0.05);
    // restaurace v Michalské má do 17 h, v 18 h nesmí svítit v žádné úrovni
    expect(ROOM_HOURS[nearestHours(ROOM.table, realHours(table.get(13049645901)!))].days[0]).toEqual([8, 17]);
  });
});
