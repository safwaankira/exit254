// Checks Noir proofs on Stellar testnet with the ordinary BLS12-381 verifier.
// The proofs are the ones nbls publishes in sol/fixtures (MIT or Apache-2.0). We did not make them.
// Usage: node scripts/noir-testnet.mjs <clone of hisoka-io/noir-groth16-bls12-381>. Needs the stellar CLI and a funded identity called exit254.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { keyFromNbls, proofFromNbls } from '../src/noir.js';

const ROOT = path.join(import.meta.dirname, '..'), NBLS = process.argv[2], DIR = path.join(NBLS, 'sol', 'fixtures'), NET = ['--source', 'exit254', '--network', 'testnet'];
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p)));
const cli = (...a) => { const r = spawnSync('stellar', a, { encoding: 'utf8' }); return { ok: r.status === 0, out: r.stdout.trim().split('\n').pop(), err: r.stderr, tx: (r.stderr.match(/\b[0-9a-f]{64}\b/g) ?? []).pop() }; };
const out = { network: 'testnet', source: 'https://github.com/hisoka-io/noir-groth16-bls12-381', commit: spawnSync('git', ['-C', NBLS, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(), programs: [] };
for (const name of fs.readdirSync(DIR).sort()) {
  const key = keyFromNbls(read(name, 'vk.json')), { proof, signals } = proofFromNbls(read(name, 'proof.json'));
  const report = fs.existsSync(path.join(DIR, name, 'report.json')) ? read(name, 'report.json') : {};
  const row = { name, constraints: report.r1cs_constraints, publicInputs: signals.length };
  const d = cli('contract', 'deploy', '--wasm', path.join(ROOT, 'wasm', 'exit254_verifier.wasm'), ...NET, '--', '--vk', JSON.stringify(key));
  if (!d.ok) out.programs.push({ ...row, error: d.err.trim().split('\n').pop() });
  else {
    const verify = (send, p, s) => cli('contract', 'invoke', '--id', d.out, ...NET, `--send=${send}`, '--', 'verify', '--proof', JSON.stringify(p), '--signals', JSON.stringify(s));
    const good = verify('yes', proof, signals), bad = signals.length ? verify('no', proof, [(BigInt(signals[0]) ^ 1n).toString(), ...signals.slice(1)]) : verify('no', { ...proof, c: proof.a }, signals);
    out.programs.push({ ...row, contract: d.out, tx: good.tx, valid: good.ok ? good.out === 'true' : null, altered: bad.ok ? bad.out === 'true' : null, ...(!good.ok && { error: good.err.trim().slice(-300) }) });
  }
  console.log(out.programs.at(-1));
}
fs.writeFileSync(path.join(ROOT, 'data', 'noir.json'), `${JSON.stringify(out, null, 2)}\n`);
