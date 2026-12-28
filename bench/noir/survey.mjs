// Reads the Noir code of public Stellar apps and records what ties it to BN254. Runs none of their code.
// Usage: node bench/noir/survey.mjs   (the list is data/noir-apps.json; it is checked again at the same commits)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { lintRepo } from '../../src/lint.js';

const ROOT = path.join(import.meta.dirname, '..', '..'), FILE = path.join(ROOT, 'data', 'noir-apps.json'), SRC = path.join(ROOT, '.exit254', 'noir-src');
const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'pipe'] });
const apps = JSON.parse(fs.readFileSync(FILE)).map(({ repo, commit }) => {
  const dir = path.join(SRC, repo.replace('/', '__'));
  if (!fs.existsSync(path.join(dir, 'Nargo-done'))) {
    fs.rmSync(dir, { recursive: true, force: true });
    git('init', '-q', dir);
    git('-C', dir, 'fetch', '-q', '--depth', '1', `https://github.com/${repo}`, commit);
    git('-C', dir, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', 'FETCH_HEAD');
    fs.writeFileSync(path.join(dir, 'Nargo-done'), '');
  }
  // Copies of the UltraHonk verifier bring test programs of their own. Those are not the app.
  const packs = lintRepo(dir).noir.filter((p) => !/ultrahonk/.test(p.package)), bins = packs.filter((p) => p.type === 'bin');
  const why = [...new Set(packs.flatMap((p) => p.findings.filter((f) => f.level === 'stop' || f.level === 'swap').map((f) => f.what.replace(/^\d+ /, ''))))].sort();
  console.log(repo, packs.length, why.join(', ') || 'nothing found');
  return { repo, commit, programs: bins.length, moves: bins.filter((p) => p.verdict === 'movable').length, blocked: bins.filter((p) => p.verdict === 'stop').length, unread: bins.filter((p) => p.verdict === 'unknown').length, why };
});
fs.writeFileSync(FILE, `[\n${apps.map((a) => `  ${JSON.stringify(a)}`).join(',\n')}\n]\n`);
