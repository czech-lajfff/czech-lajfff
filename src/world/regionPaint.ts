// Styl linií okolí (hlavní silnice, železnice, řeky) do textury krajinného pokryvu. Běží v regionWorker.
import type { LineKind } from '../data/regionCodec.mjs';

type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }

/** pořadí a styl: [šířka v m, barva]; lem se kreslí pod silnicí */
export const LINE_STYLE: Record<LineKind, { w: number; color: string; edge?: string }> = {
  river: { w: 26, color: '#2f5d70' },
  rail: { w: 7, color: '#6f665c' },
  secondary: { w: 12, color: '#77756f', edge: '#8f8a80' },
  link: { w: 10, color: '#64666a' },
  primary: { w: 16, color: '#6a6b6e', edge: '#8f8a80' },
  trunk: { w: 22, color: '#5d5f63', edge: '#8f8a80' },
  motorway: { w: 30, color: '#55575b', edge: '#9a958a' },
};
const ORDER: LineKind[] = ['river', 'rail', 'secondary', 'link', 'primary', 'trunk', 'motorway'];

export function paintLines(g: Ctx2D, rect: Rect, S: number, lines: { k: LineKind; p: ArrayLike<number> }[]): void {
  const sx = S / (rect.maxX - rect.minX), sz = S / (rect.maxZ - rect.minZ);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const path = (p: ArrayLike<number>) => {
    g.beginPath();
    g.moveTo((p[0] - rect.minX) * sx, (p[1] - rect.minZ) * sz);
    for (let i = 2; i < p.length; i += 2) g.lineTo((p[i] - rect.minX) * sx, (p[i + 1] - rect.minZ) * sz);
  };
  for (const k of ORDER) {
    const st = LINE_STYLE[k];
    const list = lines.filter((l) => l.k === k);
    if (st.edge) {
      g.strokeStyle = st.edge;
      g.lineWidth = Math.max(1.5, (st.w + 8) * sx);
      for (const l of list) { path(l.p); g.stroke(); }
    }
    g.strokeStyle = st.color;
    g.lineWidth = Math.max(1, st.w * sx);
    for (const l of list) { path(l.p); g.stroke(); }
  }
}
