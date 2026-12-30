// Lennonova zeď: vyhrazený panel, na který hráč kreslí tužkou, fixou nebo křídou (pravidla Maltézského řádu od 7. 11. 2019:
// psát jen na vyhrazená místa tužkou, fixou nebo křídou, sprejování je zakázané). Kresba je canvas textura na zdi,
// ukládá se do save jako tahy (max. MAX_POINTS bodů) a není sdílená s nikým dalším.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { LazySite, at } from './common';
import { mulberry32 } from '../core/util';
import { t } from '../i18n';

export interface LennonSave { s: { c: number; t: number; p: number[] }[] }

/** zeď z OSM (way 629201841, barrier=wall), malovaná strana míří na sever k Velkopřevorskému náměstí */
const WALL = [at(50.0862698, 14.4070607), at(50.0862088, 14.4065694)];
const WALL_H = 3.4;
export const PANEL_W = 480, PANEL_H = 192;
const PANEL_M = { w: 6, h: 2.4 };
export const MAX_POINTS = 4000;
export const COLORS = ['#1b1b1b', '#e53935', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#fb8c00', '#ffffff'];
/** nástroje: tužka, fixa, křída (šířka v px panelu, krytí) */
/** nástroje (name = český zdroj pro testy, key = popisek v jazyce rozhraní) */
export const TOOLS = [{ name: 'Tužka', key: 'lennon.tool.pencil', w: 2, a: 0.9 }, { name: 'Fixa', key: 'lennon.tool.marker', w: 5, a: 1 }, { name: 'Křída', key: 'lennon.tool.chalk', w: 10, a: 0.55 }] as const;

export class LennonWall {
  readonly strokes: LennonSave['s'] = [];
  readonly canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture | null = null;
  private site: LazySite;
  private ui: HTMLDivElement | null = null;
  private color = 1;
  private tool = 1;
  private panelPos = new THREE.Vector3();

  constructor(private a: Attractions) {
    this.canvas.width = PANEL_W; this.canvas.height = PANEL_H;
    this.g = this.canvas.getContext('2d')!;
    this.clearCanvas();
    const mid = { x: (WALL[0].x + WALL[1].x) / 2, z: (WALL[0].z + WALL[1].z) / 2 };
    this.site = new LazySite(mid.x, mid.z, a.ctx.scene, () => this.build(), 350, 450, () => { this.tex = null; });
  }

  get points(): number { return this.strokes.reduce((n, s) => n + s.p.length / 2, 0); }
  get isOpen(): boolean { return !!this.ui; }
  get built(): boolean { return !!this.site.obj; }
  /** střed panelu (testy) */
  get panel(): THREE.Vector3 { return this.panelPos; }

  private clearCanvas(): void {
    const g = this.g;
    g.fillStyle = '#efeadf';
    g.fillRect(0, 0, PANEL_W, PANEL_H);
    g.strokeStyle = '#b9b1a0'; g.lineWidth = 3;
    g.strokeRect(2, 2, PANEL_W - 4, PANEL_H - 4);
  }

  private redraw(): void {
    this.clearCanvas();
    for (const s of this.strokes) this.drawStroke(s);
    if (this.tex) this.tex.needsUpdate = true;
  }

  private drawStroke(s: { c: number; t: number; p: number[] }): void {
    const g = this.g, tool = TOOLS[s.t] ?? TOOLS[1];
    g.save();
    g.globalAlpha = tool.a;
    g.strokeStyle = COLORS[s.c] ?? COLORS[0];
    g.lineWidth = tool.w;
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (s.t === 2) g.setLineDash([2, 3]);
    g.beginPath();
    for (let i = 0; i < s.p.length; i += 2) { if (i === 0) g.moveTo(s.p[0], s.p[1]); else g.lineTo(s.p[i], s.p[i + 1]); }
    if (s.p.length === 2) g.lineTo(s.p[0] + 0.5, s.p[1] + 0.5);
    g.stroke();
    g.restore();
  }

  /** přidá tah (body v px panelu); vrací false, když je panel plný */
  paintStroke(c: number, tool: number, pts: number[]): boolean {
    if (pts.length < 2) return true;
    if (this.points + pts.length / 2 > MAX_POINTS) { this.a.ctx.hud.notify(t('lennon.full'), 'bad'); return false; }
    const s = { c: Math.max(0, Math.min(COLORS.length - 1, c | 0)), t: Math.max(0, Math.min(TOOLS.length - 1, tool | 0)), p: pts.map((v, i) => Math.max(0, Math.min(i % 2 ? PANEL_H : PANEL_W, Math.round(v)))) };
    this.strokes.push(s);
    this.drawStroke(s);
    if (this.tex) this.tex.needsUpdate = true;
    return true;
  }

  clearPanel(): void { this.strokes.length = 0; this.redraw(); }

  // ---------- 3D ----------
  private build(): THREE.Object3D {
    const { collision } = this.a.ctx;
    const g = new THREE.Group();
    g.name = 'lennon';
    const [A, B] = WALL;
    const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    // normála na sever (−z)
    let nx = -uz, nz = ux;
    if (nz > 0) { nx = -nx; nz = -nz; }
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, y = Math.min(collision.groundAt(A.x, A.z).y, collision.groundAt(B.x, B.z).y);
    const rot = Math.atan2(nx, nz);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, WALL_H, 0.5), new THREE.MeshStandardMaterial({ color: '#cdc3b0', roughness: 0.95 }));
    wall.position.set(mx - nx * 0.25, y + WALL_H / 2, mz - nz * 0.25);
    wall.rotation.y = rot;
    wall.castShadow = wall.receiveShadow = true;
    g.add(wall);
    // graffiti po celé zdi (procedurální, bez cizích děl a portrétů)
    const art = document.createElement('canvas');
    art.width = 1024; art.height = 128;
    this.paintGraffiti(art.getContext('2d')!);
    const artTex = new THREE.CanvasTexture(art);
    artTex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(len, WALL_H), new THREE.MeshStandardMaterial({ map: artTex, roughness: 0.9 }));
    face.position.set(mx + nx * 0.02, y + WALL_H / 2, mz + nz * 0.02);
    face.rotation.y = rot;
    g.add(face);
    // vyhrazený panel hráče
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_M.w, PANEL_M.h), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.85 }));
    panel.position.set(mx + nx * 0.08, y + 0.4 + PANEL_M.h / 2, mz + nz * 0.08);
    panel.rotation.y = rot;
    g.add(panel);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(PANEL_M.w + 0.2, PANEL_M.h + 0.2, 0.04), new THREE.MeshStandardMaterial({ color: '#5a4a3a' }));
    frame.position.set(mx + nx * 0.04, y + 0.4 + PANEL_M.h / 2, mz + nz * 0.04);
    frame.rotation.y = rot;
    g.add(frame);
    this.panelPos.set(mx + nx * 1.6, y, mz + nz * 1.6);
    return g;
  }

  private paintGraffiti(g: CanvasRenderingContext2D): void {
    const rnd = mulberry32(1980);
    g.fillStyle = '#e8e0d0'; g.fillRect(0, 0, 1024, 128);
    const pal = ['#e53935', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#fb8c00', '#00acc1', '#f06292', '#212121', '#ffffff'];
    for (let i = 0; i < 160; i++) {
      g.fillStyle = pal[Math.floor(rnd() * pal.length)];
      g.globalAlpha = 0.5 + rnd() * 0.5;
      g.beginPath();
      g.ellipse(rnd() * 1024, rnd() * 128, 6 + rnd() * 30, 4 + rnd() * 18, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    const words = ['MÍR', 'LÁSKA', 'PEACE', 'LOVE', 'SVOBODA', '1989', 'PRAHA', 'FREEDOM', '♥', '☮'];
    for (let i = 0; i < 36; i++) {
      g.font = `bold ${14 + Math.floor(rnd() * 26)}px system-ui`;
      g.fillStyle = pal[Math.floor(rnd() * pal.length)];
      g.save();
      g.translate(rnd() * 1000, 20 + rnd() * 100);
      g.rotate((rnd() - 0.5) * 0.5);
      g.fillText(words[Math.floor(rnd() * words.length)], 0, 0);
      g.restore();
    }
    // vyhrazené místo uprostřed necháme světlé (tam je panel hráče)
  }

  update(_dt: number): void {
    const a = this.a, p = a.ctx.player.pos;
    this.site.update(p.x, p.z, a.ready);
    if (!this.built || a.ctx.player.mode !== 'foot' || this.ui) return;
    const d = Math.hypot(p.x - this.panelPos.x, p.z - this.panelPos.z);
    if (d < 3.2) a.ctx.offerInteraction({ key: 'KeyE', label: t('lennon.label'), dist: d, action: () => this.open() });
  }

  // ---------- kreslicí UI ----------
  open(): void {
    if (this.ui) return;
    const ui = document.createElement('div');
    ui.id = 'lennon-ui';
    ui.style.cssText = 'position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(10,12,16,.72);font:14px system-ui;color:#eee;gap:10px;touch-action:none';
    ui.innerHTML = `<div style="font-weight:700;font-size:18px">${t('lennon.title')}</div>
      <div style="font-size:12px;color:#aab">${t('lennon.rules')}</div>`;
    const view = this.canvas;
    view.style.cssText = 'width:min(960px,92vw);aspect-ratio:5/2;background:#efeadf;border:4px solid #5a4a3a;border-radius:4px;cursor:crosshair;touch-action:none';
    ui.appendChild(view);
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center';
    const btn = (html: string, on: () => void, style = '') => { const b = document.createElement('button'); b.innerHTML = html; b.style.cssText = 'padding:6px 10px;border-radius:6px;border:2px solid #444;background:#222;color:#eee;cursor:pointer;' + style; b.onclick = on; bar.appendChild(b); return b; };
    const colorBtns = COLORS.map((c, i) => btn('&nbsp;', () => { this.color = i; sync(); }, `background:${c};width:30px;height:30px;padding:0`));
    const toolBtns = TOOLS.map((tool, i) => btn(t(tool.key), () => { this.tool = i; sync(); }));
    btn(t('lennon.clear'), () => this.clearPanel());
    btn(t('lennon.done'), () => this.close(), 'background:#2e7d32');
    const info = document.createElement('span');
    info.style.cssText = 'font-size:12px;color:#aab;margin-left:8px';
    bar.appendChild(info);
    const sync = () => {
      colorBtns.forEach((b, i) => (b.style.borderColor = i === this.color ? '#fff' : '#444'));
      toolBtns.forEach((b, i) => (b.style.borderColor = i === this.tool ? '#fff' : '#444'));
      info.textContent = t('lennon.points', { n: this.points, max: MAX_POINTS });
    };
    sync();
    ui.appendChild(bar);
    let cur: number[] | null = null;
    const toPanel = (e: PointerEvent): [number, number] => { const r = view.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * PANEL_W, ((e.clientY - r.top) / r.height) * PANEL_H]; };
    view.onpointerdown = (e) => { view.setPointerCapture(e.pointerId); cur = [...toPanel(e)]; };
    view.onpointermove = (e) => {
      if (!cur) return;
      const [x, y] = toPanel(e);
      const lx = cur[cur.length - 2], ly = cur[cur.length - 1];
      if (Math.hypot(x - lx, y - ly) < 2.5) return;
      // náhled tahu přímo do canvasu
      const g = this.g, tool = TOOLS[this.tool];
      g.save(); g.globalAlpha = tool.a; g.strokeStyle = COLORS[this.color]; g.lineWidth = tool.w; g.lineCap = 'round';
      if (this.tool === 2) g.setLineDash([2, 3]);
      g.beginPath(); g.moveTo(lx, ly); g.lineTo(x, y); g.stroke(); g.restore();
      cur.push(x, y);
    };
    const end = () => {
      if (!cur) return;
      const pts = cur; cur = null;
      if (!this.paintStroke(this.color, this.tool, pts)) this.redraw();
      else this.redraw();
      sync();
    };
    view.onpointerup = end; view.onpointercancel = end;
    document.body.appendChild(ui);
    this.ui = ui;
    this.a.deps.syncUi();
  }

  close(): void {
    if (!this.ui) return;
    this.canvas.remove();
    this.canvas.style.cssText = '';
    this.ui.remove();
    this.ui = null;
    this.a.deps.syncUi();
    this.a.ctx.hud.notify(t('lennon.saved'), 'good');
  }

  onEscape(): boolean { if (!this.ui) return false; this.close(); return true; }

  serialize(): LennonSave { return { s: this.strokes.map((s) => ({ c: s.c, t: s.t, p: [...s.p] })) }; }
  load(d: LennonSave): void {
    this.strokes.length = 0;
    if (d && typeof d === 'object' && Array.isArray(d.s)) {
      let n = 0;
      for (const s of d.s) {
        if (!s || typeof s !== 'object') continue;
        if (typeof s.c !== 'number' || !Number.isInteger(s.c) || s.c < 0 || s.c >= COLORS.length) continue;
        if (typeof s.t !== 'number' || !Number.isInteger(s.t) || s.t < 0 || s.t >= TOOLS.length) continue;
        if (!Array.isArray(s.p) || s.p.length === 0 || s.p.length % 2 !== 0) continue;
        if (!s.p.every((v) => typeof v === 'number' && Number.isFinite(v))) continue;
        if (n + s.p.length / 2 > MAX_POINTS) continue;
        n += s.p.length / 2;
        this.strokes.push({ c: s.c, t: s.t, p: [...s.p] });
      }
    }
    this.redraw();
  }
}
