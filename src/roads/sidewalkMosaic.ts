// Pouze chodníky, nikoli vozovky, pěší střed náměstí nebo libovolné OSM surface=sett.
// Místní podklady a výjimky: docs/visuals/mozaika.md.
const streets = new Set(['Haštalské náměstí', 'U Obecního dvora', 'Na Příkopě']);
export function mosaicWalk(name?: string): boolean {
  return name !== undefined && streets.has(name);
}

// V souřadnicích pásu: drobné mramorové kostky v rámech o straně 72 cm.
// Spáry i rámy mají vlastní přechod do průměrné barvy, aby se v dálce netřpytily.
export const mosaicGlsl = `
vec2 p = vec2(u, v) / 0.06;
vec2 cell = floor(p);
vec2 frame = mod(cell, 12.0);
float dark = max(step(frame.x, 0.5), step(frame.y, 0.5));
float aa = max(fu, fv);
float ink = mix(dark, 23.0 / 144.0, smoothstep(0.025, 0.12, aa));
vec2 edge = abs(fract(p) - 0.5);
float grout = smoothstep(0.40, 0.50, max(edge.x, edge.y));
float grain = (rh(cell) - 0.5) * 0.18 - 0.27 * grout;
diffuseColor.rgb = mix(vec3(0.51, 0.46, 0.39), vec3(0.12, 0.105, 0.10), ink)
  * (1.0 + grain * (1.0 - smoothstep(0.012, 0.045, aa))); `;

/** Jen doložené hrany: Vodičkova západ a Lazarská jih (foto ŠJů, viz docs/visuals/nastupni-hrany.md). */
export const mosaicPlatform = (id: number): boolean => id === 155559876 || id === 1059218642;
