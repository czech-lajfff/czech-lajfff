// Vstupní hala Terminálu 1/2 (kapesní interiér přes Interiors.custom): odbavovací přepážky, informační
// přepážka (cesta do města, pronájem letadla), odletová tabule, sedačky, východ k MHD a na odbavovací plochu.
import * as THREE from 'three';
import { InteriorCollision, type BuiltInterior, type InteriorBuilder, type InteriorSpot } from '../interiors/Interiors';
import type { InteriorCast } from '../interiors/interiorPeople';
import { t } from '../i18n';

/** typ interiéru v Interiors.custom */
export const TERMINAL_INTERIOR = 'airport-terminal';

export interface TerminalActions {
  /** informační přepážka */
  desk: () => void;
  /** východ před halu k zastávce MHD */
  exitCity: () => void;
  /** východ na odbavovací plochu (k letadlům) */
  exitApron: () => void;
  /** kterými dveřmi hráč vchází (místo příchodu v hale) */
  side: () => 'city' | 'apron';
}

export function terminalInterior(actions: TerminalActions): InteriorBuilder {
  return (): BuiltInterior => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#20262b');
    const W = 44, D = 26, H = 9;
    const room = { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 };
    const boxes: { x0: number; z0: number; x1: number; z1: number }[] = [];
    const spots: InteriorSpot[] = [];
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    const mat = (c: string, emissive = 0) => {
      const k = `${c}:${emissive}`;
      let m = mats.get(k);
      if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, emissive: emissive ? c : '#000', emissiveIntensity: emissive }); mats.set(k, m); }
      return m;
    };
    const box = (w: number, h: number, d: number, x: number, z: number, c: string, y = 0, solid = true, emissive = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c, emissive));
      m.position.set(x, y + h / 2, z);
      scene.add(m);
      if (solid) boxes.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 });
      return m;
    };
    // podlaha, strop, stěny (prosklená čela hal)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat('#c9c6bf'));
    floor.rotation.x = -Math.PI / 2;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat('#e9ecee'));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(floor, ceil);
    const wall = (w: number, x: number, z: number, ry: number, c: string, e = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), mat(c, e));
      m.position.set(x, H / 2, z);
      m.rotation.y = ry;
      scene.add(m);
    };
    wall(W, 0, -D / 2, 0, '#9fc3d6', 0.35); // airside: sklo do odbavovací plochy
    wall(W, 0, D / 2, Math.PI, '#a9cadb', 0.35); // landside: sklo před halu
    wall(D, -W / 2, 0, Math.PI / 2, '#dfe2e3');
    wall(D, W / 2, 0, -Math.PI / 2, '#dfe2e3');
    // rám prosklení
    for (let x = -W / 2 + 4; x < W / 2; x += 4) for (const z of [-D / 2 + 0.1, D / 2 - 0.1]) box(0.25, H, 0.2, x, z, '#5b6670', 0, false);
    // lidé (C2c): odbavení, fronty, čekající na sedačkách, cestující napříč halou
    const cast: InteriorCast = { kind: 'terminal', staff: [], seats: [], stands: [], routes: [], uniform: 0x23395d };
    // odbavovací ostrůvky s pásy
    for (let i = -2; i <= 2; i++) {
      const x = i * 8;
      box(6, 1.05, 1.1, x, -5, '#3f4a56');
      box(6, 0.4, 0.6, x, -6.1, '#2c2f33');
      box(5.6, 1.6, 0.12, x, -6.7, '#25303b', 1.0, false, 0.4); // zadní panel s obrazovkami
      // odbavující za přepážkou (hledí do haly), fronta cestujících před ní
      if (i % 2 === 0) cast.staff.push({ x: x - 1.5, z: -5.75, heading: 0 }, { x: x + 1.5, z: -5.75, heading: 0 });
      else cast.staff.push({ x, z: -5.75, heading: 0 });
      for (let k = 0; k < 4; k++) cast.stands.push({ x: x + (k % 2 ? 1.6 : -1.4) + ((k * 0.37) % 0.3), z: -3.9 + Math.floor(k / 2) * 0.85, heading: Math.PI });
    }
    // informační přepážka uprostřed
    box(5, 1.1, 1.6, 0, 3, '#c33d2f');
    box(1.4, 2.6, 0.2, 0, 2.1, '#f2f2f2', 1.1, false, 0.6);
    spots.push({ x: 0, z: 4.6, label: () => t('air.term.desk'), action: actions.desk });
    cast.staff.push({ x: -1.4, z: 1.75, heading: 0 });
    cast.stands.push({ x: 1.3, z: 4.4, heading: Math.PI }, { x: -14, z: 0.5, heading: Math.PI / 2 }, { x: 15.5, z: -1.5, heading: Math.PI / 2 }, { x: 16, z: 1.2, heading: Math.PI / 2 + 0.3 });
    // odletová tabule (svítící panel) a sedačky
    box(0.3, 3, 10, W / 2 - 0.3, 0, '#1c2a3a', 3.5, false, 0.8);
    for (let r = 0; r < 3; r++) for (const side of [-1, 1]) {
      box(8, 0.45, 0.6, side * 13, 4 + r * 2.4, '#55606b');
      // sedačky ve výšce 0,45 m; čekající hledí k odbavení (−z)
      for (let k = 0; k < 6; k++) cast.seats.push({ x: side * 13 - 3.1 + k * 1.24, z: 4 + r * 2.4 + 0.12, heading: Math.PI, top: 0.45 });
    }
    // cestující: od vchodu k odbavení, od odbavení na odbavovací plochu, podél haly
    cast.routes.push(
      [{ x: -2.5, z: D / 2 - 2.5 }, { x: -8, z: -2.5 }, { x: -3, z: -D / 2 + 2.5 }],
      [{ x: 3, z: D / 2 - 2.5 }, { x: 8.5, z: -2.6 }, { x: 4, z: 1 }],
      [{ x: -19, z: 1 }, { x: 19, z: 1.6 }],
      [{ x: 18, z: -2.2 }, { x: -18, z: -2.4 }],
      [{ x: 2.5, z: -D / 2 + 2.5 }, { x: 3.6, z: 1.2 }, { x: 3.2, z: 6 }, { x: -2, z: D / 2 - 2.5 }],
      [{ x: -12, z: -2.8 }, { x: -6, z: 9.5 }],
    );
    // východy (svítící portály)
    box(4, 3.2, 0.3, 0, D / 2 - 0.2, '#f0c419', 0, false, 0.7);
    box(4, 3.2, 0.3, 0, -D / 2 + 0.2, '#3fa9f5', 0, false, 0.7);
    spots.push({ x: 0, z: D / 2 - 1.4, label: () => t('air.term.exitCity'), action: actions.exitCity });
    spots.push({ x: 0, z: -D / 2 + 1.4, label: () => t('air.term.exitApron'), action: actions.exitApron });
    // světla
    scene.add(new THREE.HemisphereLight('#f4f8ff', '#6a645c', 1.25));
    for (const x of [-14, 0, 14]) {
      const l = new THREE.PointLight('#fff8ec', 30, 30, 1.4);
      l.position.set(x, H - 0.5, 0);
      scene.add(l);
    }
    return { scene, collision: new InteriorCollision(room, boxes), spots, spawn: { x: 0, z: actions.side() === 'city' ? D / 2 - 3 : -D / 2 + 3 }, cast };
  };
}
