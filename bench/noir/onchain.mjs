// Checks the proofs of moved Noir apps on Stellar testnet and writes data/noir-moves.json.
// Usage: node bench/noir/onchain.mjs <results folder from box.sh>. Needs the stellar CLI and a funded identity called exit254.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { keyFromNbls, proofFromNbls } from '../../src/noir.js';
import { CASES } from './cases.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..'), RES = path.resolve(process.argv[2]), NET = ['--source', 'exit254', '--network', 'testnet'];
const rows = (f) => fs.readFileSync(path.join(RES, f), 'utf8').trim().split('\n').map((l) => l.split('\t'));
const cli = (...a) => { const r = spawnSync('stellar', a, { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr.slice(-500)); return { out: r.stdout.trim().split('\n').pop(), tx: (r.stderr.match(/\b[0-9a-f]{64}\b/g) ?? []).pop() }; };
const commit = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'noir-apps.json'))).map((a) => [a.repo, a.commit]));

const build = rows('build.tsv').map(([app, program, result, why]) => ({ repo: app.replace('__', '/'), program, result, ...(why && { why }) }));
const prove = rows('prove.tsv'), proofs = [];
for (const c of CASES) {
  const id = c.repo.replace('/', '__'), got = (k) => prove.find((r) => r[0] === id && r[2] === k)?.[3];
  const row = { repo: c.repo, commit: commit.get(c.repo), program: c.program, rule: c.rule, honest: got('good'), broken: got('bad') };
  if (got('good') === 'proved') {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(RES, `${id}.good`, f)));
    const { proof, signals } = proofFromNbls(read('proof.json'));
    row.constraints = read('report.json').r1cs_constraints;
    row.publicInputs = signals.length;
    row.contract = cli('contract', 'deploy', '--wasm', path.join(ROOT, 'wasm', 'exit254_verifier.wasm'), ...NET, '--', '--vk', JSON.stringify(keyFromNbls(read('vk.json')))).out;
    const verify = (send, s) => cli('contract', 'invoke', '--id', row.contract, ...NET, `--send=${send}`, '--', 'verify', '--proof', JSON.stringify(proof), '--signals', JSON.stringify(s));
    const good = verify('yes', signals);
    Object.assign(row, { tx: good.tx, valid: good.out === 'true', altered: verify('no', [(BigInt(signals[0]) ^ 1n).toString(), ...signals.slice(1)]).out === 'true' });
  }
  console.log(row);
  proofs.push(row);
}
fs.writeFileSync(path.join(ROOT, 'data', 'noir-moves.json'), `${JSON.stringify({ network: 'testnet', builtWith: 'https://github.com/hisoka-io/noir-groth16-bls12-381/tree/acee1e77ba37ffa7e26e27d06a882894ace4e2a6', proofs, build }, null, 1)}\n`);
