// Jeden druhý pokus s čerstvou adresou pro vyjmenované odložené moduly (vite.config.ts).
// Prohlížeč si neúspěšné načtení modulu pamatuje po celou dobu stránky, takže stejná adresa by už nepomohla.
// Rolldown (Vite 8) nemá hook renderDynamicImport: obalíme hotové `import("./chunk.js")` v `renderChunk`, tedy ještě
// před výpočtem otisků souborů. Místa hledáme v syntaktickém stromu, takže řetězce a komentáře zůstanou. Zdrojové mapy
// sestavení nevydává (`build.sourcemap` je vypnuté).
import { posix } from 'node:path';
import type { Plugin } from 'vite';

interface Node { type: string; start: number; end: number; [key: string]: unknown }
interface Chunk { facadeModuleId: string | null; moduleIds: readonly string[] }

const WRAPPER = '((path) => import(path).catch(() => { const url = new URL(path, import.meta.url); '
  + 'url.searchParams.set("retry", String(performance.now())); return import(url.href); }))';

function walk(value: unknown, visit: (node: Node) => void): void {
  if (!value || typeof value !== 'object') return;
  if (!Array.isArray(value) && typeof (value as Node).type === 'string') visit(value as Node);
  for (const child of Object.values(value)) walk(child, visit);
}

function literal(value: unknown): string | null {
  const node = value as { type?: string; value?: unknown; expressions?: unknown[]; quasis?: { value: { cooked?: string } }[] } | null;
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions!.length === 0) return node.quasis![0]!.value.cooked ?? null;
  return null;
}

const unwrap = (node: Node) => {
  while (node.type === 'ParenthesizedExpression') node = node.expression as Node;
  return node;
};

const isProperty = (node: Node, name: string) => node.type === 'MemberExpression'
  && ((node.property as Node).name === name || literal(node.property) === name);

/**
 * Náš obal po minifikaci: `((p) => import(p).catch(() => …set("retry", …), import(url.href)))("./chunk.js")`.
 * Vrací cíl jen u obalu, který po chybě opravdu zkusí novou adresu; jiné volání funkce se jménem chunku nestačí.
 */
function retriedSpecifier(call: Node): string | null {
  const wrapper = unwrap(call.callee as Node);
  const params = wrapper.params as Node[] | undefined, args = call.arguments as unknown[];
  if (wrapper.type !== 'ArrowFunctionExpression' || params?.length !== 1 || args.length !== 1) return null;
  const path = params[0]!.name;
  const attempt = unwrap(wrapper.body as Node);
  if (attempt.type !== 'CallExpression' || !isProperty(attempt.callee as Node, 'catch')) return null;
  const first = unwrap((attempt.callee as Node).object as Node), handler = (attempt.arguments as Node[])[0];
  if (first.type !== 'ImportExpression' || (first.source as Node).name !== path || !handler?.body) return null;
  let fresh = false, again = false;
  walk(handler.body, node => {
    if (node.type === 'CallExpression' && isProperty(node.callee as Node, 'set')
      && literal((node.arguments as unknown[])[0]) === 'retry') fresh = true;
    if (node.type === 'ImportExpression' && isProperty(node.source as Node, 'href')) again = true;
  });
  return fresh && again ? literal(args[0]) : null;
}

/** Cíl relativního importu jako jméno souboru ve výstupu. */
const targetOf = (from: string, specifier: string) => posix.join(posix.dirname(from), specifier);

export function retryLateImports(lateModules: readonly string[]): Plugin {
  const isLate = (id: string) => lateModules.some(path => id.replaceAll('\\', '/').endsWith(path));
  // Vstupní modul chunku; sdílený chunk bez vstupu posuzujeme podle obsahu. Jinak by se obalil i `Game`,
  // do kterého Rolldown přibalil staticky použitý odložený modul.
  const isLateChunk = (chunk: Chunk | undefined) => !!chunk
    && (chunk.facadeModuleId ? isLate(chunk.facadeModuleId) : chunk.moduleIds.some(isLate));
  return {
    name: 'retry-late-imports',
    apply: 'build',
    api: { isLate },
    renderChunk(code, chunk, _options, meta) {
      const edits: { start: number; end: number; text: string }[] = [];
      walk(this.parse(code), node => {
        if (node.type !== 'ImportExpression') return;
        const specifier = literal(node.source);
        if (!specifier?.startsWith('.') || !isLateChunk(meta.chunks[targetOf(chunk.fileName, specifier)])) return;
        edits.push({ start: node.start, end: node.end, text: `${WRAPPER}(${JSON.stringify(specifier)})` });
      });
      if (!edits.length) return null;
      let result = code;
      for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) result = result.slice(0, start) + text + result.slice(end);
      return { code: result, map: null };
    },
    // Kontrola hotového výstupu: kdyby se změnil tvar, který hledáme, sestavení musí spadnout, ne tiše projít.
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const targets = chunk.dynamicImports.filter(file => {
          const target = bundle[file];
          return target?.type === 'chunk' && isLateChunk(target);
        });
        if (!targets.length) continue;
        const bare = new Set<string>(), wrapped = new Set<string>();
        walk(this.parse(chunk.code), node => {
          let found = bare, specifier: string | null = null;
          if (node.type === 'ImportExpression') specifier = literal(node.source);
          else if (node.type === 'CallExpression') { specifier = retriedSpecifier(node); found = wrapped; }
          if (specifier?.startsWith('.')) found.add(targetOf(chunk.fileName, specifier));
        });
        for (const file of targets) {
          if (bare.has(file) || !wrapped.has(file)) this.error(`retry-late-imports: ${chunk.fileName} načítá ${file} bez druhého pokusu.`);
        }
      }
    },
  };
}
