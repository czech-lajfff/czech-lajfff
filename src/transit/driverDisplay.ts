// Displej jízdního řádu na pultu řízené tramvaje: příští zastávka, odjezd, zpoždění, vzdálenost a dovolená rychlost.
// Jedna plocha navíc jen při pohledu z kabiny; překresluje se, jen když se změní text.
import * as THREE from 'three';
import { cabinLight } from './models';

export interface DisplayText { line: string; headsign: string; stop: string; distance: string; departure: string; delay: string; late: boolean; speed: number; limit: number }

/** vzdálenost zaokrouhlená tak, aby se displej za jízdy nepřekresloval každý snímek (m) */
export const shownDistance = (d: number): number => { const m = Math.max(0, d); return m > 200 ? Math.round(m / 50) * 50 : m > 20 ? Math.round(m / 10) * 10 : Math.round(m); };

const W = 512, H = 320;

export class DriverDisplay {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private shown = '';

  constructor() {
    this.canvas.width = W; this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.texture, fog: false }));
    this.mesh.name = 'tram:driver-display'; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false;
  }

  update(d: DisplayText): void {
    // v noci tlumený, aby řidiče neoslňoval
    this.mesh.material.color.setScalar(0.9 - 0.45 * cabinLight.value);
    const key = JSON.stringify(d);
    if (key === this.shown) return;
    this.shown = key;
    const g = this.canvas.getContext('2d')!;
    const text = (s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', width = W - 40, weight = 600) => {
      g.font = `${weight} ${size}px system-ui, sans-serif`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y, width);
    };
    g.fillStyle = '#0b1218'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#17232d'; g.fillRect(0, 0, W, 62);
    text(d.line, 20, 45, 40, '#ffd24a', 'left', 90, 700);
    text(d.headsign, 118, 43, 30, '#dfe7ee', 'left', W - 138);
    text(d.stop, 20, 122, 42, '#ffffff', 'left', W - 40, 700);
    text(d.distance, 20, 176, 36, '#9fc4e6');
    text(d.departure, W - 20, 176, 36, '#dfe7ee', 'right', 220);
    g.fillStyle = '#17232d'; g.fillRect(0, 200, W, 2);
    text(d.delay, 20, 268, 34, d.late ? '#ffb057' : '#7fe0a0', 'left', 250);
    text(String(d.speed), 366, 280, 66, d.speed > d.limit ? '#ff6b5e' : '#ffffff', 'right', 100, 700);
    g.beginPath(); g.arc(440, 256, 42, 0, Math.PI * 2); g.fillStyle = '#f4f4f0'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#d2342c'; g.stroke();
    text(String(d.limit), 440, 270, 40, '#111', 'center', 62, 700);
    this.texture.needsUpdate = true;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.texture.dispose(); }
}
