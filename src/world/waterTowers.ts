// Tři vodárenské věže na Vltavě. Výšky a předlohy: docs/visuals/vodarenske-veze.md.
// Okna i spáry jsou neprůhledné plochy na líci zdi, bez nové textury nebo průchodu.
// TowerKit a Landmarks pečou barvy a geometrii všech úrovní do stávajících dávek.
import * as THREE from 'three';
import { TOWERS, type TowerSite } from './landmarkRules';
import type { TowerKit } from './towerModels';

const FACES = [
  { nx: 0, nz: 1 }, { nx: 1, nz: 0 }, { nx: 0, nz: -1 }, { nx: -1, nz: 0 },
] as const;
type Face = typeof FACES[number];
const DARK = '#34312c';

/**
 * Odstupy nalepených ploch od zdi po vrstvách. Krok hloubky kamery je v 380 m asi 3 cm a v 450 m přes 4 cm, vrstvy
 * po 4 cm se proto z výšky tečkovaly; 8 cm drží po celý dosah podrobného modelu.
 */
const LAYER = [0.07, 0.15, 0.23] as const;
/** jediná vrstva modelů pro dálku přes 350 m; v 1 km má krok hloubky asi 20 cm */
const FAR = 0.28;

function panels(k: TowerKit, w: number, d: number) {
  const byColor = new Map<string, number[]>();
  const onFace = (f: Face, u: number, y: number, lift: number): [number, number, number] => {
    const { nx, nz } = f, r = (nx ? w : d) / 2 + lift;
    return [nx * r + nz * u, y, nz * r - nx * u];
  };
  return {
    add(f: Face, u: number, y: number, width: number, height: number, color: string, lift: number = LAYER[0]) {
      // plocha až k nároží přesahuje o svůj odstup, aby se na rohu potkala se sousední
      const half = (f.nx ? d : w) / 2 - 0.02, ends = (x: number) => Math.abs(x) >= half ? x + Math.sign(x) * lift : x;
      const x0 = ends(u - width / 2), x1 = ends(u + width / 2), y0 = y - height / 2, y1 = y + height / 2;
      const a = onFace(f, x0, y0, lift), b = onFace(f, x1, y0, lift);
      const c = onFace(f, x1, y1, lift), e = onFace(f, x0, y1, lift);
      (byColor.get(color) ?? byColor.set(color, []).get(color)!).push(...a, ...b, ...c, ...a, ...c, ...e);
    },
    flush() {
      for (const [color, pos] of byColor) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        k.add(g, color);
      }
    },
  };
}

function addWindow(p: ReturnType<typeof panels>, f: Face, x: number, y: number, w: number, h: number, stone: string, bars = true, base = 0) {
  p.add(f, x, y, w + 0.30, h + 0.34, stone, LAYER[base]);
  p.add(f, x, y, w, h, DARK, LAYER[base + 1]);
  if (bars) {
    p.add(f, x, y, 0.055, h, '#a39982', LAYER[2]);
    p.add(f, x, y, w, 0.055, '#a39982', LAYER[2]);
  }
  p.add(f, x, y - h / 2 - 0.14, w + 0.43, 0.13, stone, LAYER[base + 1]);
}

function core(k: TowerKit, { w, d }: TowerSite, h: number, stone: string) {
  k.box(0, 0, w, d, -k.under, h, stone);
  // Jen obvod trupu u země. Římsy ani střechy sousedů se nepromítají do pěší kolize.
  k.wall([-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], h);
}

/** vrchol zdiva Šítkovské věže je o 0,42 m vychýlený k JV (v rámci památky); výška koruny zdiva */
export const SITKOV = { top: 35, rows: [6.8, 10.1, 13.7, 16.9, 20.5, 23.9, 27.5, 31], bands: [5.6, 12.3, 19.1, 26] } as const;
export const sitkovLean = (a: number): [number, number] => { const v = 0.42 / SITKOV.top * Math.SQRT1_2; return [v * (Math.cos(a) + Math.sin(a)), v * (Math.cos(a) - Math.sin(a))]; };

function sitkov(k: TowerKit, site: TowerSite) {
  const { w, d, a } = site;
  const stone = '#8a7660', trim = '#a8967c', joint = '#6d5e4c', copper = '#475a53', patina = '#6d9c88';
  // Trup až od hladiny: vychýlení roste od y = 0 a hranol začínající pod vodou by překryl spáry a kvádry.
  k.box(0, 0, w, d, 0, 35, stone);
  k.wall([-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], 35);
  k.box(0, 0, w + 0.10, d + 0.10, -k.under, 2.4, '#8f8a76');
  for (const y of k.lod === 2 ? [] : SITKOV.bands) k.box(0, 0, w + 0.24, d + 0.24, y, y + 0.17, stone);
  k.box(0, 0, w + 0.5, d + 0.5, 34.3, 34.8, '#4a453c');
  k.box(0, 0, w + 1.5, d + 1.5, 34.75, 35.2, copper, 0.3);
  // Osmiboká báň podle fotografií: nízká stříška, krček, nejširší místo asi 5 m nad římsou
  // a prohnutý přechod do dlouhé špice s makovicí a praporkem. Boky báně jsou souběžné se zdmi.
  const onion: [number, number][] = k.lod === 0
    ? [[5.9, 35.18], [4.5, 36.1], [4.1, 36.9], [5.05, 38.9], [5.25, 40.3], [4.75, 41.9], [3.3, 43.1], [1.45, 44]]
    : [[5.9, 35.18], [4.1, 36.7], [5.25, 40], [4.6, 42.1], [1.45, 44]];
  k.lathe(onion, 8, copper);
  k.lathe(k.lod === 0 ? [[1.47, 43.98], [0.72, 45], [0.3, 46.6], [0.14, 49]] : [[1.47, 43.98], [0.45, 45.8], [0.14, 49]],
    k.lod === 0 ? 8 : 4, patina);
  if (k.lod === 0) {
    k.lathe([[0, 48.9], [0.33, 49.15], [0.33, 49.4], [0, 49.65]], 8, patina);
    k.box(0.55, 0, 1, 0.05, 50.4, 51, '#8f8252');
  }
  k.spire(0, 0, 0.07, 4, 49, 51.5, '#5c5648', 0.3);
  if (k.lod < 2) {
    const p = panels(k, w, d);
    for (const f of FACES) {
      const span = f.nx ? d : w;
      if (k.lod === 0) {
        // Pískovcové kvádry: tmavší spáry, nepravidelně posunuté, a střídání tří odstínů kamene.
        for (let row = 0; row < 26; row++) {
          const y = 2.6 + row * 1.22;
          p.add(f, 0, y, span, 0.05, joint);
          const start = -span / 2 + 0.6 + ((row * 7) % 9) * 0.22;
          let i = 0;
          for (let x = start; x + 2.4 < span / 2; x += 2.4, i++) {
            const tone = (row * 5 + i * 3 + f.nz + 2 * f.nx + 3) % 4;
            if (tone < 2) p.add(f, x + 1.2, y + 0.61, 2.36, 1.17, tone ? '#937f66' : '#806d58');
          }
        }
      }
      for (const y of SITKOV.rows) {
        if (k.lod === 0) p.add(f, 0, y + 0.15, 1.25, 1.6, trim, LAYER[1]);
        p.add(f, 0, y, 0.75, 0.95, DARK, k.lod === 0 ? LAYER[2] : FAR);
      }
    }
    p.flush();
  }

  // pod patou zůstává původní půdorys
  const [sx, sz] = sitkovLean(a);
  for (const obj of k.group.children) {
    const g = (obj as THREE.Mesh).geometry, p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = THREE.MathUtils.clamp(p.getY(i), 0, 35);
      p.setX(i, p.getX(i) + sx * y);
      p.setZ(i, p.getZ(i) + sz * y);
    }
    g.computeVertexNormals();
  }
}

/** ciferník pro dálku: obruba, plocha a ručičky vedle sebe v jedné rovině, vrstvy nad sebou by z dálky blikaly */
function farClock(k: TowerKit, f: Face, dist: number) {
  const ring = (radius: number) => Array.from({ length: 8 }, (_, i) => {
    const t = (i + 0.5) * Math.PI / 4;
    return new THREE.Vector2(Math.cos(t) * radius, Math.sin(t) * radius);
  });
  const hands = [[-0.75, -0.08], [0.08, -0.08], [0.08, 0.95], [-0.08, 0.95], [-0.08, 0.08], [-0.75, 0.08]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const part = (outline: THREE.Vector2[], hole: THREE.Vector2[] | null, color: string) => {
    const shape = new THREE.Shape(outline);
    if (hole) shape.holes.push(new THREE.Path(hole));
    k.add(new THREE.ShapeGeometry(shape).toNonIndexed()
      .rotateY(Math.atan2(f.nx, f.nz)).translate(f.nx * dist, 36, f.nz * dist), color);
  };
  part(ring(1.45), ring(1.27), '#615847');
  part(ring(1.27), hands, '#e3ded0');
  part(hands, null, DARK);
}

function oldTown(k: TowerKit, site: TowerSite) {
  const { w, d } = site;
  // Střecha je zelená měděnka, zdivo světle béžové (podle fotografií v docs/visuals/vodarenske-veze.md).
  const plaster = '#dfd4bd', trim = '#d4c5a8', patina = '#5f8f7d';
  core(k, site, 34.1, plaster);
  k.box(0, 0, w, d, 34.1, 39, trim);
  k.box(0, 0, w + 0.25, d + 0.25, 33.9, 34.2, '#b29f81');
  k.box(0, 0, w + 0.79, d + 0.79, 38.6, 39.12, '#9f8d72');
  // Nízký rozevřený lem přechází do vysokého osmibokého jehlance se čtyřmi věžičkami.
  k.hipRoof(0, 0, w + 0.83, d + 0.83, 0, 39.10, 43.0, patina);
  k.prism(0, 0, 2.55, 8, 39.25, 43.0, patina, 1.55, 0.3);
  k.spire(0, 0, 1.55, 8, 43.0, 52.15, patina, 0.3);
  k.spire(0, 0, 0.18, 4, 51.9, 53, '#b7a063', 0.3);
  for (const x of [-1.77, 1.77]) for (const z of [-1.77, 1.77]) {
    const n = k.lod === 0 ? 6 : 4;
    k.prism(x, z, 0.43, n, 41.9, 43.1, patina, 0.78, 0.3);
    k.prism(x, z, 0.78, n, 43.1, 44.65, '#4a5852', 0.73, 0.3);
    k.spire(x, z, 0.85, n, 44.65, 48, patina, 0.3);
  }
  if (k.lod < 2) {
    const p = panels(k, w, d);
    for (const f of FACES) {
      if (k.lod === 0) {
        const span = f.nx ? d : w;
        for (let y = 1.3; y < 33.8; y += 0.99) p.add(f, 0, y, span, 0.035, '#cbbca0');
        for (const u of [-2.7, 2.7]) p.add(f, u, 36.4, 0.34, 3.8, '#e5dbc3');
        for (const u of [-1.7, 0, 1.7]) {
          p.add(f, u, 38, 0.64, 0.72, '#dbcda9');
          p.add(f, u, 38, 0.35, 0.45, '#baa785', LAYER[1]);
        }
      }
      // Hodinový ciferník jako součást fasády; tenké ručky nejsou animované.
      const clock = (r: number, lift: number, col: string) => {
        const dist = (f.nx ? w : d) / 2 + lift;
        const g = new THREE.CircleGeometry(r, 20)
          .rotateY(Math.atan2(f.nx, f.nz)).translate(f.nx * dist, 36, f.nz * dist);
        k.add(g, col);
      };
      if (k.lod === 1) farClock(k, f, (f.nx ? w : d) / 2 + FAR);
      else {
        clock(1.43, LAYER[0], '#615847');
        clock(1.30, LAYER[1], '#e3ded0');
        // Čtyři hlavní značky a dvě ručky stačí na čitelný kontrast ciferníku bez textury.
        for (const [u, y] of [[0, 34.90], [0, 37.10], [-1.10, 36], [1.10, 36]]) p.add(f, u, y, 0.15, 0.15, DARK, LAYER[2]);
        p.add(f, 0, 36.42, 0.09, 0.84, DARK, LAYER[2]);
        p.add(f, -0.34, 36, 0.75, 0.10, DARK, LAYER[2]);
      }
      for (const y of [4.5, 9.7, 15.9, 21.9, 27.8, 32.4]) {
        if (k.lod === 0) addWindow(p, f, 0, y, 0.68, 1.39, '#cec0a6', false, 1);
        else p.add(f, 0, y, 0.68, 1.39, DARK, FAR);
      }
    }
    p.flush();
  }
}

function petrzilka(k: TowerKit, site: TowerSite) {
  const { w, d } = site;
  const white = '#d9d6c9', stone = '#817d70', tile = '#8f4735';
  core(k, site, 24.7, white);
  k.box(0, 0, w + 0.29, d + 0.29, 13.6, 13.88, '#d3cbbb');
  k.box(0, 0, w + 0.40, d + 0.40, 24.1, 24.7, '#aa9e89');
  k.hipRoof(0, 0, w + 0.67, d + 0.67, 0, 24.68, 33.25, tile);
  k.spire(0, 0, 0.12, 4, 33.15, 34, '#74664c');
  if (k.lod < 2) {
    const p = panels(k, w, d);
    for (const f of FACES) {
      const span = f.nx ? d : w;
      if (k.lod === 0) for (let i = 0; i < 10; i++) {
        const width = i % 2 ? 0.65 : 1.04;
        for (const s of [-1, 1]) p.add(f, s * (span - width) / 2, 1.0 + i * 1.27, width, 0.69, stone);
      }
      for (const y of [3.3, 7.4, 11.6, 16.1, 20.25]) {
        if (k.lod === 0) addWindow(p, f, 0, y, 0.96, 1.67, stone);
        else p.add(f, 0, y, 0.96, 1.67, DARK, FAR);
      }
      // Malé vikýře těsně nad okapem, při pohledu z dálky mizí v jehlanci.
      const r = (f.nx ? w : d) / 2 - 0.58, x = f.nx * r, z = f.nz * r;
      k.box(x, z, 1.46, 1.46, 25.0, 26.65, tile);
      k.hipRoof(x, z, 1.66, 1.66, 0, 26.64, 27.6, tile);
      // líc vikýře je 0,15 m před zdí, sklo 9 cm před ním, z dálky 28 cm
      p.add(f, 0, 25.91, 0.85, 1.05, DARK, k.lod === 0 ? 0.24 : 0.15 + FAR);
    }
    p.flush();
  }
}

export const WATER_TOWER_MODELS: Readonly<Record<string, (k: TowerKit) => void>> = Object.fromEntries(
  Object.entries({ sitkovWater: sitkov, oldTownWater: oldTown, petrzilkaWater: petrzilka })
    .map(([key, build]) => {
      const site = TOWERS.find((t) => t.key === key)!;
      return [key, (k: TowerKit) => build(k, site)];
    }),
);
