import { CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, SRGBColorSpace } from 'three';
import type { showState } from './performanceLogic';

/** Stínové divadlo: jedno plátno, malá textura překreslená nejvýš 12× za sekundu. */
export function stageProjection(scene: Scene, width: number, z: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 192;
  const g = canvas.getContext('2d')!;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = LinearFilter;
  const surface = new Mesh(new PlaneGeometry(width, width / 2), new MeshBasicMaterial({ map, toneMapped: false }));
  surface.name = 'show:stage';
  surface.position.set(0, 1.24 + width / 4, z);
  scene.add(surface);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let previous = -1;
  const sky = ['#eaad74', '#3a2028', '#95b3a5', '#3a2028', '#e2a479', '#eec482'];
  function figure(x: number, y: number, sway: number, dress: boolean): void {
    g.save();
    g.translate(x, y);
    g.strokeStyle = g.fillStyle = '#21191e';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(sway, -39, 7, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(sway, -32);
    g.lineTo(sway + 12, -24);
    g.lineTo(22, -29 - sway);
    g.moveTo(sway, -31);
    g.lineTo(-14, -20 + sway);
    g.stroke();
    g.beginPath();
    g.moveTo(sway - 6, -33);
    g.lineTo(sway + 6, -33);
    g.lineTo(dress ? 14 : 6, dress ? 0 : -14);
    g.lineTo(dress ? -14 : -6, dress ? 0 : -14);
    g.fill();
    if (!dress) {
      g.beginPath();
      g.moveTo(-7, 0); g.lineTo(0, -18); g.lineTo(8, 0); g.stroke();
    }
    g.restore();
  }
  return {
    draw({ cue, seconds }: ReturnType<typeof showState>): void {
      const tick = reduced ? cue : Math.floor(seconds * 12);
      if (tick === previous) return;
      previous = tick;
      g.fillStyle = sky[cue];
      g.fillRect(0, 0, 384, 192);
      if (cue !== 1 && cue !== 3) {
        g.fillStyle = '#ffe4aa';
        g.beginPath(); g.arc(287 - cue * 13, 49, 23, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#7d5958';
        g.beginPath(); g.moveTo(0, 130); g.quadraticCurveTo(84, 55, 188, 118);
        g.quadraticCurveTo(264, 70, 384, 130); g.lineTo(384, 192); g.lineTo(0, 192); g.fill();
        g.fillStyle = '#49353c';
        g.fillRect(46, 109, 50, 42); g.fillRect(301, 107, 47, 43);
        for (const x of [44, 299]) {
          g.beginPath(); g.moveTo(x, 110); g.lineTo(x + 25, 87); g.lineTo(x + 52, 110); g.fill();
        }
        g.fillStyle = '#30272f'; g.fillRect(0, 150, 384, 42);
        const phase = reduced ? 0 : tick / 12;
        figure(129 + cue * 5 + 15 * Math.sin(phase * .19), 157, 3 * Math.sin(phase * 2), true);
        figure(235 - cue * 5 + 16 * Math.sin(phase * .16), 157, -4 * Math.sin(phase * 1.4), false);
        if (cue === 2 || cue === 5) figure(286, 156, 3 * Math.cos(phase * 2), false);
      }
      const curtain = cue === 1 || cue === 3 ? 193 : 25;
      for (let x = 0; x < curtain; x += 8) {
        g.fillStyle = x % 16 ? '#632633' : '#793341';
        g.fillRect(x, 0, 8, 192); g.fillRect(376 - x, 0, 8, 192);
      }
      map.needsUpdate = true;
    },
    dispose(): void { scene.remove(surface); surface.geometry.dispose(); surface.material.dispose(); map.dispose(); },
  };
}
