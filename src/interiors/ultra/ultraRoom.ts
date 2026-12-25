// Hospoda, restaurace a kavárna v Ultra: podrobná místnost, lampy se skutečným světlem, stropní světlo se stínem a mapa
// odlesků vyfocená přímo v místnosti. Kolize, místa hostů, obsluhu a nabídku řeší dál interiors/Interiors.ts.
import * as THREE from 'three';
import { UltraBuilder } from '../../city/ultra/ultraBuilder';
import { ultraTexture } from '../../city/ultra/ultraTextures';
import { type Drink, roomFurniture } from './roomFurniture';
import { homeFurniture, homeShell, isHome, northWindow } from './roomHome';
import { type StainedSun, leadedGlassMaterial, roomGlassMaterial, roomLightUniforms, roomObjectMaterial, MAX_WINDOWS, shaftMaterial, streetWindowMaterial } from './roomMaterial';
import { roomShell, windowRows } from './roomShell';
import { chancelWindows, CHURCH_SUN, CHURCH_WINDOW, churchFurniture, churchShell, churchWindows, clerestoryGlass, sunShafts } from './roomChurch';
import { CATHEDRAL_LIGHT, CATHEDRAL_SUN, cathedralFurniture, cathedralGlass, cathedralShafts, cathedralShell } from './roomCathedral';
import { CONVENT_DAY, conventFurniture, conventPanes, conventShafts, conventShell } from './roomConvent';
import { leafMaterial, leafTexture } from './courtLeaves';
import { YARD_SUN } from './courtGarden';
import { type ConventLabels, conventLabels, tombLabel } from './conventLabels';
import { loadRelics, type Relics, sculptures } from './conventPanels';
import { CONVENT_PARTS, type ConventPart, conventSeen } from './conventView';
import { fantaFurniture, fantaPanes, fantaShell } from './roomFanta';
import { laylight, museumFurniture, museumShell } from './roomMuseum';
import { libraryFurniture, libraryPanes, libraryShell } from './roomLibrary';
import { municipalFurniture, municipalPanes, municipalShell } from './roomMunicipal';
import { theatreFurniture, theatreShell } from './roomTheatre';
import type { DressedRoom, RoomInfo } from './ultraRooms';

/** obrazy a police dostanou při stejném podniku vždy stejnou podobu */
export function buildRoom(style: RoomInfo['type'], info: Pick<RoomInfo, 'W' | 'D' | 'H' | 'seed' | 'tables' | 'guests' | 'exhibits' | 'concert' | 'day'>, part?: ConventPart) {
  const { W, D, H, seed, tables } = info, shell = new UltraBuilder(seed ^ 0x51), solid = new UltraBuilder(seed ^ 0x7), glass = new UltraBuilder(seed), lamps = new UltraBuilder(1);
  if (isHome(style)) { homeShell(shell, style, W, D, H); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: homeFurniture({ solid, glass }, lamps, style, W, D, H) }; }
  if (style === 'church') { churchShell(shell, W, D); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: churchFurniture({ solid, glass }, lamps, W, D) }; }
  if (style === 'museum') { const e = info.exhibits ?? ['minerals', 'meteorite']; museumShell(shell, W, D, H, e); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: museumFurniture({ solid, glass }, lamps, W, D, H, e) }; }
  if (style === 'theatre') { theatreShell(shell, W, D, H, !!info.concert); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: theatreFurniture({ solid, glass }, lamps, W, D, H) }; }
  if (style === 'library') { libraryShell(shell); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: libraryFurniture({ solid, glass }, lamps) }; }
  if (style === 'cathedral') { cathedralShell(shell); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: cathedralFurniture({ solid, glass }, lamps) }; }
  if (style === 'municipal') { municipalShell(shell); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: municipalFurniture({ solid, glass }, lamps) }; }
  if (style === 'fanta') { fantaShell(shell); return { shell, solid, glass, lamps, drinks: [] as Drink[], lights: fantaFurniture({ solid, glass }, lamps) }; }
  if (style === 'convent') {
    // klášter jde po částech, které se kreslí samostatně; bez `part` vznikne celý najednou (testy)
    const pictures = new UltraBuilder(1), leaves = new UltraBuilder(seed ^ 0x33), lights = (part ? [part] : CONVENT_PARTS).flatMap((p) => { conventShell(shell, p, info.day ?? 180, leaves); return conventFurniture({ solid, glass }, lamps, pictures, p); });
    return { shell, solid, glass, lamps, pictures, leaves, drinks: [] as Drink[], lights };
  }
  roomShell(shell, style, W, D, H);
  const drinks: Drink[] = [], lights = roomFurniture({ solid, glass, drinks }, lamps, style, W, D, H, tables, info.guests);
  return { shell, solid, glass, lamps, lights, drinks };
}

const SKYLIGHT_LAMPS = new THREE.Color(0.42, 0.33, 0.2), /** okna haly večer odrážejí lampy */ DUSK_PANES = new THREE.Color(0.05, 0.045, 0.035);

interface Stained { solid: THREE.MeshStandardMaterial; leaded: THREE.Material; shafts: THREE.Material }

export class RoomKit {
  private readonly light = roomLightUniforms();
  private readonly solid: THREE.MeshStandardMaterial;
  private readonly glass = roomGlassMaterial();
  private readonly tint = { value: new THREE.Color(1, 1, 1) };
  private readonly day = { value: 1 };
  private readonly street = streetWindowMaterial(this.tint, this.day);

  /** kostel: tentýž povrch a barevné stopy slunce od vitráží, vitráže a paprsky */
  private church: Stained | null = null;
  private cathedral: Stained | null = null;
  private convent: { solid: THREE.MeshStandardMaterial; shafts: THREE.Material; pictures: THREE.MeshStandardMaterial; leaves: THREE.MeshStandardMaterial } | null = null;
  private relics: Relics | null = null;

  constructor(private readonly wood: THREE.Texture, private readonly woodNormal: THREE.Texture) { this.solid = roomObjectMaterial(wood, woodNormal, this.light); }

  /** obrazy a sochy kláštera se stahují až při vstupu do něj */
  ready(type: RoomInfo['type']): boolean { return type !== 'convent' || !!this.relics; }
  async prepare(type: RoomInfo['type']): Promise<void> { if (!this.ready(type)) this.relics = await loadRelics(); }

  dress(scene: THREE.Scene, info: RoomInfo, renderer: THREE.WebGLRenderer | null): DressedRoom {
    const { W, D, H } = info, root = new THREE.Group(), cathedral = info.type === 'cathedral', church = cathedral || info.type === 'church', museum = info.type === 'museum', theatre = info.type === 'theatre', library = info.type === 'library', municipal = info.type === 'municipal', fanta = info.type === 'fanta', convent = info.type === 'convent', sets = convent ? CONVENT_PARTS.map((part) => ({ part, ...buildRoom('convent', info, part) })) : [{ part: null, ...buildRoom(info.type, info) }];
    const stained = (sun: StainedSun): Stained => ({ solid: roomObjectMaterial(this.wood, this.woodNormal, this.light, sun), leaded: leadedGlassMaterial(this.tint, this.day), shafts: shaftMaterial(this.tint, this.day) });
    const panes = cathedral ? this.cathedral ??= stained(CATHEDRAL_SUN) : church ? this.church ??= stained({ dir: CHURCH_SUN, step: 7 }) : null;
    const yard = convent ? this.convent ??= { solid: roomObjectMaterial(this.wood, this.woodNormal, this.light, undefined, CONVENT_DAY), shafts: shaftMaterial(this.tint, this.day), pictures: new THREE.MeshStandardMaterial({ map: this.relics?.atlas ?? null, roughness: 0.5, metalness: 0 }), leaves: leafMaterial(leafTexture(), this.woodNormal, this.light, CONVENT_DAY, YARD_SUN) } : null, relics = convent ? this.relics : null;
    const surface = panes?.solid ?? yard?.solid ?? this.solid;
    root.name = 'ultra-room';
    const wings: Partial<Record<ConventPart, THREE.Group>> = {};
    const labels: ConventLabels[] = [];
    for (const built of sets) {
      const into = built.part ? new THREE.Group() : root;
      if (built.part) { into.name = `ultra-room:${built.part}`; root.add(into); wings[built.part] = into as THREE.Group; }
      const mesh = (g: THREE.BufferGeometry, name: string, m: THREE.Material, cast: boolean) => {
        const o = new THREE.Mesh(g, m);
        o.name = `ultra-room:${name}`; o.castShadow = cast; o.receiveShadow = m === surface || m === yard?.leaves;
        into.add(o);
        return o;
      };
      mesh(built.shell.build(), 'shell', surface, false);
      mesh(built.solid.build(), 'furniture', surface, true);
      mesh(built.lamps.build(), 'lamps', surface, false);
      mesh(built.glass.build(), 'glass', this.glass, false).renderOrder = 1;
      // před rašením, když už zmizel podzimní opad, není co kreslit
      const leaves = 'leaves' in built ? built.leaves : undefined;
      if (yard && leaves?.triangles) mesh(leaves.build(), 'leaves', yard.leaves, false);
      if (built.part === 'gallery' && yard && relics && built.pictures) {
        yard.pictures.map = relics.atlas;
        mesh(built.pictures.build(), 'pictures', yard.pictures, false);
        mesh(sculptures(relics.statues), 'sculptures', surface, true);
        const notes = conventLabels(); labels.push(notes); into.add(notes.mesh);
      }
      if (built.part === 'church') { const name = tombLabel(); labels.push(name); into.add(name.mesh); }
    }

    const lights = sets.flatMap((q) => q.lights).map((l) => {
      const p = new THREE.PointLight(l.color ?? '#ffcf9e', l.power, 'range' in l ? l.range as number : 9, 2);
      p.position.set(l.x, l.y - 0.02, l.z);
      root.add(p);
      return p;
    });
    // souhrn všech lamp: shora přes celou místnost, jediné světlo se stínem
    const ceiling = new THREE.DirectionalLight('#ffdcb4', 0.75), cam = ceiling.shadow.camera;
    ceiling.name = 'ultra-room:ceiling';
    ceiling.position.set(0, H + 2, 0.01);
    ceiling.castShadow = true;
    Object.assign(cam, { left: -W / 2, right: W / 2, top: D / 2, bottom: -D / 2, near: 2, far: H + 2.2 });
    ceiling.shadow.mapSize.setScalar(church || museum || theatre || library || municipal || fanta || convent ? 2048 : 1024);
    if (church) { ceiling.intensity = 0.4; ceiling.color.set('#ffe3c4'); }
    if (museum) { ceiling.intensity = 0.5; ceiling.color.set('#fff0dc'); }
    if (municipal) { ceiling.intensity = 0.45; ceiling.color.set('#ffe6c6'); }
    if (theatre) { ceiling.intensity = 0.35; ceiling.color.set('#ffd9ac'); }
    ceiling.shadow.radius = 4;
    ceiling.shadow.bias = -0.0006;
    ceiling.shadow.normalBias = 0.02;
    root.add(ceiling, ceiling.target);

    const north = isHome(info.type) ? northWindow(info.type, W, D) : null;
    this.light.uNorth.value.set(north?.x ?? 0, -D / 2 + 0.3, north ? north.w * north.h : 0);
    if (north?.pane) {
      const view = new THREE.Mesh(new THREE.PlaneGeometry(north.w, north.h).translate(north.x, north.y, north.pane), this.street);
      view.name = 'ultra-room:window';
      root.add(view);
    }
    const rows = (north || theatre || library || municipal || fanta || convent ? [] : cathedral ? CATHEDRAL_LIGHT.rows : church ? churchWindows(D) : windowRows(D)).slice(0, MAX_WINDOWS), z = this.light.uWindowZ.value;
    rows.forEach((v, i) => { z[i] = v; });
    this.light.uWindows.value.set(W / 2 - 0.05, 1.97, 2.8, rows.length);
    if (panes) {
      this.light.uWindows.value.set(cathedral ? CATHEDRAL_LIGHT.x : W / 2 - 0.4, cathedral ? CATHEDRAL_LIGHT.y : CHURCH_WINDOW.y, 13, rows.length);
      const high = new THREE.Mesh(cathedral ? cathedralGlass() : clerestoryGlass(D, chancelWindows(W)), panes.leaded), rays = new THREE.Mesh(cathedral ? cathedralShafts() : sunShafts(W, D), panes.shafts);
      high.name = 'ultra-room:clerestory'; rays.name = 'ultra-room:shafts'; rays.renderOrder = 2;
      root.add(high, rays);
    }

    // světlík muzea a okna knihovny: matné sklo pod oblohou, večer jen slabý odraz lamp
    const sky = museum || library || municipal || fanta || convent ? new THREE.MeshBasicMaterial({ vertexColors: municipal || fanta || convent, side: municipal || fanta ? THREE.DoubleSide : THREE.FrontSide }) : null, light = laylight(W, D);
    if (sky) for (const g of convent ? conventPanes() : fanta ? fantaPanes() : municipal ? municipalPanes() : library ? libraryPanes() : [new THREE.PlaneGeometry(light.w, light.d).rotateX(Math.PI / 2).translate(0, H - 0.03, 0)]) {
      const pane = new THREE.Mesh(g, sky);
      pane.name = 'ultra-room:laylight';
      (wings.church ?? root).add(pane);
    }

    if (yard) {
      const rays = new THREE.Mesh(conventShafts(), yard.shafts);
      rays.name = 'ultra-room:shafts'; rays.renderOrder = 2;
      (wings.church ?? root).add(rays);
    }
    // kreslí se jen části, na které je z kamery vidět; světla zůstávají, jejich počet je součástí programu
    const drawn = scene.onBeforeRender;
    if (convent) {
      const eye = new THREE.Vector3(), view = new THREE.Frustum(), vp = new THREE.Matrix4();
      scene.onBeforeRender = (r, sc, camera, ...rest) => {
        drawn.call(scene, r, sc, camera, ...rest);
        view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
        const seen = conventSeen(eye.setFromMatrixPosition(camera.matrixWorld), view);
        for (const p of CONVENT_PARTS) wings[p]!.visible = seen[p];
      };
    }

    // běžná podoba zůstane ve scéně jen skrytá, vypnutí Ultra ji vrátí
    const hemi = info.hemi, before = { intensity: hemi.intensity, sky: hemi.color.clone(), ground: hemi.groundColor.clone() };
    const people = scene.getObjectByName('people-interior');
    info.furniture.visible = false;
    for (const o of info.replaced ?? []) o.visible = false;
    hemi.intensity = church ? 0.42 : municipal ? 0.8 : museum ? 0.6 : theatre ? 0.5 : 0.85; hemi.color.set('#ffe6cb'); hemi.groundColor.set('#93765a');
    const pane = info.windows?.material;
    if (info.windows && theatre) info.windows.visible = false; // hlediště je bez oken
    if (info.windows) info.windows.material = panes ? panes.leaded : this.street;
    if (people) people.castShadow = true;
    this.light.uGlow.value = 1;
    if (theatre || municipal) {
      // při představení běžná místnost ztlumí polokouli (Performance), lampy hlediště jdou s ní
      const power = lights.map((l) => l.intensity), stage = scene.getObjectByName('concert:stageLight') as THREE.PointLight | undefined, direct = ceiling.intensity;
      let house = 1, last = performance.now();
      root.children[0].onBeforeRender = () => {
        const now = performance.now(), target = hemi.intensity < 0.3 || (stage?.intensity ?? 0) > 3 ? 0.06 : 1;
        house += (target - house) * (1 - Math.exp((last - now) / 700)); last = now;
        lights.forEach((l, i) => { l.intensity = power[i] * house; });
        ceiling.intensity = direct * house; this.light.uGlow.value = house;
      };
    }
    scene.add(root);

    // první mapa je jen jednobarevná: snímek místnosti pak použije tytéž programy jako hra
    const pmrem = renderer && new THREE.PMREMGenerator(renderer), blank = new THREE.Scene();
    blank.background = new THREE.Color('#5a452e');
    let env = pmrem?.fromScene(blank, 0, 0.1, 60) ?? null, captured = -1;
    const use = () => { surface.envMap = this.glass.envMap = env?.texture ?? null; if (yard) yard.pictures.envMap = yard.leaves.envMap = surface.envMap; for (const q of labels) q.mesh.material.envMap = surface.envMap; };
    use();
    const capture = (day: number) => {
      if (!pmrem) return;
      captured = day;
      const old = env, shown = people?.visible ?? false;
      if (people) people.visible = false;
      try { env = pmrem.fromScene(scene, 0.01, 0.1, 60, { position: new THREE.Vector3(0, 1.7, convent ? 9 : 0) }); } finally { if (people) people.visible = shown; }
      use();
      old?.dispose();
    };
    let removed = false;
    const update = (day: number, tint: THREE.Color) => {
      if (removed) return;
      this.tint.value.copy(tint); this.day.value = day;
      // vysoká loď: rozptýlené denní světlo přidává obloha za okny, po setmění zůstanou jen svíce a lustry
      if (church) { hemi.intensity = 0.42 + day * (cathedral ? 0.42 : 0.85); hemi.color.set('#ffe6cb').lerp(tint, Math.min(1, day) * 0.75); }
      if (sky) {
        // světlík síně večer prosvětlují lampy nad sklem
        sky.color.copy(tint).multiplyScalar(0.05 + day * (municipal ? 1.1 : 1.5));
        if (municipal) sky.color.add(SKYLIGHT_LAMPS); else if (fanta || convent) sky.color.add(DUSK_PANES);
        if (!municipal) hemi.intensity = 0.6 + day * 0.75; hemi.color.set('#ffe6cb').lerp(tint, Math.min(1, day) * 0.7);
        if (!municipal) ceiling.intensity = 0.5 + day * 1.1;
        // vysoká bílá omítka by se plným svitem přepálila, denní světlo přidávají okna v shaderu
        if (convent) { hemi.intensity = 0.4 + day * 0.35; ceiling.intensity = 0.3 + day * 0.35; }
        ceiling.color.set('#ffe3c4').lerp(tint, Math.min(1, day) * 0.8);
      }
      this.light.uDay.value.copy(tint).multiplyScalar(day * 6.5);
      if (captured < 0 || Math.abs(day - captured) > 0.12) capture(day);
    };
    return {
      root, lights, update,
      remove: () => {
        if (removed) return;
        removed = true;
        scene.remove(root);
        root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
        ceiling.dispose();
        env?.dispose(); pmrem?.dispose();
        surface.envMap = this.glass.envMap = null;
        if (yard) { scene.onBeforeRender = drawn; yard.pictures.envMap = yard.leaves.envMap = null; yard.leaves.map?.dispose(); relics?.atlas.dispose(); for (const q of labels) q.dispose(); }
        info.furniture.visible = true;
        for (const o of info.replaced ?? []) o.visible = true;
        sky?.dispose();
        if (info.windows) info.windows.visible = true;
        if (info.windows && pane) info.windows.material = pane;
        hemi.intensity = before.intensity; hemi.color.copy(before.sky); hemi.groundColor.copy(before.ground);
        if (people) people.castShadow = false;
      },
    };
  }
}

export async function createRoomKit(): Promise<RoomKit> {
  const [wood, normal] = await Promise.all([ultraTexture('prkna', true, true), ultraTexture('prkna-n', false, true)]);
  return new RoomKit(wood, normal);
}
