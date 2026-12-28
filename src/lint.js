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

export const lintRepo = (root) => lintProject(folder(root), circomlibNames());
