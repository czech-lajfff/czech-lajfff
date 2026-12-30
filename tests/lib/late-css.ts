import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';

const read = (file: string) => readFileSync(file, 'utf8');
const isLocal = (value: string) => value.startsWith('.');
const stylesIn = (text: string) => Array.from(text.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/g), match => match[1]);
const htmlLinks = (html: string, tag: string, role: string, value: string, attr: string) => Array.from(
  html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'gi')), match => match[0],
).filter(node => new RegExp(`\\b${role}=["']${value}["']`, 'i').test(node))
  .flatMap(node => new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i').exec(node)?.[1] ?? []);

export const htmlStyles = (html: string) => htmlLinks(html, 'link', 'rel', 'stylesheet', 'href');

function staticImports(file: string) {
  const script = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest);
  return script.statements.flatMap(node => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause, named = clause?.namedBindings;
      if (clause?.isTypeOnly || (!clause?.name && named && ts.isNamedImports(named) &&
        named.elements.length && named.elements.every(element => element.isTypeOnly))) return [];
    } else if (!(ts.isExportDeclaration(node) && !node.isTypeOnly)) return [];
    return node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) ? [node.moduleSpecifier.text] : [];
  });
}

/** Statické CSS hrany včetně reexportů, typy a vnořené import() CSS nestrhávají. */
function styleGraph() {
  const edges = new Map<string, string[]>();
  function visit(file: string, seen: Set<string>, css: Set<string>) {
    if (seen.has(file)) return;
    seen.add(file);
    const isCss = file.endsWith('.css');
    if (isCss) css.add(file);
    else if (!/\.(?:ts|mjs|js)$/.test(file)) return;
    if (!edges.has(file)) {
      edges.set(file, (isCss ? stylesIn(read(file)) : staticImports(file))
        .filter(isLocal).map(specifier => {
          const base = resolve(dirname(file), specifier);
          return [base, `${base}.ts`, `${base}.mjs`, resolve(base, 'index.ts')]
            .find(candidate => /\.(?:ts|mjs|js|css)$/.test(candidate) && existsSync(candidate));
        }).filter(candidate => candidate !== undefined));
    }
    for (const dependency of edges.get(file) ?? []) visit(dependency, seen, css);
  }
  return (files: string[]) => {
    const css = new Set<string>(), seen = new Set<string>();
    for (const file of files) visit(file, seen, css);
    return css;
  };
}

export const entryOnlyCss = ['src/ui/versionNotice.css', 'src/benchmark/flight.css'];

export function inspectLateCss(root = process.cwd()) {
  const html = read(resolve(root, 'index.html'));
  const config = ts.createSourceFile('vite.config.ts', read(resolve(root, 'vite.config.ts')), ts.ScriptTarget.Latest);
  const declaration = config.statements.flatMap(node => ts.isVariableStatement(node)
    ? [...node.declarationList.declarations] : []).find(node => node.name.getText(config) === 'lateModules');
  if (!declaration?.initializer || !ts.isArrayLiteralExpression(declaration.initializer)) {
    throw new Error('Ve vite.config.ts chybí seznam lateModules');
  }
  const styles = styleGraph();
  const entry = styles([...htmlStyles(html), ...htmlLinks(html, 'script', 'type', 'module', 'src')]
    .map(file => resolve(root, file)));
  const modules = declaration.initializer.elements.map(node => {
    if (!ts.isStringLiteralLike(node)) throw new Error('Neznámá položka lateModules');
    const name = node.text;
    // Virtuální datové moduly Vite skládá výhradně z JSON a slovníků.
    if (name === 'parking-zones' || name === '\0i18n-cs' || name === '\0i18n-en') return { name, css: [] };
    const file = name.startsWith('/@') ? resolve(root, 'node_modules', name.slice(1))
      : name.startsWith('/') ? resolve(root, 'src', name.slice(1)) : resolve(root, 'src/data', name);
    if (!existsSync(file)) throw new Error(`Modul z lateModules nenalezen: ${relative(root, file)}`);
    return { name, css: [...styles([file])] };
  });
  return { entry, modules };
}
