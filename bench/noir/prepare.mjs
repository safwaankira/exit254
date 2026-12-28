// Moves the Noir programs of the surveyed apps and packs them for the cloud machine that has nbls.
// Usage: node bench/noir/survey.mjs, then node bench/noir/prepare.mjs <work folder>
import fs from 'node:fs';
import path from 'node:path';
import { lintRepo } from '../../src/lint.js';
import { moveNoir } from '../../src/noir-move.js';
import { CASES, toml } from './cases.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..'), work = path.resolve(process.argv[2] ?? 'noir-work'), list = [];
for (const { repo } of JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'noir-apps.json')))) {
  const id = repo.replace('/', '__'), src = path.join(ROOT, '.exit254', 'noir-src', id), packs = lintRepo(src).noir;
  // Vendored verifiers bring test programs of their own. Those are not the app.
  const can = packs.filter((p) => p.type === 'bin' && p.verdict === 'movable' && !/ultrahonk/.test(p.package));
  if (!can.length) continue;
  moveNoir(src, path.join(work, id), packs);
  for (const p of can) list.push(`${id} ${p.package}`);
}
fs.writeFileSync(path.join(work, 'build.txt'), `${list.join('\n')}\n`);
const cases = CASES.flatMap((c) => ['good', 'bad'].map((k) => {
  const id = c.repo.replace('/', '__'), file = `${id}.${k}.toml`;
  fs.writeFileSync(path.join(work, file), toml(c[k]));
  return `${id} ${c.program} ${k} ${file}`;
}));
fs.writeFileSync(path.join(work, 'prove.txt'), `${cases.join('\n')}\n`);
console.log(`${list.length} programs from ${new Set(list.map((l) => l.split(' ')[0])).size} apps to build, ${cases.length} proofs to try. In ${work}`);
