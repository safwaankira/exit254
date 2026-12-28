// Deploys the Exit254 verifier once per proven circuit and has testnet check the proof.
// Adds contract and transaction to data/apps.json. Run after bench/run.mjs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.join(import.meta.dirname, '..'), P = path.join(ROOT, '.exit254/bench/proofs'), DATA = path.join(ROOT, 'data/apps.json');
const NET = ['--source', 'exit254', '--network', 'testnet'];
const run = (...a) => { const r = spawnSync('stellar', a, { encoding: 'utf8' }); return { ok: r.status === 0, out: r.stdout.trim().split('\n').pop(), err: r.stderr, tx: (r.stderr.match(/\b[0-9a-f]{64}\b/g) ?? []).pop() }; };
const apps = JSON.parse(fs.readFileSync(DATA));
for (const f of fs.readdirSync(P)) {
  const { key, vk, proof, signals } = JSON.parse(fs.readFileSync(path.join(P, f))), [repo, circuit] = key.split(':');
  const row = apps.find((a) => a.repo === repo)?.circuits.find((c) => c.circuit === circuit);
  if (!row?.proof || row.tx) continue;
  const d = run('contract', 'deploy', '--wasm', path.join(ROOT, 'wasm/exit254_verifier.wasm'), ...NET, '--', '--vk', JSON.stringify(vk));
  if (!d.ok) throw new Error(d.err);
  const verify = (s, send) => run('contract', 'invoke', '--id', d.out, ...NET, `--send=${send}`, '--', 'verify', '--proof', JSON.stringify(proof), '--signals', JSON.stringify(s));
  const good = verify(signals, 'yes'), changed = verify([(BigInt(signals[0]) + 1n).toString(), ...signals.slice(1)], 'no');
  if (good.out !== 'true' || changed.out !== 'false') throw new Error(`${key}: good ${good.out} changed ${changed.out}\n${good.err}`);
  Object.assign(row, { verifier: d.out, tx: good.tx });
  console.log(key, d.out, good.tx);
  fs.writeFileSync(DATA, JSON.stringify(apps, null, 1));
}
