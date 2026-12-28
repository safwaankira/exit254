// Runs the small app on Stellar testnet, before and after the move.
// Needs the stellar CLI with two funded testnet identities: exit254 and payee254.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { prove, snarkjs, compile } from '../src/circuits.js';
import { encoder } from '../src/encode.js';
import { inputs } from '../examples/quiet-limit/client/quiet-limit.js';

const ROOT = path.join(import.meta.dirname, '..'), WORK = path.join(ROOT, '.exit254', 'testnet');
fs.mkdirSync(WORK, { recursive: true });
const NET = ['--network', 'testnet'];
const cli = (...a) => execFileSync('stellar', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop();
function send(...a) {
  const r = spawnSync('stellar', a, { encoding: 'utf8' });
  const tx = (r.stderr.match(/\b[0-9a-f]{64}\b/g) ?? []).pop() ?? null;
  return { ok: r.status === 0, out: r.stdout.trim(), err: r.stderr, tx };
}
const me = cli('keys', 'address', 'exit254'), payee = cli('keys', 'address', 'payee254');
const xlm = cli('contract', 'id', 'asset', '--asset', 'native', ...NET);

function hash(curve) {
  const f = path.join(WORK, `h-${curve}`, 'h.circom');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, 'pragma circom 2.1.6;\ninclude "circomlib/circuits/poseidon.circom";\ncomponent main = Poseidon(3);\n');
  const c = compile(f, curve, path.dirname(f));
  return (v) => {
    const [i, w, j] = ['i.json', 'w.wtns', 'w.json'].map((x) => path.join(path.dirname(f), x));
    fs.writeFileSync(i, JSON.stringify({ inputs: v.map(String) }));
    snarkjs('wtns', 'calculate', c.wasm, i, w);
    snarkjs('wtns', 'export', 'json', w, j);
    return BigInt(JSON.parse(fs.readFileSync(j))[1]);
  };
}

const result = { network: 'testnet', payee, apps: [] };
for (const [curve, dir, wasm] of [['bn128', 'quiet-limit', 'quiet_limit_bn254.wasm'], ['bls12381', 'quiet-limit-moved', 'quiet_limit_bls12_381.wasm']]) {
  const keys = path.join(ROOT, 'examples', dir, 'keys'), e = encoder(curve), out = path.join(WORK, curve);
  fs.mkdirSync(out, { recursive: true });
  const vk = e.vk(JSON.parse(fs.readFileSync(path.join(keys, 'vk.json'))));
  const input = inputs(hash(curve), { payee, limit: 50_000_000, salt: 987654321, amount: 40_000_000, paymentId: 1 });
  const { proof } = prove(path.join(keys, 'quiet_limit.wasm'), path.join(keys, 'test.zkey'), input, out);
  const deploy = send('contract', 'deploy', '--wasm', path.join(ROOT, 'wasm', wasm), '--source', 'exit254', ...NET, '--', '--owner', me, '--token', xlm, '--vk', JSON.stringify(vk));
  if (!deploy.ok) throw new Error(deploy.err);
  const id = deploy.out.split('\n').pop();
  const call = (...a) => send('contract', 'invoke', '--id', id, '--source', 'exit254', ...NET, '--send=yes', '--', ...a);
  const fund = send('contract', 'invoke', '--id', xlm, '--source', 'exit254', ...NET, '--send=yes', '--', 'transfer', '--from', me, '--to', id, '--amount', '200000000');
  const allow = call('allow', '--commitment', String(input.commitment));
  const args = (amount) => ['pay', '--commitment', String(input.commitment), '--payee', payee, '--amount', String(amount), '--payment_id', '1', '--proof', JSON.stringify(e.proof(proof))];
  const more = call(...args(40_000_001));
  const paid = call(...args(40_000_000));
  const again = call(...args(40_000_000));
  if (!fund.ok || !allow.ok || !paid.ok) throw new Error(paid.err + allow.err + fund.err);
  if (more.ok || again.ok) throw new Error('something that must fail went through');
  const why = (r) => r.err.match(/Error\(Contract, #(\d+)\)/)?.[1];
  result.apps.push({ curve, contract: id, deploy: deploy.tx, allow: allow.tx, pay: paid.tx, higherAmount: `refused, contract error ${why(more)} (BadProof)`, sameAgain: `refused, contract error ${why(again)} (AlreadyPaid)` });
  console.log(result.apps.at(-1));
}
fs.writeFileSync(path.join(ROOT, 'data', 'testnet.json'), JSON.stringify(result, null, 1));
