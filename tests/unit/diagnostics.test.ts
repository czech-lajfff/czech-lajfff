import { describe, expect, it } from 'vitest';
import { ErrorLog, MAX_ERRORS, cleanMessage, cleanStack, reportText } from '../../src/core/diagnostics';
import { FrameWindow } from '../../src/core/Telemetry';

const input = (log: ErrorLog, build = '1.2.3 abc123def456') => {
  const frames = new FrameWindow();
  for (let i = 0; i < 10; i++) frames.push(20, 8);
  return reportText({ build, browser: 'Firefox/140', gpu: 'Intel UHD 630', quality: 'medium', frames: frames.stats(),
    render: { calls: 101, triangles: 250_000, geometries: 7, textures: 9 }, errors: log.items });
};

describe('hlášení chyb', () => {
  it('ze zprávy odstraní místo, adresu, e-mail a úryvek uloženého postupu', () => {
    expect(cleanMessage('Dlaždice 12_-3: chybí náhradní LOD1.')).toBe('Dlaždice #: chybí náhradní LOD1.');
    expect(cleanMessage('NaN at 14.4213, -50.0875 height 12.5')).toBe('NaN at # height #');
    expect(cleanMessage('HTTP 404 https://example.cz/tajne/world/12_8.bin?klic=1')).toBe('HTTP 404 #.bin');
    expect(cleanMessage('user jan.novak@example.cz failed')).toBe('user [e-mail] failed');
    // starší znění (Node 18) vstup necituje, novější ano; test zkouší obě nezávisle na verzi Node
    let message = '';
    try { JSON.parse('{"pos":[123.4,567.8],"photos":x}'); } catch (e) { message = (e as Error).message; }
    expect(message).not.toBe('');
    for (const text of [message, 'Unexpected token x in JSON at position 30',
      'Unexpected token \'x\', "{"pos":[123.4,567.8],"photos":x}" is not valid JSON',
      'Unexpected token \'x\', ..."67.8],"photos":x}" is not valid JSON'])
      expect(cleanMessage(text)).not.toMatch(/"pos"|photos|123\.4|67\.8/);
    expect(cleanMessage('Unexpected token \'x\', ..."s":["Karlův most"],x"... is not valid JSON')).not.toContain('Karlův');
    expect(cleanMessage('x'.repeat(5000)).length).toBeLessThan(300);
  });

  it('ze zásobníku nechá název souboru s řádkem v Chromu i ve Firefoxu', () => {
    expect(cleanStack('Error: tajné at doma\n    at Game.frame (https://a.cz/assets/Game-B6Q.js?v=1:12:34)\n    at https://a.cz/x/main.js:1:2'))
      .toEqual(['at Game.frame (Game-B6Q.js:12:34)', 'at main.js:1:2']);
    expect(cleanStack('frame@https://a.cz/assets/Game-B6Q.js:12:34\n@https://a.cz/main.js:1:2\n'))
      .toEqual(['frame@Game-B6Q.js:12:34', '@main.js:1:2']);
  });

  it('drží posledních 20 chyb a opakovanou jen počítá', () => {
    const log = new ErrorLog();
    for (let i = 0; i < 100; i++) log.add('stejná', 1);
    expect(log.items).toEqual([{ message: 'stejná', stack: [], seconds: 1, count: 100 }]);
    for (let i = 0; i < 30; i++) log.add(`chyba ${i}`, i);
    expect(log.items).toHaveLength(MAX_ERRORS);
    expect(log.items[MAX_ERRORS - 1].message).toBe('chyba 29');
  });

  it('neznámý objekt nevypisuje, mohl by nést uložená data', () => {
    const log = new ErrorLog();
    log.add({ pos: [1, 2] }, 0);
    log.add(undefined, 0);
    expect(log.items.map(e => e.message)).toEqual(['[object]', '[undefined]']);
  });

  it('text obsahuje všechna pole a chybějící commit přizná', () => {
    const log = new ErrorLog();
    log.add(new TypeError('x is undefined'), 42);
    const text = input(log);
    for (const part of ['1.2.3', 'abc123def456', 'Firefox/140', 'Intel UHD 630', 'medium', '50 FPS', 'draw 101', '1. [42 s] TypeError: x is undefined'])
      expect(text).toContain(part);
    expect(input(new ErrorLog(), '1.2.3')).toContain('Sestavení: neznámé');
  });
});
