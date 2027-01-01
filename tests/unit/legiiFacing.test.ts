import { describe, expect, it } from 'vitest';
import { Color, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { deckFrame } from '../../src/world/bridgeEdges';
import { strip } from '../../src/world/Bridges';
import { archAt } from '../../src/world/charlesLayout';
import { LEGII_PARAPET, legiiFacing, legiiParapet, legiiPierOutline } from '../../src/world/legiiFacing';
import { BRIDGE_PATTERN, PALACKEHO_STONE } from '../../src/world/palackehoModel';

const hw = 8.35, half = 2.28;
const deck = { ax: 10, az: 20, hw, ...deckFrame(10, 20, 100, 65), breaks: [0, 60, 102], height: (s: number) => 10 + s * 0.01 };
const at = (s: number, o: number, y: number) =>
  new Vector3(deck.ax + s * deck.ux + o * deck.uz, y, deck.az + s * deck.uz - o * deck.ux);

const facing = legiiFacing(deck, strip);
facing.vault(Array.from({ length: 13 }, (_, i) => ({ s: 20 + i * 2.5, ...archAt(20, 50, 7, 3, 20 + i * 2.5) })));
facing.cornice(0, deck.length);
facing.bay(60, half);

/** nejbližší plocha viditelná zvenku na dané straně */
function seen(s: number, y: number, side: number) {
  const meshes = facing.pieces.map(p => Object.assign(new Mesh(p.geo, new MeshBasicMaterial()), { userData: p }));
  const from = at(s, side * 20, y), to = at(s, 0, y);
  const hit = new Raycaster(from, to.sub(from).normalize()).intersectObjects(meshes)[0];
  if (!hit) return null;
  const piece = hit.object.userData as (typeof facing.pieces)[number];
  const green = piece.geo.userData.ownColor ? piece.geo.attributes.color.getY(hit.face!.a) : null;
  return { color: piece.color, green, offset: 20 - hit.distance };
}

describe('líc mostu Legií', () => {
  it('ukazuje ven věnec, pískovec, konzoly i arkýř na obou stranách', () => {
    for (const side of [-1, 1]) {
      expect(seen(35, 7.4, side)?.green).toBeCloseTo(BRIDGE_PATTERN.banded, 6);
      expect(seen(23, 8.5, side)?.color).toBe(PALACKEHO_STONE.sandstone);
      expect(seen(35, deck.height(35) - 0.45, side)?.green).toBeCloseTo(BRIDGE_PATTERN.console, 6);
      const bay = seen(60, deck.height(60) + 0.5, side)!;
      expect(bay.green).toBeGreaterThanOrEqual(BRIDGE_PATTERN.bay);
      expect(bay.offset).toBeGreaterThan(hw + 1.3);
    }
  });

  it('věnec nepřesáhne podhled římsy ani konce klenby', () => {
    const rings = facing.pieces.filter(p => p.geo.userData.ownColor && Math.abs(p.geo.attributes.color.getY(0) - BRIDGE_PATTERN.banded) < 1e-6);
    expect(rings).toHaveLength(2);
    for (const { geo } of rings) for (let i = 0; i < geo.attributes.position.count; i++) {
      const p = new Vector3().fromBufferAttribute(geo.attributes.position, i);
      const s = (p.x - deck.ax) * deck.ux + (p.z - deck.az) * deck.uz;
      expect(s).toBeGreaterThan(19.99);
      expect(s).toBeLessThan(50.01);
      expect(p.y).toBeLessThan(deck.height(s) - 0.6);
    }
  });

  it('římsa je po úsecích, aby ji každá oblast mostu mohla vynechat zvlášť', () => {
    // Lom mostovky je v 60 m: žádný díl nesmí vést přes něj, jinak roste obal celé oblasti.
    for (const { geo } of facing.pieces) {
      const s = Array.from({ length: geo.attributes.position.count }, (_, i) => (geo.attributes.position.getX(i) - deck.ax) * deck.ux + (geo.attributes.position.getZ(i) - deck.az) * deck.uz);
      expect(Math.max(...s) - Math.min(...s)).toBeLessThan(60.01);
    }
  });

  it('pod rozšířený severní chodník klesne jen východní konec římsy', () => {
    const cornice = legiiFacing(deck, strip);
    cornice.cornice(0, deck.length);
    const meshes = cornice.pieces.map(({ geo }) => new Mesh(geo, new MeshBasicMaterial()));
    const lip = (s: number, side: number) => {
      const from = at(s, side * (hw + 0.1), deck.height(s) + 1);
      return new Raycaster(from, new Vector3(0, -1, 0)).intersectObjects(meshes)[0]?.point.y;
    };

    const east = deck.length - 0.1;
    expect(lip(east, 1)).toBeCloseTo(deck.height(east) - 0.075, 2);
    expect(lip(east, -1)).toBeCloseTo(deck.height(east) + 0.04, 4);
    expect(lip(40, 1)).toBeCloseTo(deck.height(40) + 0.04, 4);
  });

  it('zhlaví je uzavřený souměrný půdorys přes celou šířku mostu', () => {
    const o = legiiPierOutline(half, hw);
    expect(Math.max(...o.map(([, b]) => b))).toBeCloseTo(hw + 1.4, 6);
    expect(Math.min(...o.map(([, b]) => b))).toBeCloseTo(-hw - 1.4, 6);
    const area = o.reduce((sum, [a, b], i) => { const [c, e] = o[(i + 1) % o.length]; return sum + a * e - c * b; }, 0) / 2;
    expect(area).toBeGreaterThan(4 * half * hw);
  });

  it('zábradlí má korunu ve výšce kolize a kuželky z obou stran', () => {
    const { ax, az, ux, uz } = deck;
    const geos = legiiParapet({ ax, az, bx: ax + ux * 10, bz: az + uz * 10, ha: 5, hb: 6, hw }, hw - 0.25, strip);
    expect(geos.reduce((n, g) => n + g.index!.count / 3, 0)).toBe(10);
    const greens = geos.map(g => g.attributes.color.getY(0));
    expect(greens.filter(g => Math.abs(g - BRIDGE_PATTERN.baluster) < 1e-6)).toHaveLength(2);
    expect(greens.some(g => Math.abs(g - new Color('#6d665b').g) < 1e-6)).toBe(true);
    expect(geos[0].attributes.position.getY(0)).toBeCloseTo(5 + LEGII_PARAPET, 5);
    for (const [i, side] of [[2, -1], [4, 1]]) {
      const n = new Vector3().fromBufferAttribute(geos[i].attributes.normal, 0);
      expect(n.dot(new Vector3(uz * side, 0, -ux * side))).toBeCloseTo(1, 6);
    }
  });
});
