import { CanvasTexture } from 'three';
import { t } from '../i18n';

/** Maska nátěru: dvě pole s okrajem pro mipmapy, jediný vzorek pouze uvnitř obdélníku symbolu. */
export function laneSymbols(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = g.strokeStyle = '#fff';
  g.save();
  g.translate(64, 64); g.scale(1, 2.5);
  g.font = 'bold 53px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(t('road.busMark'), 0, 0, 116);
  g.restore();
  g.translate(128, 0); g.lineWidth = 6; g.lineJoin = g.lineCap = 'round';
  for (const x of [30, 96]) {
    g.beginPath(); g.arc(x, 83, 22, 0, Math.PI * 2); g.stroke();
  }
  g.beginPath();
  g.moveTo(30, 83); g.lineTo(48, 48); g.lineTo(64, 83); g.closePath();
  g.moveTo(64, 83); g.lineTo(88, 47); g.lineTo(48, 48); g.lineTo(43, 36);
  g.moveTo(35, 36); g.lineTo(51, 36);
  g.moveTo(96, 83); g.lineTo(84, 32); g.lineTo(96, 32);
  g.stroke();
  return new CanvasTexture(c);
}
