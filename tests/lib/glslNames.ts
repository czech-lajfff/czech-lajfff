// Kontrola nedeklarovaných jmen v GLSL bez prohlížeče a bez překladače: předzpracování (#include, #if, makra)
// a průchod tokenů s rozsahy platnosti. Typy a počty argumentů nekontroluje.
import * as THREE from 'three';

const words = (s: string) => s.trim().split(/\s+/);
const TYPES = words(`void float int uint bool vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4
  mat2 mat3 mat4 mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 sampler2D sampler3D samplerCube
  sampler2DShadow samplerCubeShadow sampler2DArray sampler2DArrayShadow isampler2D isampler3D isamplerCube
  isampler2DArray usampler2D usampler3D usamplerCube usampler2DArray`);
const KEYWORDS = new Set(words(`const uniform attribute varying in out inout flat smooth centroid invariant highp mediump lowp
  precision layout struct if else for while do switch case default break continue return discard true false`));
const BUILTINS = words(`radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2
  sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod modf min max clamp mix step smoothstep isnan isinf
  floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat length distance dot cross normalize faceforward reflect
  refract matrixCompMult outerProduct transpose determinant inverse lessThan lessThanEqual greaterThan greaterThanEqual
  equal notEqual any all not textureSize texture textureProj textureLod textureOffset texelFetch texelFetchOffset
  textureProjOffset textureLodOffset textureProjLod textureProjLodOffset textureGrad textureGradOffset textureProjGrad
  textureProjGradOffset dFdx dFdy fwidth texture2D textureCube texture2DProj texture2DLodEXT textureCubeLodEXT
  texture2DProjLodEXT texture2DGradEXT packSnorm2x16 unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16
  unpackHalf2x16 gl_Position gl_PointSize gl_VertexID gl_InstanceID gl_FragCoord gl_FrontFacing gl_PointCoord gl_FragDepth
  gl_FragColor gl_FragDepthEXT gl_DrawID UNROLLED_LOOP_INDEX`);
/** to, co k materiálu přidává three.js (WebGLProgram) */
const PREFIX = `
#ifdef USE_COLOR
attribute vec3 color;
#endif
uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix, viewMatrix; uniform mat3 normalMatrix;
uniform vec3 cameraPosition; uniform bool isOrthographic; uniform sampler2D dfgLUT; attribute vec3 position, normal; attribute vec2 uv, uv1, uv2, uv3;
attribute mat4 instanceMatrix; attribute vec3 instanceColor;
vec4 linearToOutputTexel(vec4 v) { return v; } vec3 toneMapping(vec3 c) { return c; } float luminance(vec3 c) { return 0.0; }
`;
const CONSTANTS = Object.fromEntries(words(`NUM_DIR_LIGHTS NUM_SPOT_LIGHTS NUM_POINT_LIGHTS NUM_HEMI_LIGHTS NUM_RECT_AREA_LIGHTS
  NUM_DIR_LIGHT_SHADOWS NUM_SPOT_LIGHT_SHADOWS NUM_POINT_LIGHT_SHADOWS NUM_SPOT_LIGHT_MAPS NUM_SPOT_LIGHT_COORDS
  NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS NUM_CLIPPING_PLANES UNION_CLIPPING_PLANES`).map((n) => [n, /RECT|CLIPPING/.test(n) ? '0' : '1']));

interface Macro { args: string[] | null; body: string[] }
const lex = (s: string): string[] => s.match(/0[xX][0-9a-fA-F]+[uU]?|[A-Za-z_]\w*|\d*\.?\d+(?:[eE][+-]?\d+)?[uU]?|&&|\|\||<<=?|>>=?|[=!<>+\-*/%&|^]=|\+\+|--|##|\S/g) ?? [];
const isName = (t: string | undefined): t is string => !!t && /^[A-Za-z_]/.test(t);

function include(src: string): string {
  return src.replace(/^[ \t]*#include +<(\w+)>/gm, (_, name: string) => {
    const chunk = (THREE.ShaderChunk as Record<string, string>)[name];
    if (chunk === undefined) throw new Error(`neznámý #include <${name}>`);
    return include(chunk);
  });
}

/** `from` je pozice za jménem makra; vrátí argumenty a pozici za závorkou */
function callArgs(tokens: string[], from: number): { args: string[][]; end: number } | null {
  if (tokens[from] !== '(') return null;
  const args: string[][] = [[]];
  for (let i = from + 1, depth = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === ')' && !depth) return { args, end: i + 1 };
    if (t === ',' && !depth) { args.push([]); continue; }
    if (t === '(') depth++; else if (t === ')') depth--;
    args[args.length - 1].push(t);
  }
  return null;
}

function expand(tokens: string[], macros: Map<string, Macro>, used = new Set<string>()): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], m = macros.get(t);
    if (!m || used.has(t)) { out.push(t); continue; }
    let body = m.body;
    if (m.args) {
      const call = callArgs(tokens, i + 1);
      if (!call) { out.push(t); continue; }
      const values = call.args.map((a) => expand(a, macros, used));
      body = body.flatMap((b) => { const k = m.args!.indexOf(b); return k < 0 ? [b] : values[k] ?? []; });
      i = call.end - 1;
    }
    for (const x of expand(body, macros, new Set([...used, t]))) out.push(x);
  }
  return out;
}

function condition(expression: string, macros: Map<string, Macro>): boolean {
  const known = expression.replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, a: string, b: string) => (macros.has(a ?? b) ? '1' : '0'));
  const js = expand(lex(known), macros).map((t) => t.replace(/^[A-Za-z_]\w*$/, '0').replace(/[uU]$/, '')).join(' ');
  return !!new Function(`return (${js || '0'});`)();
}

function preprocess(src: string, defines: Record<string, string>): string[] {
  const macros = new Map<string, Macro>(Object.entries({ ...CONSTANTS, ...defines }).map(([k, v]) => [k, { args: null, body: lex(String(v)) }]));
  const out: string[] = [];
  /** pro každé otevřené #if: kreslí se větev a byla už některá vybrána */
  const stack: { on: boolean; done: boolean; outer: boolean }[] = [];
  let pending: string[] = [];
  const flush = () => { for (const t of expand(pending, macros)) out.push(t); pending = []; };
  const text = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '').replace(/\\\r?\n/g, ' ');
  for (const line of text.split('\n')) {
    const d = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line);
    const on = !stack.length || stack[stack.length - 1].on;
    if (!d) { if (on) for (const t of lex(line)) pending.push(t); continue; }
    const [, word, rest] = d;
    if (word === 'if' || word === 'ifdef' || word === 'ifndef') {
      const yes = on && (word === 'if' ? condition(rest, macros) : macros.has(rest) === (word === 'ifdef'));
      stack.push({ on: yes, done: yes, outer: on });
    } else if (word === 'elif' || word === 'else') {
      const s = stack[stack.length - 1];
      s.on = s.outer && !s.done && (word === 'else' || condition(rest, macros));
      s.done ||= s.on;
    } else if (word === 'endif') stack.pop();
    else if (on && (word === 'define' || word === 'undef')) {
      flush();
      const def = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(rest)!;
      if (word === 'undef') macros.delete(def[1]);
      else macros.set(def[1], { args: def[2] ? def[3].split(',').map((a) => a.trim()).filter(Boolean) : null, body: lex(def[4]) });
    }
  }
  flush();
  return out;
}

/** Jména použitá dřív, než jsou (v platném rozsahu) deklarovaná. */
export function undeclared(source: string, defines: Record<string, string> = {}): string[] {
  const t = preprocess(include(PREFIX + source), defines);
  const types = new Set(TYPES), scopes = [new Set(BUILTINS)], missing = new Set<string>();
  const declare = (name: string) => scopes[scopes.length - 1].add(name);
  const use = (name: string) => { if (!types.has(name) && !KEYWORDS.has(name) && !scopes.some((s) => s.has(name))) missing.add(name); };
  let i = 0;
  /** projde výraz po první ukončovací znak mimo závorky */
  const expression = (stop: string) => {
    for (let depth = 0; i < t.length; i++) {
      const x = t[i];
      if (!depth && stop.includes(x)) return;
      if (x === '(' || x === '[') depth++;
      else if (x === ')' || x === ']') depth--;
      else if (isName(x) && t[i - 1] !== '.') use(x);
    }
  };
  /** jedno jméno deklarace včetně rozměru pole a počáteční hodnoty */
  const declarator = () => {
    declare(t[i++]);
    while (t[i] === '[') { i++; expression(']'); i++; }
    if (t[i] === '=') { i++; expression(',;)'); }
  };
  const block = () => {
    /** funkce otevírá rozsah parametrů už před tělem a s koncem těla ho zavře */
    const bodies: boolean[] = [];
    let params = false;
    while (i < t.length) {
      const x = t[i];
      if (x === '{') { scopes.push(new Set()); bodies.push(params); params = false; i++; }
      else if (x === '}') { scopes.pop(); if (bodies.pop()) scopes.pop(); i++; }
      else if (x === 'layout') { i++; while (t[i] !== ')') i++; i++; }
      else if (x === 'struct') {
        const name = t[++i];
        types.add(name);
        while (t[i] !== '}') i++;
        i++;
        if (isName(t[i])) declarator();
      } else if (x === 'uniform' && t[i + 2] === '{') { // blok uniforem: členy jsou globální
        for (i += 3; t[i] !== '}'; i++) if (t[i + 1] === ';' || t[i + 1] === '[') declare(t[i]);
        i++;
      } else if (types.has(x) && (isName(t[i + 1]) || t[i + 1] === '[')) {
        i++;
        while (t[i] === '[') { i++; expression(']'); i++; }
        if (!isName(t[i])) continue; // konstruktor pole: float[2](…)
        if (t[i + 1] === '(') {
          declare(t[i]);
          scopes.push(new Set());
          for (i += 2; t[i] !== ')'; i++) if (isName(t[i]) && !types.has(t[i]) && !KEYWORDS.has(t[i])) declare(t[i]);
          i++;
          if (t[i] === ';') { scopes.pop(); i++; } else params = true;
          continue;
        }
        declarator();
        while (t[i] === ',') { i++; declarator(); }
      } else { if (isName(x) && t[i - 1] !== '.') use(x); i++; }
    }
  };
  block();
  return [...missing];
}
