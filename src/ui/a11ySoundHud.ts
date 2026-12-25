import type { Camera } from 'three';
import { onLanguageChange, t, type TKey } from '../i18n';
import { CAPTION_ROWS, soundSector, type SoundCaptions, type SoundCue } from '../audio/soundCaptions';

const DIRECTIONS = [
  'caption.ahead', 'caption.aheadRight', 'caption.right', 'caption.behindRight',
  'caption.behind', 'caption.behindLeft', 'caption.left', 'caption.aheadLeft',
] as const satisfies readonly TKey[];
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

/** Pouze DOM nad plátnem. Překreslí řádek, jen když se změní titulek, úsek směru nebo jazyk. */
export class SoundCaptionHud {
  private el = document.createElement('div');
  private live = document.createElement('div');
  private announced = new WeakSet<SoundCue>();
  private rows = Array.from({ length: CAPTION_ROWS }, () => {
    const row = document.createElement('div'), arrow = document.createElement('span'), text = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    row.append(arrow, text);
    this.el.append(row);
    return { row, arrow, text, cue: null as SoundCue | null, sector: null as number | null };
  });

  constructor(private captions: SoundCaptions) {
    this.el.id = 'hud-captions';
    this.el.hidden = true;
    // Oblast zůstává v přístupovém stromu. Změny směru v obrazu se nepředčítají při každém otočení.
    this.live.id = 'hud-captions-live';
    this.live.setAttribute('aria-live', 'polite');
    this.live.setAttribute('aria-relevant', 'additions');
    document.getElementById('hud')!.append(this.el, this.live);
    onLanguageChange.push(() => { for (const row of this.rows) row.cue = null; });
  }

  hide(): void {
    if (!this.el.hidden) this.el.hidden = true;
    if (this.live.childElementCount) this.live.replaceChildren();
  }

  update(camera: Camera, outdoors: boolean, now: number): void {
    const cues = this.captions.current(now, outdoors);
    if (!cues.length) { this.hide(); return; }
    // Voláno po renderu: matice kamery už odpovídá snímku, který hráč právě vidí.
    const m = camera.matrixWorld.elements;
    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[i], cue = cues[i];
      if (!cue) { if (!row.row.hidden) row.row.hidden = true; continue; }
      const s = cue.source, sector = s ? soundSector(s.x - m[12], s.z - m[14], -m[8], -m[10]) : null;
      if (row.cue !== cue || row.sector !== sector) {
        const sound = t(cue.key, cue.params);
        row.arrow.textContent = sector === null ? '' : ARROWS[sector];
        row.text.textContent = sector === null ? sound : t('caption.direction', { sound, dir: t(DIRECTIONS[sector]) });
        row.cue = cue;
        row.sector = sector;
      }
      if (!this.announced.has(cue)) {
        this.announced.add(cue);
        const message = document.createElement('div');
        message.textContent = row.text.textContent;
        this.live.append(message);
        while (this.live.childElementCount > CAPTION_ROWS) this.live.firstElementChild!.remove();
      }
      if (row.row.hidden) row.row.hidden = false;
    }
    if (this.el.hidden) this.el.hidden = false;
  }
}
