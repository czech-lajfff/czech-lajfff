import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const WORLD_SURFACES = 'tools/data/ground-areas.json.gz';
export const WORLD_TERRAIN = 'public/data/terrain.bin';
const TEXT_EXT = new Set(['.mjs', '.cjs', '.js', '.mts', '.cts', '.ts', '.json', '.geojson', '.txt', '.csv', '.tsv']);

function localTo(root, file) {
  const relative = path.relative(root, file);
  const parts = relative.split(path.sep);
  return !path.isAbsolute(relative) && parts[0] !== '..' && parts[0] !== 'data-raw' && !parts.includes('node_modules');
}

const literal = (node) => node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
const FS = new Set(['fs', 'node:fs', 'fs/promises', 'node:fs/promises']);
const READ = new Set(['readFile', 'readFileSync']);

/** Přímá čtení přes importy FS (včetně aliasů); nesbíráme každou konstantu s cestou ani URL výstupů. */
function fileReaders(source) {
  const functions = new Set(), namespaces = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !FS.has(literal(statement.moduleSpecifier))) continue;
    const { name, namedBindings } = statement.importClause ?? {};
    if (name) namespaces.add(name.text);
    if (!namedBindings) continue;
    if (ts.isNamespaceImport(namedBindings)) namespaces.add(namedBindings.name.text);
    else for (const binding of namedBindings.elements) {
      const original = (binding.propertyName ?? binding.name).text;
      if (READ.has(original)) functions.add(binding.name.text);
      else if (original === 'promises') namespaces.add(binding.name.text);
    }
  }
  return (node) => {
    if (ts.isIdentifier(node)) return functions.has(node.text);
    if (!ts.isPropertyAccessExpression(node) || !READ.has(node.name.text)) return false;
    let base = node.expression;
    if (ts.isPropertyAccessExpression(base) && base.name.text === 'promises') base = base.expression;
    return ts.isIdentifier(base) && namespaces.has(base.text);
  };
}

function fileFromURL(moduleURL, node) {
  if (!node || !ts.isNewExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'URL') return;
  const [relative, base] = node.arguments ?? [];
  const id = literal(relative);
  if (id === undefined || !base || !ts.isPropertyAccessExpression(base) || base.name.text !== 'url') return;
  const meta = base.expression;
  if (!ts.isMetaProperty(meta) || meta.keywordToken !== ts.SyntaxKind.ImportKeyword || meta.name.text !== 'meta') return;
  const url = new URL(id, moduleURL);
  if (url.protocol === 'file:') return fileURLToPath(url);
}

/** SHA-256 z lokálních importů, přímých čtení a výslovně předaných počítaných cest. */
export function hashPipeline(root, entry, inputs = []) {
  root = realpathSync(root);
  const files = new Map(), visited = new Set();

  function visit(file, scanImports) {
    if (!localTo(root, file)) return;
    file = realpathSync(file);
    if (!localTo(root, file)) return; // odkazy mimo repozitář a do vyloučených složek
    const name = path.relative(root, file).split(path.sep).join('/');
    if (!files.has(name)) files.set(name, readFileSync(file));
    if (!scanImports || visited.has(file) || path.extname(file) === '.json') return;
    visited.add(file);

    const moduleURL = pathToFileURL(file);
    const source = ts.createSourceFile(file, files.get(name).toString('utf8'), ts.ScriptTarget.Latest);
    const readsFile = fileReaders(source);
    function followImport(specifier) {
      const id = literal(specifier);
      if (id && (id.startsWith('./') || id.startsWith('../') || id.startsWith('/') || id.startsWith('file:'))) {
        visit(fileURLToPath(new URL(id, moduleURL)), true);
      }
    }
    function walk(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        if (!node.isTypeOnly && !node.importClause?.isTypeOnly) followImport(node.moduleSpecifier);
      } else if (ts.isCallExpression(node)) {
        const arg = node.arguments[0];
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const file = fileFromURL(moduleURL, arg);
          if (file) visit(file, true);
          else followImport(arg);
        } else if (readsFile(node.expression)) {
          const name = literal(arg);
          // Řetězec v FS je relativní ke cwd (kořen repozitáře), URL k modulu.
          const input = name === undefined ? fileFromURL(moduleURL, arg) : path.resolve(root, name);
          if (input) visit(input, false);
        }
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
  }

  visit(path.resolve(root, entry), true);
  for (const input of inputs) visit(path.resolve(root, input), false);

  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    const bytes = files.get(name);
    // I binární soubor může náhodou vypadat jako UTF-8. Konce řádků měníme jen u textových formátů.
    const content = TEXT_EXT.has(path.extname(name)) && isUtf8(bytes)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/g, '\n')) : bytes;
    // Cesta a délka vymezí obsah i v binárních vstupech. Řazení je nezávislé na locale.
    hash.update(JSON.stringify([name, content.length])).update(content);
  }
  return { pipelineHash: hash.digest('hex'), files: files.size };
}

export function worldPipelineHash(inputs = [WORLD_SURFACES, WORLD_TERRAIN]) {
  return hashPipeline(ROOT, 'tools/build-world.mjs', inputs);
}
