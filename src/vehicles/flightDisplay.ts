// Letový displej před pilotem v Ultra: umělý horizont, rychlost, výška a kurz. Jedna plocha navíc jen při pohledu z kabiny.
// Kreslí se nejvýš 15× za sekundu a jen při změně údajů.
import * as THREE from 'three';
import { cabinLight } from '../transit/models';
import { FLIGHT_DISPLAY } from './ultra/planeCabin';

export interface FlightData { /** stoupání a náklon vpravo (°) */ pitch: number; bank: number; /** km/h */ speed: number; /** m */ alt: number; /** 0–359, sever 0 */ course: number }

const left = new THREE.Vector3(), nose = new THREE.Vector3();
/** údaje displeje z orientace letadla; hra má sever v −z a východ v +x */
export function flightData(q: THREE.Quaternion, speed: number, y: number): FlightData {
  left.set(1, 0, 0).applyQuaternion(q); nose.set(0, 0, 1).applyQuaternion(q);
  const deg = THREE.MathUtils.radToDeg, up = Math.cos(Math.asin(THREE.MathUtils.clamp(nose.y, -1, 1))), inverted = new THREE.Vector3(0, 1, 0).applyQuaternion(q).y < 0;
  const bank = Math.asin(THREE.MathUtils.clamp(left.y / Math.max(0.01, up), -1, 1));
  return { pitch: Math.round(deg(Math.asin(THREE.MathUtils.clamp(nose.y, -1, 1))) * 2) / 2, bank: Math.round(deg(inverted ? Math.sign(bank || 1) * Math.PI - bank : bank)),
    speed: Math.round(speed * 3.6), alt: Math.round(y), course: (Math.round(deg(Math.atan2(nose.x, -nose.z))) + 360) % 360 };
}

const W = 512, H = 320, CX = 256, CY = 146, PER_DEG = 5;

export class FlightDisplay {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private shown = '';
  private at = 0;

  constructor() {
    this.canvas.width = W; this.canvas.height = H;
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4;
    const { at, size, tilt } = FLIGHT_DISPLAY, g = new THREE.PlaneGeometry(...size);
    g.rotateY(Math.PI); g.rotateX(tilt); g.translate(at[0], at[1], at[2] - 0.002);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.texture, fog: false })); this.mesh.name = 'plane:flight-display';
  }

  update(d: FlightData, now = performance.now()): void {
    this.mesh.material.color.setScalar(0.9 - 0.45 * cabinLight.value);
    const key = `${d.pitch}|${d.bank}|${d.speed}|${d.alt}|${d.course}`;
    if (key === this.shown || now - this.at < 66) return;
    this.shown = key; this.at = now;
    const g = this.canvas.getContext('2d')!, text = (s: string, x: number, y: number, size: number, align: CanvasTextAlign, color = '#fff') => { g.font = `600 ${size}px system-ui, sans-serif`; g.textAlign = align; g.fillStyle = color; g.fillText(s, x, y); };
    g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    // horizont: při náklonu vpravo se obraz otáčí doleva, při stoupání klesá
    g.translate(CX, CY); g.rotate(-d.bank * Math.PI / 180); g.translate(0, d.pitch * PER_DEG);
    g.fillStyle = '#2f7fc4'; g.fillRect(-700, -1400, 1400, 1400); g.fillStyle = '#7a5630'; g.fillRect(-700, 0, 1400, 1400);
    g.fillStyle = '#fff'; g.fillRect(-700, -1.5, 1400, 3);
    for (let p = -60; p <= 60; p += 5) { const y = -p * PER_DEG; if (!p || Math.abs(y + d.pitch * PER_DEG) > 88) continue; const w = p % 10 ? 22 : 44; g.fillStyle = '#fff'; g.fillRect(-w, y - 1, w * 2, 2); if (!(p % 10)) text(String(Math.abs(p)), w + 7, y + 5, 15, 'left'); }
    g.restore();
    // stupnice náklonu a značka letadla
    g.save(); g.translate(CX, CY); g.strokeStyle = '#fff'; g.lineWidth = 2;
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const r = a * Math.PI / 180, l = a % 30 ? 7 : 13; g.beginPath(); g.moveTo(Math.sin(r) * 112, -Math.cos(r) * 112); g.lineTo(Math.sin(r) * (112 + l), -Math.cos(r) * (112 + l)); g.stroke(); }
    g.save(); g.rotate(-d.bank * Math.PI / 180); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -110); g.lineTo(-7, -97); g.lineTo(7, -97); g.fill(); g.restore();
    g.fillStyle = '#ffd21f'; g.fillRect(-84, -3, 46, 6); g.fillRect(38, -3, 46, 6); g.fillRect(-4, -4, 8, 8); g.restore();
    // stupnice rychlosti vlevo a výšky vpravo
    const tape = (x: number, w: number, value: number, step: number, px: number, right: boolean, unit: string) => {
      g.fillStyle = 'rgba(12,16,20,.62)'; g.fillRect(x, 0, w, H - 46);
      g.save(); g.beginPath(); g.rect(x, 28, w, H - 78); g.clip();
      for (let v = Math.ceil((value - 130 / px) / step) * step; v < value + 130 / px; v += step) { if (v < 0) continue; const y = CY - (v - value) * px; g.fillStyle = '#fff'; g.fillRect(right ? x : x + w - 9, y - 1, 9, 2); text(String(v), right ? x + 15 : x + w - 15, y + 6, 18, right ? 'left' : 'right', '#dfe6ea'); }
      g.restore();
      g.fillStyle = '#05080a'; g.fillRect(x + 2, CY - 19, w - 4, 38); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x + 2, CY - 19, w - 4, 38);
      text(String(value), right ? x + w - 9 : x + w - 10, CY + 10, 28, 'right'); text(unit, x + w / 2, 21, 17, 'center', '#8fd0ff');
    };
    tape(0, 84, d.speed, 20, 1.6, false, 'km/h'); tape(W - 88, 88, d.alt, 50, 0.6, true, 'm');
    // kurz
    g.fillStyle = '#0b0f12'; g.fillRect(0, H - 46, W, 46);
    for (let a = Math.ceil((d.course - 50) / 10) * 10; a <= d.course + 50; a += 10) { const x = CX + (a - d.course) * 4.6, n = (a + 360) % 360; if (Math.abs(x - CX) < 38) continue; g.fillStyle = '#9fb0ba'; g.fillRect(x - 1, H - 46, 2, 8); if (!(n % 30)) text(String(n).padStart(3, '0'), x, H - 14, 18, 'center', '#c7d2d9'); }
    g.strokeStyle = '#fff'; g.strokeRect(CX - 36, H - 42, 72, 36); text(String(d.course).padStart(3, '0') + '°', CX + 2, H - 14, 26, 'center');
    this.texture.needsUpdate = true;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.texture.dispose(); }
}
