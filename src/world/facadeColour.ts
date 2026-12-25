import { Color } from 'three';
import { smoothstep } from '../core/util';

/**
 * Omítky domů, kterým barvu neudávají data. Podle fotografií Mostecké a Na Kampě (Wikimedia Commons): převažuje okrová a
 * smetanová, k tomu lososová, sytější žlutá a světle modrá; šedavé odstíny jen výjimečně (ve stínu vypadaly jako hnědá).
 * Ultra má ke každé vlastní sytější odstín (ultra/houseTones.ts).
 */
export const PLASTER_TONES = ['#e8dcc0', '#f0e3c2', '#e6c99a', '#d9b48a', '#efe6d5', '#cfd8c4', '#e8c8b0', '#f2c4ae', '#f2efe6', '#efdc9f', '#e3d3a8', '#b4c3d6', '#e9d6b9', '#dcc6a0', '#f1dcc8'];

/** Názvy z OSM často označují rodinu odstínů, nikoli stejnojmennou barvu CSS. */
const PLASTER = new Map(Object.entries({
  pink: '#d8aa9d', red: '#af7767', blue: '#8fa5b8', purple: '#a69aaf', green: '#9ea98a',
  yellow: '#dbc88a', orange: '#cf9a70', cyan: '#91b2b5', aqua: '#91b2b5',
  brown: '#a5816d', lime: '#a8ad83', magenta: '#af90a5', fuchsia: '#af90a5',
}));
const ROOF = new Map(Object.entries({
  red: '#a65843', orangered: '#ac6249', orange: '#ad6c4d',
  firebrick: '#9c5342', maroon: '#795047', brown: '#866655', yellow: '#a09064',
  green: '#658c7f', lime: '#658c7f', mint: '#77958a', patina: '#658c7f',
  // Světlá patina, ne žlutozelená z CSS: Letohrádek královny Anny a Rudolfinum.
  lightgreen: '#85a99b', palegreen: '#85a99b',
  blue: '#647a8b', purple: '#73667d',
}));
const ALIASES = new Map(Object.entries({
  sand: '#c9b38a', copper: '#5f8f7d', rust: '#9c5a3c', mint: '#b5d6c0', cream: '#efe3c4',
  ochre: '#c89b4a', terracotta: '#b5654a', brick: '#a0523a', 'light_grey': '#c8c8c4',
  'dark_grey': '#5d5d5a', 'light_brown': '#b08a64', 'dark_brown': '#5a3d2a',
}));
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/;
// Podporované starší zápisy CSS. Krycí vrstva je neprůhledná, případná alfa se ignoruje.
const RGB = /^rgba?\(((?:\d{1,3},){2}\d{1,3}|(?:\d{1,3}%,){2}\d{1,3}%)(?:,\d*\.?\d+)?\)$/;
const HSL = /^hsla?\((\d*\.?\d+,\d*\.?\d+%,\d*\.?\d+%)(?:,\d*\.?\d+)?\)$/;

/** Původní vzorek v sRGB, též pro audit. Neznámá či nejednoznačná značka vrací undefined. */
export function osmColourSample(raw: string): string | undefined {
  return parseSample(normalize(raw));
}

function parseSample(key: string): string | undefined {
  const alias = ALIASES.get(key);
  if (alias) return alias;
  if (HEX.test(key) || Object.hasOwn(Color.NAMES, key)) return key;
  const rgb = RGB.exec(key);
  if (rgb) return `rgb(${rgb[1]})`;
  const hsl = HSL.exec(key);
  if (hsl) return `hsl(${hsl[1]})`;
  return undefined;
}

function normalize(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, '').replace(/^(light|dark)[-_](gr[ae]y|brown)$/, '$1_$2')
    .replace(/^#+/, '#');
}

/** Výpočet mezí pro číselné vzorky; audit je používá i pro nominální CSS barvy. */
export function osmColourLimits(hue: number, chroma: number, roof: boolean) {
  // Teplé pigmenty (okr, losos, tašky) snesou vyšší chroma než azurová nebo fialová.
  // Na hranicích odstínu a chroma nemá jediný krok v hex značce skokově přebarvit materiál.
  const warm = smoothstep(-21, -9, hue) * (1 - smoothstep(63, 75, hue));
  const maxC = roof ? 0.24 + 0.13 * warm : 0.30 + 0.10 * warm;
  const minL = roof ? 0.16 : 0.30 + (0.25 - 0.07 * warm) * smoothstep(0.40, 0.56, chroma);
  return { maxC, minL, maxL: roof ? 0.82 : 0.94 };
}

function materialColour(raw: string, roof: boolean): string | undefined {
  const key = normalize(raw);
  const named = (roof ? ROOF : PLASTER).get(key);
  if (named) return named;
  const sample = parseSample(key);
  if (!sample) return undefined;
  const color = new Color().setStyle(sample, 'srgb');
  const { h, s, l } = color.getHSL({ h: 0, s: 0, l: 0 }, 'srgb');
  // HSL s je vysoké i u skoro bílé omítky. Hlídáme C = max(R,G,B) − min(R,G,B)
  // v sRGB, aby třeba krémová a světle růžová nesplynuly s šedí.
  const c = s * (1 - Math.abs(2 * l - 1));
  const hue = h > 0.5 ? (h - 1) * 360 : h * 360;
  const { maxC, minL, maxL } = osmColourLimits(hue, c, roof);
  const light = Math.max(minL, Math.min(maxL, l));
  if (light === l && c <= maxC) return '#' + color.getHexString('srgb');

  const span = 1 - Math.abs(2 * light - 1);
  // Extrémní červenou krytinu přiblížíme k pálené hlíně, bez přeskoku do jiného odstínu u hrany.
  const clay = roof ? smoothstep(0.48, 0.64, c) * smoothstep(-15, -5, hue) * (1 - smoothstep(7, 17, hue)) : 0;
  color.setHSL(h + (13 - hue) / 360 * clay, Math.min(c, maxC, span) / span, light, 'srgb');
  return '#' + color.getHexString('srgb');
}

// Worker volá společný převod při stavbě obou LOD; ulož výsledek pro značku a povrch,
// nikoli pro dvojici značka + náhradní paleta. Neplatný vstup má stále fallback konkrétního domu.
const facades = new Map<string, string | undefined>();
const roofs = new Map<string, string | undefined>();

export function osmMaterialColour(raw: string, fallback: string, roof = false): string {
  const cache = roof ? roofs : facades;
  if (!cache.has(raw)) cache.set(raw, materialColour(raw, roof));
  return cache.get(raw) ?? fallback;
}

/** Ručně doložený modrý plech pavilonu na Rašínově nábřeží (foto v docs/visuals/barvy-osm.md).
 * Výjimka platí jen, dokud OSM uvádí modrou; nesmí přepsat budoucí změnu nátěru.
 */
export function osmRoofColour(id: number, raw: string, fallback: string): string {
  if (id === 33281716 && normalize(raw) === 'blue') return '#4569a8';
  return osmMaterialColour(raw, fallback, true);
}
