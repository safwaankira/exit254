// Runs the linter over a folder on disk.
import fs from 'node:fs';
import path from 'node:path';
import { lintProject, templateNames } from './lint-core.js';
import { PKG } from './npm.js';

export * from './lint-core.js';

const SKIP = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.next', 'exit254-out']);

export function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), ext, out); }
    else if (ext.some((x) => e.name.endsWith(x))) out.push(path.join(dir, e.name));
  }
  return out;
}

const slash = (p) => p.replaceAll(path.sep, '/');

/** A folder, in the shape the linter reads. */
export const folder = (root) => ({
  root: slash(path.resolve(root)),
  list: (endings) => walk(path.resolve(root), endings).map(slash),
  read: (f) => fs.readFileSync(f, 'utf8'),
  exists: (f) => fs.existsSync(f),
});

let names;
export function circomlibNames() {
  const lib = folder(path.join(PKG('circomlib'), 'circuits'));
  return (names ??= templateNames(lib.list(['.circom']).map((f) => [f.slice(lib.root.length + 1), lib.read(f)])));
}

/** A folder, or one .circom or .nr file. Noir code is read with the package around it. */
export function lintRepo(root) {
  let at = path.resolve(root);
  const one = fs.statSync(at).isFile() ? slash(at) : '';
  if (one) at = path.dirname(at);
  if (one.endsWith('.circom')) return lintProject({ ...folder(at), list: (ends) => (ends.includes('.circom') ? [one] : []) }, circomlibNames());
  const noir = one.endsWith('.nr') || (walk(at, ['.nr']).length && !walk(at, ['Nargo.toml']).length);
  if (noir) for (let up = at; up !== path.dirname(up); up = path.dirname(up)) if (fs.existsSync(path.join(up, 'Nargo.toml'))) { at = up; break; }
  return lintProject(folder(at), circomlibNames());
}
