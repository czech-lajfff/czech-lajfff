// Stanice metra v Ultra: hala na začátku a konci viditelné jízdy (transit/Metro.ts). Délku jízdy, hlášení ani výběr
// stanice nemění; modul se stáhne až v Ultra při otevření nabídky metra (docs/ULTRA.md).
import * as THREE from 'three';
import { RepaintTexture } from '../../render/repaintTexture';
import { mulberry } from '../../city/ultra/ultraBuilder';
import { TRANSIT_INK } from '../routePalette';
import { paintStationName, paintStationPanel, paintStationText } from '../stationSignArt';
import type { HallLook, HallType } from '../metroHalls';
import { type HallSpec, hallSpec, MAX_FOLK, stationMaterial } from './stationMaterial';
import { buildSigns, buildStation, waitingSpots } from './stationShell';
import { darkTunnel, WindowReflection } from './tunnel';

export interface StationLabel { name: string; line: string; color: string; exit: string; seconds: number }
export interface Waiting { x: number; z: number; heading: number }
export interface DressedStation { root: THREE.Object3D; waiting: Waiting[]; dispose(): void }

/** běžné díly, které hala nahrazuje; instance první stanice jsou v první polovině */
const REPLACED = ['metro-station-roof', 'metro-station-platform', 'metro-platform-edge', 'metro-station-wall', 'metro-station-columns', 'metro-platform-light-bands'];

function paintSigns(cv: HTMLCanvasElement, l: StationLabel): void {
  cv.width = 2048; cv.height = 1024;
  const g = cv.getContext('2d')!;
  paintStationName(g, l.name, l.color, 2048, 512);
  // Výstup má vlastní levý textový sloupec, šipka je vpravo u kraje.
  paintStationPanel(g, l.color, 0, 512, 1024, 256, 57, 38);
  paintStationText(g, l.exit, 100, 643, 126, 680);
  g.strokeStyle = TRANSIT_INK; g.lineWidth = 16; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(876, 710); g.lineTo(876, 585);
  g.moveTo(830, 632); g.lineTo(876, 583); g.lineTo(922, 632); g.stroke();
  // Písmeno a název na společné světlé ploše.
  paintStationPanel(g, l.color, 1024, 512, 1024, 256, 57, 38);
  paintStationText(g, l.line, 1114, 640, 122, 114);
  paintStationText(g, l.name, 1260, 640, 103, 712);
  // hodiny
  g.fillStyle = '#17191b'; g.fillRect(0, 768, 2048, 256);
  g.save(); g.scale(2, 1);
  g.fillStyle = '#f7f5ef'; g.beginPath(); g.arc(128, 896, 118, 0, Math.PI * 2); g.fill();
  const hand = (turn: number, r0: number, r1: number, width: number) => { const a = turn * Math.PI * 2 - Math.PI / 2; g.lineWidth = width; g.beginPath(); g.moveTo(128 + Math.cos(a) * r0, 896 + Math.sin(a) * r0); g.lineTo(128 + Math.cos(a) * r1, 896 + Math.sin(a) * r1); g.stroke(); };
  g.strokeStyle = '#17191b';
  for (let i = 0; i < 60; i++) hand(i / 60, i % 5 ? 104 : 88, 112, i % 5 ? 2.5 : 7);
  hand(l.seconds / 43200, -16, 62, 11); hand(l.seconds / 3600, -20, 94, 7);
  g.restore();
}

function drawSigns(label: StationLabel): THREE.CanvasTexture {
  // Hodiny mají i po novém nahrání ukazovat čas z okamžiku vytvoření haly.
  const snapshot = { ...label };
  const t = new RepaintTexture(cv => paintSigns(cv, snapshot));
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

interface Hall { spec: HallSpec; shell: THREE.BufferGeometry; signs: THREE.BufferGeometry }

export class StationKit {
  /** hala podle typu a strany nástupiště, materiál navíc podle konce jízdy (vlastní barva linky a čekající) */
  private readonly halls = new Map<string, Hall>();
  private readonly looks = new Map<string, ReturnType<typeof stationMaterial>>();

  private hall(type: HallType, side: 1 | -1): Hall {
    const spec = hallSpec(type, side), known = this.halls.get(spec.id);
    if (known) return known;
    const shell = buildStation(spec), { signs, frames } = buildSigns(spec), base = shell.pos.length / 3;
    for (const k of ['pos', 'nor', 'uv', 'col', 'surf'] as const) for (const v of frames[k]) shell[k].push(v);
    for (const i of frames.idx) shell.idx.push(base + i);
    const hall = { spec, shell: shell.build(), signs: signs.build() };
    hall.shell.userData.shared = hall.signs.userData.shared = true;
    this.halls.set(spec.id, hall);
    return hall;
  }

  /** `end` 0 = výchozí stanice v počátku, 1 = cílová na konci dráhy (`z`), otočená schody od tunelu */
  dress(scene: THREE.Scene, end: 0 | 1, z: number, look: HallLook, label: StationLabel, people: number, seed: number, crowd = seed): DressedStation {
    // jezdí se vpravo: ostrovní nástupiště leží na obou koncích jízdy vlevo od vlaku
    const { spec, shell, signs: boards } = this.hall(look.hall, end ? 1 : -1), key = `${spec.id}:${end}`, made = this.looks.get(key) ?? stationMaterial(spec);
    this.looks.set(key, made);
    const { material, uniforms } = made, root = new THREE.Group(), turn = end ? -1 : 1;
    root.name = `ultra-station-${end}`;
    root.position.z = z; root.rotation.y = end ? Math.PI : 0;
    const hall = new THREE.Mesh(shell, material);
    hall.name = 'ultra-station:hall';
    const map = drawSigns(label), paint = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, color: new THREE.Color(0.8, 0.8, 0.8) }), signs = new THREE.Mesh(boards, paint);
    signs.name = 'ultra-station:signs';
    root.add(hall, signs);
    scene.add(root);
    this.prepare(scene);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const name of REPLACED) {
      const o = scene.getObjectByName(name);
      if (!(o instanceof THREE.InstancedMesh)) continue;
      const half = o.count / 2;
      for (let i = 0; i < half; i++) o.setMatrixAt(end * half + i, zero);
      o.instanceMatrix.needsUpdate = true;
      (o.userData.replaced ??= new Set<number>()).add(end);
      o.visible = o.userData.replaced.size < 2;
    }
    const spots = waitingSpots(spec, Math.min(MAX_FOLK, people), mulberry(crowd));
    uniforms.uLine.value.set(label.color); uniforms.uTile.value.set(look.tile); uniforms.uStone.value.set(look.stone); uniforms.uSeed.value = (seed & 63) + 1;
    uniforms.uFolk.value.forEach((v, i) => { const p = spots[i]; if (p) v.set(p.x, p.z); else v.set(1e4, 1e4); });
    return {
      root,
      waiting: spots.map((p) => ({ x: p.x * turn, z: z + p.z * turn, heading: p.heading + (end ? Math.PI : 0) })),
      dispose: () => { scene.remove(root); map.dispose(); paint.dispose(); },
    };
  }

  /** tma v tunelu a světla scény pro podrobný vůz; platí pro každou jízdu v Ultra, i mezi běžnými stanicemi */
  prepare(scene: THREE.Scene): void {
    darkTunnel(scene);
    scene.userData.ambient = CABIN_AMBIENT;
    // sklo vozu bez šedomodrého závoje
    const glass = scene.getObjectByName('metro-carriage-window-glass');
    if (glass instanceof THREE.InstancedMesh) (glass.material as THREE.MeshBasicMaterial).opacity = 0.035;
  }

  reflection(scene: THREE.Scene, carriage: THREE.Object3D, side: 1 | -1): WindowReflection { return new WindowReflection(scene, carriage, side); }
}

/**
 * Jas povrchu osvětleného jen odrazy ve voze (`UltraWorld.ambient` je totéž pro ulici). Co je světlejší, svítí přímo stropní
 * pásy a zastínění koutů to ztlumí méně: na bílých stěnách jinak kolem hlav a opěradel zůstávaly špinavé skvrny.
 */
export const CABIN_AMBIENT = 0.1;

export const createStationKit = (): StationKit => new StationKit();
