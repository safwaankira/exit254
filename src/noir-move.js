// Moves the Noir programs of a project: swaps the hash, drops a spelling Noir 1.0 no longer reads, and leaves the rest as it was.
import fs from 'node:fs';
import path from 'node:path';
import { strip, swapPoseidon2 } from './lint-core.js';
import { walk } from './lint.js';

const NAME = 'exit254_poseidon2', OURS = path.join(import.meta.dirname, '..', 'noir', NAME);

/** Copies every Noir package into `out`, moving the ones that can move. Returns the files it changed. */
export function moveNoir(root, out, packages) {
  if (!packages.length) return [];
  const changed = [], touched = new Set();
  const homes = walk(root, ['Nargo.toml']).map((f) => path.dirname(f)).sort((a, b) => b.length - a.length);
  const copy = (f, text) => { const to = path.join(out, path.relative(root, f)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text ?? fs.readFileSync(f)); };
  for (const f of walk(root, ['.nr'])) {
    const src = fs.readFileSync(f, 'utf8'), home = homes.find((h) => f.startsWith(h + path.sep));
    // A project's own copy of the Poseidon library stays as it is. Programs stop using it instead.
    if (home && /^\s*name\s*=\s*"poseidon"/m.test(fs.readFileSync(path.join(home, 'Nargo.toml'), 'utf8'))) { copy(f); continue; }
    const hash = swapPoseidon2(src);
    // Noir 1.0 dropped the "dep::" in front of package names. nbls needs 1.0.
    const next = (hash ?? src).replace(/(?<!::)\bdep::(?=\w)/g, '');
    copy(f, next);
    if (next === src) continue;
    if (hash) touched.add(home);
    const old = src.split('\n');
    changed.push({ file: path.relative(root, f).replaceAll(path.sep, '/'), lines: next.split('\n').filter((l, i) => l !== old[i]).length });
  }
  for (const f of walk(root, ['Nargo.toml', 'Prover.toml'])) {
    const home = path.dirname(f);
    if (!touched.has(home) || !f.endsWith('Nargo.toml')) { copy(f); continue; }
    const at = path.relative(path.join(out, path.relative(root, home)), path.join(out, NAME)).replaceAll(path.sep, '/');
    let s = fs.readFileSync(f, 'utf8');
    if (!/^\s*\[dependencies\]/m.test(s)) s = `${s.trimEnd()}\n\n[dependencies]\n`;
    s = s.replace(/^\s*\[dependencies\][^\n]*/m, (m) => `${m}\n${NAME} = { path = "${at}" }`);
    // The outside Poseidon package goes too, unless something else in it is still used.
    const mine = walk(path.join(out, path.relative(root, home)), ['.nr']).some((x) => /\bposeidon::/.test(strip(fs.readFileSync(x, 'utf8'))));
    if (!mine) s = s.replace(/^\s*poseidon\s*=\s*\{[^}]*\}[^\n]*\n?/m, '');
    copy(f, s);
  }
  if (touched.size) fs.cpSync(OURS, path.join(out, NAME), { recursive: true });
  return changed;
}
