// Výklady Ultra: druh a otevírací doba z OSM, uložení do atributů a stejné tabulky v nástroji i ve hře.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { packShopFront, planShopFront } from '../../src/world/shopFrontPlan';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { facadeGlsl } from '../../src/world/ultra/facadeShader';
import { addShopKinds, bayShops, frontShops, openFronts, OPENS, packBays, readShops, shopLooks, SHOP_KIND, shopClock, shopOpen, shopVertex, unpackShop, USUAL, usual, type ShopFile } from '../../src/world/ultra/shopKinds';
// @ts-expect-error nástroj v čistém JS
import { closing, shopCode, USUAL as TOOL_USUAL } from '../../tools/shop-kinds.mjs';
import { groceryStatus } from '../../src/activities/groceryHours';
import type { GroceriesData } from '../../src/data/groceries';
import { openRooms, ROOM_HOURS, shopNow } from '../../src/world/shopHours';

const file = JSON.parse(readFileSync('public/data/ultra/shops.json', 'utf8')) as ShopFile;

describe('výklady podle druhu provozovny', () => {
  it('čte běžné zápisy otevírací doby a neznámé odmítne', () => {
    expect(closing('Mo-Su 08:00-20:00')).toEqual([8, 8, 8]);
    expect(closing('Mo-Fr 09:00-18:30; Sa 09:00-13:00')).toEqual([7, 1, 0]);
    expect(closing('Mo-Fr 07:00-21:00, Sa,Su 08:00-20:00')).toEqual([9, 8, 8]);
    expect(closing('Mo-Th 16:00-01:00; Fr,Sa 16:00-03:00; Su off')).toEqual([13, 14, 0]);
    expect(closing('Mo-Fr 09:00-12:00,13:00-17:00')).toEqual([5, 0, 0]);
    expect(closing('24/7')).toEqual([15, 15, 15]);
    expect(closing('"by appointment"')).toBeNull();
    expect(closing('sunrise-sunset')).toBeNull();
  });

  it('tabulky nástroje a hry jsou stejné a data pokrývají všechny druhy', () => {
    expect(TOOL_USUAL).toEqual(USUAL);
    expect(file.ids.length).toBe(file.codes.length);
    const table = readShops(file);
    expect(table.size).toBe(file.ids.length);
    expect(new Set([...table.values()].map((s) => s.kind)).size).toBe(16);
    expect(unpackShop(shopCode({ shop: 'florist', opening_hours: 'Mo-Sa 09:00-19:00' }))).toEqual({ kind: SHOP_KIND.flowers, week: 7, sat: 7, sun: false });
  });

  it('po půlnoci platí ještě předchozí den a zavřeno je i v neděli', () => {
    // 8. 11. 2026 je neděle
    const clock = (h: number, wd: number) => shopClock(h, { y: 2026, m: 11, d: 8 + wd, wd });
    expect(clock(1.5, 6)).toEqual([25.5, 0]);
    expect(clock(1.5, 0)).toEqual([25.5, 1]);
    const bar = { kind: SHOP_KIND.bar, week: 13, sat: 14, sun: false }, at = (h: number, wd: number) => shopOpen(bar, clock(h, wd));
    expect([at(12, 3), at(22, 3), at(0.5, 4), at(1.5, 4), at(1.5, 0), at(20, 0)]).toEqual([false, true, true, false, true, false]);
    expect(shopOpen(usual(SHOP_KIND.empty), [14, 0])).toBe(false);
  });

  it('svátek je jako neděle, i po půlnoci z něj', () => {
    const dec = (h: number, d: number) => shopClock(h, { y: 2026, m: 12, d, wd: (d + 1) % 7 });
    expect([23, 24, 25, 26, 28].map((d) => dec(12, d)[1])).toEqual([0, 2, 2, 2, 0]);
    expect([dec(1.5, 24), dec(1.5, 25), shopClock(1.5, { y: 2027, m: 1, d: 2, wd: 6 })]).toEqual([[25.5, 0], [25.5, 2], [25.5, 2]]);
  });

  it('velké prodejny zhasnou v den zákazu prodeje, večerky ne', () => {
    const now = (h: number, m: number, d: number) => shopNow(h, { y: 2026, m, d, wd: new Date(Date.UTC(2026, m - 1, d)).getUTCDay() });
    const big = { kind: SHOP_KIND.food, week: 9, sat: 9, sun: true, ban: true } as const, small = { ...big, ban: undefined };
    const open = (h: number, m: number, d: number) => [shopOpen(big, now(h, m, d)), shopOpen(small, now(h, m, d))];
    expect([open(11, 12, 24), open(13, 12, 24), open(13, 12, 25), open(13, 12, 27), open(13, 11, 17)])
      .toEqual([[true, true], [false, true], [false, true], [true, true], [true, true]]);
    const lit = (h: number, m: number, d: number) => openRooms(now(h, m, d)) & 0xffff, supermarket = 1 << ROOM_HOURS.findIndex((r) => r.ban);
    expect([lit(11, 12, 24) & supermarket, lit(13, 12, 24) & supermarket, lit(13, 12, 25) & supermarket, lit(13, 12, 27) & supermarket]).toEqual([supermarket, 0, 0, supermarket]);
    expect(facadeGlsl.common).toContain('if (uShopNow.y > 3.5 && gLook == 3 && (gShop == 1 || gShop == 2)) gShopOpen = false;');
    // rozestavění 3 mají u těchto druhů jen prodejny se zákazem
    const table = readShops(file), { pois } = decodeTile(readFileSync('public/data/world/t_0_0.bin'));
    for (const s of shopLooks(pois, table).values()) if (s.kind === SHOP_KIND.food || s.kind === SHOP_KIND.clothes) expect(s.look === 3).toBe(!!s.ban);
  });

  it('výlohy a dveře potravin mají stejný zákaz i zavírací hodinu', () => {
    const table = readShops(file), { hours, shops } = JSON.parse(readFileSync('public/data/groceries.json', 'utf8')) as GroceriesData;
    const day = { y: 2026, m: 6, d: 17, wd: 3 };
    let read = 0, near = 0;
    for (const [id, , , kind, h] of shops) {
      const s = table.get(id)!;
      expect(!!s.ban, String(id)).toBe(kind === 1);
      const { status } = groceryStatus({ hours: hours[h] ?? null, holidayBan: kind === 1 }, day, 12.5 * 3600);
      if (!status.open || status.closesAt === null || s.week === 15) continue;
      read++;
      if (Math.abs((status.closesAt - Date.UTC(2026, 5, 17) / 1000) / 3600 - 12 - s.week) < 1) near++;
    }
    expect(read).toBeGreaterThan(800);
    expect(near / read).toBeGreaterThan(0.98);
  });

  it('pole dostane nejbližší provozovnu a druhy projdou atributy beze ztráty', () => {
    const pois = [{ id: 1, x: 3, z: 2, k: 'pub' }, { id: 2, x: 15, z: 3, k: 'shop' }, { id: 3, x: 9, z: 40, k: 'bank' }];
    const table = new Map([[2, { kind: SHOP_KIND.books, week: 15, sat: 15, sun: true }]]);
    const bays = bayShops(0, 0, 1, 0, 18, pois, table).map((s) => s.kind);
    expect([bays[0], bays[bays.length - 1]]).toEqual([SHOP_KIND.bar, SHOP_KIND.books]);
    expect(new Set(bays).size).toBe(2);

    const packed = packShopFront(18, planShopFront(18, [3, 15])), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 18, 0, 0, 18, 9, 0, 0, 9, 0], 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute([0, 0, packed, 0, 18, 0, packed, 0, 18, 9, packed, 0, 0, 9, packed, 0], 4));
    g.setAttribute('aGab', new THREE.Float32BufferAttribute(new Float32Array(16), 4));
    g.setAttribute('aGabEnds', new THREE.Float32BufferAttribute(new Float32Array([42, 0, 0, 42, 0, 0, 42, 0, 0, 42, 0, 0]), 3)); // los domu 42
    g.setIndex([0, 1, 2, 0, 2, 3]);
    expect(addShopKinds(g, pois, table)).toBe(1);
    const a = g.getAttribute('aGab'), e = g.getAttribute('aGabEnds'), n = bays.length;
    // totéž rozbalení jako ve vertex shaderu
    const kinds = (a.getX(2) % 65536) + (a.getY(2) % 65536) * 65536, week = e.getX(2) + (e.getZ(2) % 256) * 2 ** 24, sun = Math.floor(e.getZ(2) / 65536);
    expect(Array.from({ length: n }, (_, i) => Math.floor(kinds / 16 ** i) % 16)).toEqual(bays);
    expect(Math.floor(week / 16 ** (n - 1)) % 16).toBe(15);
    expect((sun >> (n - 1)) & 1).toBe(1);
    // celá čísla do 24 bitů se do Float32 vejdou přesně, shader je proto jen převede
    for (const v of packBays(Array.from({ length: 8 }, () => ({ kind: 15, week: 15, sat: 15, sun: true })))) expect(Math.fround(v)).toBe(v);
    expect(shopVertex).toContain('uvec3(aGabEnds)');
    expect(shopVertex).toContain('uvec2(aGab.xy)');
    expect(shopVertex).not.toContain('+ 0.5');
    // los domu uhne hodinám do aGab.z a opakované volání ho nezmění; interpolované hodiny by fragment shader četl pokaždé jinak
    expect(addShopKinds(g, pois, table)).toBe(1);
    expect([0, 1, 2, 3].map((i) => [a.getZ(i), a.getW(i)])).toEqual(Array(4).fill([43, 0]));
    expect(shopVertex).toContain('vGabEnds = vec3(max(aGab.z - 1.0, 0.0), 0.0, 0.0)');
  });

  it('osm polí s nejvyššími hodnotami i s různými druhy projde balením přesně', () => {
    // totéž rozbalení jako shopVertex a uShopAt
    const unpack = (v: readonly number[]) => {
      const [x, y, e0, e1, e2] = v.map((n) => { const f = Math.fround(n); expect(f).toBe(n); return f; });
      const kinds = ((x & 65535) | (y << 16)) >>> 0, week = (e0 | ((e2 & 255) << 24)) >>> 0, sat = (e1 | (((e2 >> 8) & 255) << 24)) >>> 0, w = ((e2 >> 16) | ((x >> 16) << 8) | ((y >> 16) << 16)) >>> 0;
      return Array.from({ length: 8 }, (_, i) => ({ kind: (kinds >>> (4 * i)) & 15, week: (week >>> (4 * i)) & 15, sat: (sat >>> (4 * i)) & 15, sun: ((w >>> i) & 1) === 1, look: (w >>> (8 + 2 * i)) & 3 }));
    };
    const top = Array.from({ length: 8 }, () => ({ kind: 15, week: 15, sat: 15, sun: true, look: 3 }));
    const odd = Array.from({ length: 8 }, (_, i) => ({ kind: (i * 5 + 1) & 15, week: 15 - i, sat: i, sun: i % 3 === 0, look: 3 - (i & 3) }));
    for (const shops of [top, odd]) expect(unpack(packBays(shops))).toEqual(shops);
  });

  it('pivnice se liší od baru a sousedé stejného druhu mají různé rozestavění', () => {
    const row = (k: string) => Array.from({ length: 6 }, (_, i) => ({ id: 40 + i * 4, x: i * 8, z: 0, k }));
    for (const [k, looks] of [['cafe', [0, 1, 2, 3]], ['restaurant', [0, 1, 2, 3]], ['shop', [0, 1, 2, 3]], ['bar', [0, 1]], ['pub', [2, 3]]] as const) {
      const pois = row(k), got = shopLooks(pois, new Map()), list = pois.map((p) => got.get(p)!.look!);
      for (const [i, l] of list.entries()) { expect(looks).toContain(l); if (i) expect(l, k).not.toBe(list[i - 1]); }
      if (looks.length > 2) expect(new Set(list).size).toBeGreaterThan(2);
      expect([...shopLooks(row(k), new Map()).values()].map((s) => s.look)).toEqual(list);
    }
  });

  it('v centru nemá nejbližší provozovna téhož druhu skoro nikdy stejné rozestavění', () => {
    const table = readShops(file);
    let pairs = 0, same = 0;
    for (const name of ['0_0', '-1_0', '0_-1', '0_1', '1_1']) {
      const { pois } = decodeTile(readFileSync(`public/data/world/t_${name}.bin`)), looks = shopLooks(pois, table), list = [...looks];
      for (const [p, s] of list) {
        let best = 25 * 25, near = null as typeof s | null;
        for (const [q, o] of list) if (q !== p && o.kind === s.kind && (s.kind !== SHOP_KIND.bar || p.k === q.k)) { const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2; if (d < best) { best = d; near = o; } }
        if (near) { pairs++; if (near.look === s.look) same++; }
      }
    }
    expect(pairs).toBeGreaterThan(200);
    expect(same / pairs).toBeLessThan(0.03);
  });

  it('uvnitř i na chodníku se zhasíná ve stejnou dobu, nejvýš 18 minut po zavírací hodině', () => {
    for (let kind = 0; kind < 16; kind++) for (let week = 1; week < 15; week++) {
      const s = { kind, week, sat: 0, sun: false }, late = 0.1 * ((kind * 5 + week) & 3);
      if (kind !== SHOP_KIND.empty) expect(shopOpen(s, [12 + week + late - 0.05, 0])).toBe(12 + week + late - 0.05 >= OPENS[kind] - late);
      expect(shopOpen(s, [12 + week + late + 0.05, 0])).toBe(false);
    }
    expect(facadeGlsl.common).toContain('float late = 0.1 * float((uint(gShop) * 5u + code) & 3u);');
  });

  it('na chodník svítí jen úseky, kde je otevřeno', () => {
    const front = { ax: 0, az: 0, bx: 16, bz: 0, nx: 0, nz: 1 }, late = { kind: SHOP_KIND.bar, week: 14, sat: 14, sun: true }, shop = usual(SHOP_KIND.general);
    const at = (h: number) => openFronts(front, [shop, late, late, shop], [h, 0]).map((f) => [f.ax, f.bx]);
    expect(at(17)).toEqual([[0, 16]]);
    expect(at(20)).toEqual([[4, 12]]);
    expect(at(27)).toEqual([]);
    expect(at(10)).toEqual([[0, 4], [12, 16]]);
  });

  it('zalomené průčelí: záře na chodníku končí u stejného pole jako výklad', () => {
    // dvě hrany jednoho průčelí, druhá mírně uhýbá; obchod má v osm večer zavřeno, bar otevřeno
    const run = 24.3, first = 9.7, turn = 0.03, c = Math.cos(turn), s = Math.sin(turn), rest = run - first;
    const fronts = [{ ax: 0, az: 0, bx: first, bz: 0, nx: 0, nz: 1, start: 0, run }, { ax: first, az: 0, bx: first + c * rest, bz: s * rest, nx: -s, nz: c, start: first, run }];
    const pois = [{ id: 1, x: 5, z: -2, k: 'shop' }, { id: 2, x: 19, z: -2, k: 'bar' }], table = new Map(), now = [20, 0] as const;
    const wall = [bayShops(0, 0, 1, 0, 24.3, pois, table), bayShops(first - c * first, -s * first, c, s, 24.3, pois, table)];
    fronts.forEach((f, e) => {
      const shops = frontShops(f, pois, table), lit = openFronts(f, shops, now), bay = run / shops.length;
      expect(shops.map((q) => q.kind)).toEqual(wall[e].map((q) => q.kind));
      const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
      for (let u = 0.05; u < len; u += 0.31) {
        const x = f.ax + (f.bx - f.ax) * u / len, open = shopOpen(wall[e][Math.min(shops.length - 1, Math.floor((f.start + u) / bay))], now);
        expect(lit.some((q) => x >= q.ax - 1e-6 && x <= q.bx + 1e-6), `${e} ${u}`).toBe(open);
      }
    });
    expect(openFronts(fronts[1], frontShops(fronts[1], pois, table), now).length).toBe(1);
  });
});
