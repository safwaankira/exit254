// node bench/run.mjs            rebuild data/apps.json from 12 public Stellar repos
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { move, proveMoved } from '../src/move.js';
import { prove } from '../src/circuits.js';
import { encoder } from '../src/encode.js';
import { RECIPES } from './recipes.mjs';

const ROOT = path.join(import.meta.dirname, '..'), WORK = path.join(ROOT, '.exit254', 'bench');
const only = process.argv[2];
const repos = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'repos.json')));
fs.mkdirSync(path.join(WORK, 'proofs'), { recursive: true });
const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'ignore'] });
const apps = [];

for (const { repo, commit } of repos) {
  if (only && !repo.includes(only)) continue;
  const src = path.join(WORK, 'src', repo.replace('/', '__'));
  if (!fs.existsSync(src)) {
    fs.mkdirSync(src, { recursive: true });
    git('-C', src, 'init', '-q');
    git('-C', src, 'fetch', '-q', '--depth', '1', `https://github.com/${repo}`, commit);
    git('-C', src, 'checkout', '-q', 'FETCH_HEAD');
  }
  const r = move(src, path.join(WORK, 'out', repo.replace('/', '__')));
  const app = { repo, commit, circuits: [], code: r.code.map(({ file, line, lines, what }) => ({ file, line, lines, what })) };
  for (const c of r.circuits) {
    // Test helpers and bundled samples are not the app.
    if (/(^|\/)tests?\//.test(c.main) || /(^|\/)(test_|probe_)/.test(c.main)) continue;
    const row = { circuit: c.main, verdict: c.verdict };
    if (c.after) Object.assign(row, { before: c.before.constraints ?? null, after: c.after.constraints ?? null });
    if (c.verdict === 'broken-before') row.error = c.before.error;
    const stops = c.findings.filter((f) => f.level === 'stop');
    if (c.verdict === 'stop') row.stops = stops.map(({ file, line, what }) => ({ file, line, what }));
    const recipe = RECIPES[`${repo}:${c.main}`]?.();
    if (recipe && c.verdict === 'moved') {
      const p = proveMoved(c, recipe.ok);
      let refused = false;
      try { prove(c.after.wasm, path.join(c.dir, 'test.zkey'), recipe.bad, c.dir); } catch { refused = true; }
      Object.assign(row, { rule: recipe.rule, proof: p.valid, refusesBad: refused });
      const e = encoder('bls12381');
      fs.writeFileSync(path.join(WORK, 'proofs', `${repo.replace('/', '__')}__${c.name}.json`), JSON.stringify({ key: `${repo}:${c.main}`, vk: e.vk(p.vk), proof: e.proof(p.proof), signals: p.signals }, null, 1));
    }
    app.circuits.push(row);
    console.log(repo, c.main, c.verdict, row.proof === undefined ? '' : `proof ${row.proof}, bad refused ${row.refusesBad}`);
  }
  apps.push(app);
}
if (!only) fs.writeFileSync(path.join(ROOT, 'data', 'apps.json'), JSON.stringify(apps, null, 1));
