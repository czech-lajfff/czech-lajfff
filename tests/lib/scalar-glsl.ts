/** skalární GLSL přeložené do JS; vektory jsou Vector3 */
export const scalarGlsl = (src: string) => {
  const [, name, params] = /void (\w+)\(([^)]*)\)/.exec(src)!;
  return new Function(`const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
${src.replace(/void \w+\([^)]*\)/, `function ${name}(${params.split(',').map((q) => q.trim().split(' ').pop()).join(', ')})`).replace(/\bfloat (\w+) =/g, 'let $1 =').replace(/(?<![\w.])(sqrt|abs|min|max)\(/g, 'Math.$1(')}
return ${name};`)();
};
