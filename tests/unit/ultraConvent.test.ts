import { existsSync, readFileSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { buildAnezskyConvent } from '../../src/interiors/anezskyConvent';
import { CHURCH, conventChurch, conventCourt, conventMaterial } from '../../src/interiors/conventSimple';
import { vcMaterial } from '../../src/attractions/common';
import { surfaceUniforms } from '../../src/world/surfaceWeather';
import type { BuiltInterior } from '../../src/interiors/Interiors';
import { cs, en } from '../../src/i18n/dict';
import { labelKeys, wrapText } from '../../src/interiors/ultra/conventLabels';
import { SCULPTURES, sculptures } from '../../src/interiors/ultra/conventPanels';
import { CONVENT_PARTS, conventSeen } from '../../src/interiors/ultra/conventView';
import { CONVENT_DAY, conventPanes, conventShafts, conventShell, noteSpots } from '../../src/interiors/ultra/roomConvent';
import { BARK, BUSHES, fallenPetals, TWIG_SHADE, YARD_SUN } from '../../src/interiors/ultra/courtGarden';
import { PETAL_FAR, PETAL_SUN, BLOOM, CELL, COLS, drawLeafAtlas, FLOWER, flowerEdge, LEAF_SPAN, leafHalf, leafMaterial, ROWS, SPRAY } from '../../src/interiors/ultra/courtLeaves';
import { PAIR, ROSE } from '../../src/interiors/ultra/courtWalls';
import { roomObjectMaterial } from '../../src/interiors/ultra/roomMaterial';
import { buildRoom, type RoomKit } from '../../src/interiors/ultra/ultraRoom';
import { UltraRooms } from '../../src/interiors/ultra/ultraRooms';
import { ultraMode } from '../../src/render/ultraMode';
import { UltraBuilder } from '../../src/city/ultra/ultraBuilder';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

const context = new Proxy({}, { get: (_t, key) => String(key).endsWith('Gradient') ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
beforeEach(() => { vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) }); });
afterEach(() => { vi.unstubAllGlobals(); });
const build = async () => await buildAnezskyConvent({ hud: { notify() {} } } as never)('', async () => {}) as BuiltInterior;

it('Anežský klášter v Ultra: platná geometrie, do výšky hráče jen na kolizích běžné podoby', async () => {
  const built = await build(), info = built.ultra!, r = buildRoom('convent', info), wrong: string[] = [];
  const boxes = (built.collision as unknown as { boxes: { x0: number; x1: number; z0: number; z1: number }[] }).boxes;
  let triangles = 0;
  for (const b of [r.shell, r.solid, r.glass, r.lamps, r.pictures!]) {
    triangles += b.triangles;
    let finite = true;
    for (const v of b.pos) finite &&= Number.isFinite(v); for (const v of b.nor) finite &&= Number.isFinite(v);
    expect(finite).toBe(true);
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
      if (Math.abs(x) > info.W / 2 || Math.abs(z) > info.D / 2 || y < -0.1 || y > info.H + 0.1) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      // vrata stojí v líci zdi, do dvora se nedá vejít, u zdí smí být sokly, konzoly a desky na šířku lokte
      if (y < 0.05 || y > 1.9 || (Math.abs(x) < 6 && Math.abs(z) < 6) || (Math.abs(x) < 1.95 && z > 18.2)) continue;
      if (!boxes.some((q) => x > q.x0 - 0.34 && x < q.x1 + 0.34 && z > q.z0 - 0.34 && z < q.z1 + 0.34)) wrong.push(`průchod ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
    }
  }
  expect([...new Set(wrong)].slice(0, 20)).toEqual([]);
  expect(triangles).toBeLessThan(280_000);
  expect(r.lights.length).toBeLessThanOrEqual(10);
});

it('rajský dvůr v běžné podobě: líce zdí, střecha a strom jsou uvnitř dvora, nic nezakrývá okna, nejvýš 3 tisíce trojúhelníků', () => {
  const inWindow = (u: number, y: number) => y > 1.2 && y < 4 && [-4, 0, 4].some((c) => Math.abs(u - c) < 1.3);
  for (const day of [15, 121, 165, 314, 344]) {
    let triangles = 0;
    for (const g of conventCourt(day)) {
      const p = g.getAttribute('position'); triangles += p.count / 3;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        expect(Number.isFinite(x + y + z) && y > -0.05 && y < 12).toBe(true);
        if (y < 7.8) expect(Math.abs(x) < 6.03 && Math.abs(z) < 5.88, `den ${day}: ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`).toBe(true);
        if (Math.abs(x) > 5.9) expect(inWindow(z, y)).toBe(false); else if (Math.abs(z) > 5.75) expect(inWindow(x, y)).toBe(false);
      }
    }
    expect(triangles, `den ${day}`).toBeLessThan(3_000);
  }
});

it('kostel v běžné podobě má dlažbu, okna a výklenky na místech z Ultra a nic do něj neprorůstá z ambitu', async () => {
  const p = ((await build()).ultra!.furniture as THREE.Mesh).geometry.getAttribute('position');
  expect(p.count / 3).toBeLessThan(136_000);
  // konzoly ambitu dřív trčely zdí do kostela
  let inside = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) > 4.4 && p.getY(i) < 4.9 && p.getX(i) < -10.88 && p.getX(i) > -11.05 && Math.abs(p.getZ(i)) < 9) inside++;
  expect(inside).toBe(0);
  const floor = conventChurch()[0]; floor.computeBoundingBox();
  expect(floor.boundingBox!.min.x).toBeCloseTo(CHURCH.x0, 3); expect(floor.boundingBox!.max.z).toBeCloseTo(CHURCH.z, 3);
  expect(CONVENT_DAY.glsl).toContain(CHURCH.bay.toFixed(4));
});

it('sníh v běžné podobě leží jen pod širým nebem a povrch kláštera nesdílí s jinými místnostmi', () => {
  const sh = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  conventMaterial().onBeforeCompile(sh as never, null as never);
  expect(sh.fragmentShader).toContain('vec2 tile ='); // dlaždice kostela
  expect(sh.uniforms.uSnowTop).toBe(surfaceUniforms.uSnowTop); expect(sh.vertexShader).toContain('vCourt = position;'); expect(sh.fragmentShader).toContain('uSnowTop * open');
  expect(conventMaterial()).toBe(conventMaterial()); expect(conventMaterial()).not.toBe(vcMaterial(0.9, { side: THREE.DoubleSide }));
});

it('kostel je prázdný: kolize tvoří jen zdi, náhrobek leží v rovině dlažby a dá se po něm přejít ve všech úrovních', async () => {
  const built = await build(), at = (x: number, z: number) => built.collision.resolve(x, z, 0.35, 0).hit;
  for (let x = -18.8; x < -11.7; x += 0.4) for (let z = -12.6; z < 12.7; z += 0.4) expect(at(x, z), `${x.toFixed(1)} ${z.toFixed(1)}`).toBe(false);
  // nic v kostele ani v běžné podobě, ani v Ultra nestojí na podlaze mimo zdi
  const base = (built.ultra!.furniture as THREE.Mesh).geometry.getAttribute('position'), r = buildRoom('convent', built.ultra!, 'church');
  const inside = (x: number, y: number, z: number) => x > -19 && x < -11.5 && Math.abs(z) < 12.8 && y > 0.05 && y < 3;
  let standing = 0;
  for (let i = 0; i < base.count; i++) if (inside(base.getX(i), base.getY(i), base.getZ(i))) standing++;
  for (const b of [r.shell, r.solid]) for (let i = 0; i < b.pos.length; i += 3) if (inside(b.pos[i], b.pos[i + 1], b.pos[i + 2])) standing++;
  expect(standing).toBe(0);
});

it('z předsálí se dá dojít do kostela i galerie, ale do rajského dvora ne', async () => {
  const { collision, spawn } = await build(), step = 0.1, seen = new Set<string>(), todo: [number, number][] = [[Math.round(spawn.x / step), Math.round(spawn.z / step)]];
  while (todo.length) {
    const [i, j] = todo.pop()!, key = `${i} ${j}`;
    if (seen.has(key) || collision.resolve(i * step, j * step, 0.3, 0).hit) continue;
    seen.add(key); todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  const reached = [...seen].map((k) => k.split(' ').map((v) => +v * step));
  expect(reached.some(([x]) => x < -15)).toBe(true); expect(reached.some(([x]) => x > 15)).toBe(true);
  expect(reached.filter(([x, z]) => Math.abs(x) < 5.8 && Math.abs(z) < 5.6)).toEqual([]);
});

it('průchody mezi částmi zůstaly volné a běžná podoba se v Ultra celá skryje', async () => {
  const built = await build(), info = built.ultra!, r = buildRoom('convent', info);
  for (const b of [r.shell, r.solid]) for (let i = 0; i < b.pos.length; i += 3) {
    const x = Math.abs(b.pos[i]), y = b.pos[i + 1], z = Math.abs(b.pos[i + 2]);
    if (x > 10 && x < 11.4 && z < 1.4 && y > 0.05 && y < 2.4) throw new Error(`v průchodu ${b.pos.slice(i, i + 3)}`);
  }
  const hidden = new Set<THREE.Object3D>([info.furniture, ...info.replaced!, info.hemi]);
  const left = built.scene.children.filter((o) => !hidden.has(o) && ((o as THREE.Mesh).isMesh || (o as THREE.Light).isLight));
  expect(left.map((o) => o.name || o.type)).toEqual([]);
});

it('skla kostela, paprsky a denní světlo mají platná čísla', () => {
  const [panes] = conventPanes();
  expect(panes.getAttribute('position').count).toBeGreaterThan(5000);
  const shafts = conventShafts(), p = shafts.getAttribute('position'), uv = shafts.getAttribute('uv');
  let cut = 0;
  for (let i = 0; i < p.count; i++) {
    expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i) + uv.getX(i))).toBe(true);
    // zeď mezi kostelem a ambitem paprsek zastaví
    expect(p.getX(i)).toBeLessThanOrEqual(-10.87 + 1e-4);
    if (uv.getX(i) > 0 && uv.getX(i) < 1) cut++;
  }
  expect(cut).toBeGreaterThan(0);
  expect(CONVENT_DAY.glsl).not.toMatch(/NaN|undefined|\d\.\d+\.\d/);
  // dvojí záporné znaménko by v GLSL bylo zmenšení proměnné
  expect(CONVENT_DAY.glsl).not.toMatch(/--/);
});

it('u paty zdí kostela neprosvítá škvírou mezi zdí a podkladem dlažby pozadí', () => {
  const b = new UltraBuilder(1); conventShell(b, 'church', 160);
  const mesh = new THREE.Mesh(b.build(), new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(), eye = new THREE.Vector3(-15.27, 1.6, 0);
  // mezi krajní dlaždicí a zdí jsou 3 mm, paprsek míří do jejich středu
  for (const foot of [[-15.3, 13.5285], [-15.3, -13.5285], [-19.6585, 3.1], [-10.8715, 3.1]]) {
    ray.set(eye, new THREE.Vector3(foot[0], 0, foot[1]).sub(eye).normalize());
    expect(ray.intersectObject(mesh).length, foot.join(' ')).toBeGreaterThan(0);
  }
});

it('žádná plocha neleží na hranici, kde se v shaderu přepíná světlo částí', async () => {
  const r = buildRoom('convent', (await build()).ultra!), limits = [...CONVENT_DAY.glsl.matchAll(/if \((?:p\.x <|abs\(p\.x\) >) (-?[\d.]+)/g)].map((m) => Number(m[1]));
  expect(limits).toEqual([10.55, -10.72, 10.72]); // omítka ambitu, světlo kostela, světlo ambitu
  const flat = (x: number) => [r.shell, r.solid].reduce((n, b) => { for (let i = 0; i < b.idx.length; i += 3) if ([0, 1, 2].every((k) => Math.abs(b.pos[b.idx[i + k] * 3] - x) < 0.004)) n++; return n; }, 0);
  for (const x of limits) expect(flat(x)).toBe(0);
  // na ±10,70 stojí vnější líce zdí kostela a galerie
  expect(flat(-10.7)).toBeGreaterThan(0); expect(flat(10.7)).toBeGreaterThan(0);
});

it('kreslí se jen části, na které je z místa vidět', () => {
  const seen = (eye: number[], to: number[]) => {
    const c = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100); c.position.set(eye[0], eye[1], eye[2]); c.lookAt(to[0], to[1], to[2]); c.updateMatrixWorld();
    const s = conventSeen(c.position, new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)));
    return CONVENT_PARTS.filter((k) => s[k]).join(' ');
  };
  expect(seen([14, 1.7, 8], [19, 1.7, 9])).toBe('gallery');
  expect(seen([0, 1.7, 17], [0, 1.7, 30])).toBe('hall');
  expect(seen([-13, 1.7, 0], [-19, 4, 0])).toBe('church');
  // osou obou průchodů je vidět skrz ambit až do protější části, šikmo už ne
  expect(seen([14, 1.7, 0], [0, 1.7, 0])).toBe('hall church gallery');
  expect(seen([11.6, 1.7, 6], [10.7, 1.7, 0])).toBe('hall gallery');
});

it('sochy a desky: soubory do několika MB, každá socha ve skenech, platná síť', () => {
  const bin = 'public/models/ultra/sochy-klaster.bin', web = 'public/textures/ultra/desky.webp';
  expect(existsSync(bin) && existsSync(web)).toBe(true);
  expect(statSync(bin).size + statSync(web).size).toBeLessThan(3_000_000);
  const raw = inflateSync(readFileSync(bin)), statues = parseStatues(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer), g = sculptures(statues), index = g.getIndex()!, n = g.getAttribute('position').count;
  expect([...statues.keys()].sort()).toEqual(SCULPTURES.map((s) => s.id).sort());
  expect(index.count / 3).toBeLessThan(115_000);
  let top = 0, finite = true;
  for (const v of index.array) top = Math.max(top, v);
  for (const v of g.getAttribute('position').array) finite &&= Number.isFinite(v);
  expect(top).toBe(n - 1); expect(finite).toBe(true);
  g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBeGreaterThan(0.8); expect(g.boundingBox!.max.y).toBeLessThan(3.4);
});

describe('rajský dvůr se řídí ročním obdobím: v prosinci holý strom, v květnu květ, v září plody', () => {
  const hall = (day: number) => {
    const b = new UltraBuilder(1);
    conventShell(b, 'hall', day);
    return b;
  };
  let summer: UltraBuilder;
  const june = () => summer ??= hall(165);
  // Letní dvůr, se kterým se porovnává, se staví zvlášť s vlastní mezí.
  beforeEach(() => { june(); }, 5000);
  it('olistění přidá oproti zimě přes 30 000 trojúhelníků', () => {
    expect(june().triangles - hall(357).triangles).toBeGreaterThan(30_000);
  });
  it('plody přidají trojúhelníky i oproti olistěnému stromu', () => {
    expect(hall(258).triangles).toBeGreaterThan(june().triangles);
  });
  it('holé větve mají stín z proužků nad trávníkem, olistěná koruna ho má v shaderu', () => {
    const strips = (b: UltraBuilder) => b.idx.filter(i => Math.abs(b.pos[i * 3 + 1] - TWIG_SHADE) < 1e-6).length;
    expect(strips(hall(91))).toBeGreaterThan(1500);
    expect(strips(june())).toBe(0);
  });
  it.each([115, 125, 230, 280, 305])('rozpočet v nejbohatších dnech, den %i', day => {
    expect(hall(day).triangles).toBeLessThan(230_000);
  });
});

it('okvětní lístky leží pod stromem jen kolem začátku května a sníh zná výšku každého keře', () => {
  for (const day of [120, 125, 129]) expect(fallenPetals(day), `den ${day}`).toBe(1);
  for (const day of [0, 91, 111, 138, 181, 357]) expect(fallenPetals(day), `den ${day}`).toBe(0);
  const b = new UltraBuilder(1); conventShell(b, 'hall', 0);
  for (const [x, z, , h] of BUSHES) {
    expect(CONVENT_DAY.glsl).toContain(`vec2(${x.toFixed(4)}, ${z.toFixed(4)})`);
    let top = 0; for (let i = 0; i < b.pos.length; i += 3) if (Math.hypot(b.pos[i] - x, b.pos[i + 2] - z) < 0.2 && b.pos[i + 1] < 2) top = Math.max(top, b.pos[i + 1]);
    expect(top / h).toBeGreaterThan(0.8);
  }
});

it('listy a květy stromu mají obrys v textuře a skutečnou velikost, z dálky koruna neprořídne', () => {
  // list 6 až 9 cm, špičatý na obou koncích; květ 3 až 5 cm s pěti plátky
  expect(LEAF_SPAN[0] * SPRAY).toBeGreaterThan(0.055); expect(LEAF_SPAN[1] * SPRAY).toBeLessThan(0.095);
  expect(leafHalf(0.01)).toBeLessThan(0.05); expect(leafHalf(0.99)).toBeLessThan(0.05); expect(leafHalf(0.45)).toBeGreaterThan(0.2);
  expect(FLOWER * 2 * BLOOM).toBeGreaterThan(0.03); expect(FLOWER * 2 * BLOOM).toBeLessThan(0.05);
  const edge = Array.from({ length: 360 }, (_, i) => flowerEdge(i * Math.PI / 180)), gaps = edge.filter((v, i) => v < 0.6 && v <= edge[(i + 359) % 360] && v < edge[(i + 1) % 360]).length;
  expect(gaps).toBe(5);
  const levels = drawLeafAtlas(), share = (l: (typeof levels)[number], cell: number) => {
    const n = l.width / COLS, x0 = cell % COLS * n, y0 = Math.floor(cell / COLS) * n; let hit = 0, border = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = l.data[((y0 + y) * l.width + x0 + x) * 4 + 3] > 102; if (a) hit++; if (a && n === CELL && (x < 2 || y < 2 || x > n - 3 || y > n - 3)) border++; }
    return { cover: hit / (n * n), border };
  };
  expect(levels[0].width).toBe(CELL * COLS); expect(levels[0].height).toBe(CELL * ROWS);
  for (let c = 0; c < COLS * ROWS; c++) {
    const { cover, border } = share(levels[0], c);
    expect(border).toBe(0); expect(cover).toBeGreaterThan(0.15); expect(cover).toBeLessThan(0.65);
    for (const l of levels.slice(1, 5)) expect(share(l, c).cover, `pole ${c}, ${l.width}`).toBeGreaterThan(cover * 0.8);
  }
});

describe('listí je samostatná síť jen v kvetoucím a olistěném dvoře', () => {
  // Počty trojúhelníků dvora se čtverci místo listů ve verzi 83b1fd9a3.
  it.each([[115, 198917], [124, 206085], [165, 197709], [258, 203603], [305, 192565]])('den %i nepřekročí původní rozpočet', async (day, before) => {
    const r = buildRoom('convent', { ...(await build()).ultra!, day }, 'hall');
    expect(r.leaves!.triangles).toBeGreaterThan(10_000);
    expect(r.shell.triangles + r.leaves!.triangles).toBeLessThanOrEqual(before);
    expect(Math.max(...r.leaves!.uv)).toBeLessThanOrEqual(1);
  });
  it('den 96 je bez listí', async () => {
    const r = buildRoom('convent', { ...(await build()).ultra!, day: 96 }, 'hall');
    expect(r.leaves!.triangles).toBe(0);
  });
});

it('materiál listí vkládá obrys i prosvítání do shaderu místnosti', () => {
  const light = { uDay: { value: null }, uWindows: { value: null }, uWindowZ: { value: null }, uNorth: { value: null }, uGlow: { value: 1 } } as never, m = leafMaterial(new THREE.Texture(), new THREE.Texture(), light, CONVENT_DAY, YARD_SUN);
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  m.onBeforeCompile(sh as never, null as never);
  expect(sh.fragmentShader).toContain('if (leafEdge <= 0.02) discard;'); expect(sh.fragmentShader).toContain('zoneDay(vPlace, -wn)');
  // květy zblízka ukážou kresbu, od 2 do 6 m plynule zesvětlají, ale jen za denního světla
  expect(sh.fragmentShader).toContain('smoothstep(2.0, 6.0, length(vPlace - cameraPosition)) * smoothstep(2.0, 4.0, uDay.g)'); expect(sh.fragmentShader).toContain(`mix(${PETAL_SUN}, ${PETAL_FAR}, leafFar)`);
  expect(m.alphaToCoverage).toBe(true); expect(m.side).toBe(THREE.DoubleSide);
  expect(m.customProgramCacheKey()).not.toBe(roomObjectMaterial(new THREE.Texture(), new THREE.Texture(), light, undefined, CONVENT_DAY).customProgramCacheKey());
});

it('kůra stromu má reliéf podél větví: UV jsou úhel a délka v poloměrech a shader je umí přečíst', () => {
  const b = new UltraBuilder(1); conventShell(b, 'hall', 165);
  let bark = 0, along = 0;
  for (let i = 0; i < b.surf.length / 4; i++) if (b.surf[i * 4] === BARK) { bark++; expect(b.uv[i * 2]).toBeGreaterThanOrEqual(0); expect(b.uv[i * 2]).toBeLessThan(6.2832); along = Math.max(along, b.uv[i * 2 + 1]); }
  expect(bark).toBeGreaterThan(500); expect(along).toBeGreaterThan(20); expect(Number.isFinite(along)).toBe(true);
  // pata kmene se rozšiřuje jen mírně, sníh na kůře začíná až na sklonu 0,55 (jinak na ní svítí bílý obdélník)
  let steep = 0; const p = (i: number) => new THREE.Vector3().fromArray(b.pos, i * 3);
  for (let t = 0; t < b.idx.length; t += 3) { const [i, j, k] = b.idx.slice(t, t + 3), a = p(i), c = p(j), e = p(k); if (b.surf[i * 4] === BARK && Math.max(a.y, c.y, e.y) < 0.45) steep = Math.max(steep, c.sub(a).cross(e.sub(a)).normalize().y); }
  expect(steep).toBeGreaterThan(0); expect(steep).toBeLessThan(0.5); expect(CONVENT_DAY.glsl).toContain('smoothstep(0.25 + 0.3 * bark');
  const light = { uDay: { value: null }, uWindows: { value: null }, uWindowZ: { value: null }, uNorth: { value: null }, uGlow: { value: 1 } } as never;
  const compiled = (zone?: typeof CONVENT_DAY) => { const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader }; roomObjectMaterial(new THREE.Texture(), new THREE.Texture(), light, undefined, zone).onBeforeCompile(sh as never, null as never); return sh.fragmentShader; };
  const convent = compiled(CONVENT_DAY);
  expect(convent).toContain('float barkHeight(vec2 q)'); expect(convent).toContain(`abs(vSurf.x - ${BARK.toFixed(5)})`); expect(convent).toContain('reliefSlope.x * r1');
  // sníh leží až na kůře a ostatní místnosti reliéf nemají
  expect(convent.indexOf('barkHeight(vMapUv)')).toBeLessThan(convent.indexOf('= zoneCover(')); expect(compiled()).not.toContain('reliefSlope');
});

it('sníh a hlínu ve dvoře nepřebarví barva trávy: barva vrcholů se násobí před zoneCover a jen jednou', () => {
  const light = { uDay: { value: null }, uWindows: { value: null }, uWindowZ: { value: null }, uNorth: { value: null }, uGlow: { value: 1 } } as never;
  const compiled = (zone?: typeof CONVENT_DAY) => {
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    roomObjectMaterial(new THREE.Texture(), new THREE.Texture(), light, undefined, zone).onBeforeCompile(sh as never, null as never);
    return sh.fragmentShader;
  };
  expect(compiled(CONVENT_DAY)).toContain('zoneCover(diffuseColor.rgb * vColor.rgb,'); expect(compiled(CONVENT_DAY)).not.toContain('#include <color_fragment>');
  expect(compiled()).toContain('#include <color_fragment>');
});

it('okna ambitu: otvory v obou lících zdi se shodují se sluncem v shaderu a dvůr je za parapetem', () => {
  const b = new UltraBuilder(1); conventShell(b, 'hall', 357);
  for (const v of [PAIR.half, PAIR.spring, ROSE.y, ROSE.lobe]) expect(CONVENT_DAY.glsl).toContain(v.toFixed(4));
  // osou každého otvoru vede volný průhled: v ploše zdi nesmí ležet trojúhelník
  const inside = (px: number, py: number, t: number[]) => { const s = (i: number, j: number) => (t[j * 2] - t[i * 2]) * (py - t[i * 2 + 1]) - (t[j * 2 + 1] - t[i * 2 + 1]) * (px - t[i * 2]); const [a, c, d] = [s(0, 1), s(1, 2), s(2, 0)]; return (a > 0 && c > 0 && d > 0) || (a < 0 && c < 0 && d < 0); };
  let walls = 0;
  for (let i = 0; i < b.idx.length; i += 3) {
    const k = [0, 1, 2].map((q) => b.idx[i + q] * 3);
    if (!k.every((q) => Math.abs(b.pos[q + 2] - 6.18) < 1e-3 || Math.abs(b.pos[q + 2] - 5.82) < 1e-3)) continue;
    const flat = k.flatMap((q) => [b.pos[q], b.pos[q + 1]]); walls++;
    for (const x of [-4.1, 0, 4.1]) for (const [u, y] of [[-PAIR.side, 2], [PAIR.side, 2], [0, ROSE.y]]) expect(inside(x + u, y, flat)).toBe(false);
  }
  expect(walls).toBeGreaterThan(100);
});

it('každý obraz v galerii má kartičku s názvem a dobou vzniku česky i anglicky a text se na ni vejde', () => {
  const spots = noteSpots();
  expect(new Set(spots.map((s) => s.id)).size).toBe(9);
  for (const dict of [cs, en] as Record<string, string>[]) for (const { id } of spots) {
    const [title, by] = labelKeys(id).map((k) => dict[k]);
    expect(by, id).toMatch(/\d{2}/);
    // Signika má průměrnou šířku znaku asi 0,52 výšky písma
    const lines = (text: string, size: number) => wrapText(text, 292, (s) => s.length * size * 0.52).length;
    expect(46 + lines(title, 27) * 31 + lines(by, 21) * 26 + lines(dict['anezh.work.source'], 15) * 18 + 10 - 18, `${id}: ${title}`).toBeLessThan(220);
  }
});

it('data kláštera se stahují až při vstupu do něj a po výpadku s prodlevou', async () => {
  let now = 0, tries = 0, have = false;
  const dressed: string[] = [];
  const kit = {
    ready: (type: string) => type !== 'convent' || have,
    prepare: async (type: string) => { if (type !== 'convent' || have) return; tries++; if (tries === 1) throw new Error('výpadek'); have = true; },
    dress: (_s: unknown, info: { type: string }) => { dressed.push(info.type); return { root: {}, lights: [], update() {}, remove() {} }; },
  } as unknown as RoomKit;
  vi.spyOn(ultraMode, 'has').mockReturnValue(true); vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const rooms = new UltraRooms(() => null, undefined, async () => kit, () => now), white = new THREE.Color(1, 1, 1), idle = () => new Promise((r) => { setTimeout(r, 0); });
    await rooms.prepare({} as THREE.Scene, { type: 'pub' } as never);
    expect(dressed).toEqual(['pub']); expect(tries).toBe(0);
    await rooms.prepare({} as THREE.Scene, { type: 'convent' } as never);
    expect(tries).toBe(1); expect(rooms.dressed).toBeNull();
    for (let i = 0; i < 5; i++) { rooms.update(1, white); await idle(); }
    expect(tries).toBe(1);
    now = 1e6; rooms.update(1, white); await idle(); await idle();
    expect(tries).toBe(2); expect(dressed).toEqual(['pub', 'convent']);
  } finally { vi.restoreAllMocks(); }
});
