// Titulky rozhovorů mezi snímky zůstávají: render nesmí stavět DOM znovu, jen přepsat, co se změnilo.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { NpcChat, type Conversation } from '../../src/city/NpcChat';

let created = 0;
class FakeElement {
  id = ''; className = ''; lang = ''; dir = '';
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  private content = '';
  writes = 0;
  get textContent(): string { return this.content; }
  set textContent(value: string) { this.content = value; this.writes++; }
  get firstChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children[this.children.length - 1] ?? null; }
  offsetWidth = 200; offsetHeight = 40;
  setAttribute(): void {}
  append(child: FakeElement): void { this.insertBefore(child, null); }
  insertBefore(child: FakeElement, before: FakeElement | null): void {
    child.remove();
    child.parent = this;
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  replaceChildren(): void { for (const child of [...this.children]) child.remove(); }
  getBoundingClientRect() { return { top: 100, bottom: 140, left: 100, right: 300, width: 200, height: 40 }; }
}

const scene = (hud: unknown = null, panels: unknown[] = []) => {
  const body = new FakeElement();
  created = 0;
  vi.stubGlobal('document', {
    createElement: () => { created++; return new FakeElement(); }, querySelector: (selector: string) => selector === '#hud' ? hud : null, querySelectorAll: () => panels,
    body: Object.assign(body, { classList: { contains: () => false } }),
  });
  vi.stubGlobal('innerWidth', 1280);
  vi.stubGlobal('innerHeight', 720);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
  camera.position.set(0, 1.7, 8);
  camera.updateMatrixWorld();
  const ctx = { settings: { ambientChat: 'translated' }, hud: { dialogOpen: false }, player: { pos: { x: 0, y: 0, z: 0 } }, camera };
  const chat = new NpcChat(ctx as never);
  const talk = (x: number): Conversation => ({
    group: { language: 'de' } as never, speakers: [{ x, y: 0, z: 0, look: { height: 1.7 } }] as never,
    exchange: { id: 'a', lines: ['Hallo', 'Tschüss'], gloss: ['Ahoj', 'Nashle'] }, started: 0, ends: [3, 6], x, y: 0, z: 0,
  });
  return { chat, ctx, talk, layer: () => body.children[0] };
};

describe('titulky rozhovorů', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('vrstvu vloží před HUD, aby ji panely překryly', () => {
    const before = vi.fn();
    const { chat, talk } = scene({ before });
    chat.active.push(talk(0));
    chat.render(true);
    expect(before).toHaveBeenCalledOnce();
  });

  it('funguje i tam, kde panel neumí checkVisibility', () => {
    const { chat, talk, layer } = scene(null, [{ getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40 }) }]);
    chat.active.push(talk(0));
    chat.render(true);
    expect(layer().children).toHaveLength(1);
  });

  it('v dalším snímku použije tytéž prvky a text přepíše jen s novou replikou', () => {
    const { chat, talk, layer } = scene();
    chat.active.push(talk(0));
    chat.render(true);
    const [bubble] = layer().children, [text, gloss] = bubble.children, made = created;
    expect([text.textContent, gloss.textContent]).toEqual(['Hallo', 'Ahoj']);
    chat.render(true);
    expect(layer().children).toEqual([bubble]);
    expect([created, text.writes, gloss.writes]).toEqual([made, 1, 1]);
    chat.active.splice(0, 1, { ...talk(0), started: -4 });
    chat.render(true);
    expect([text.textContent, gloss.textContent, created]).toEqual(['Tschüss', 'Nashle', made]);
  });

  it('skryje, co už nemá být vidět, a vrátí to bez nových prvků', () => {
    const { chat, ctx, talk, layer } = scene();
    chat.active.push(talk(-1), talk(1));
    chat.render(true);
    expect(layer().children).toHaveLength(2);
    const made = created;
    chat.render(false);
    expect(layer().children).toHaveLength(0);
    chat.render(true);
    expect(layer().children).toHaveLength(2);
    chat.active.pop();
    ctx.settings.ambientChat = 'original';
    chat.render(true);
    expect(layer().children).toHaveLength(1);
    expect(layer().children[0].children).toHaveLength(1);
    expect(created).toBe(made);
  });
});
