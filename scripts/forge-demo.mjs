// Sets up the "forged payment" demo on testnet and writes data/forge.json.
// The key for the BN254 copy is a real Groth16 key for the Quiet Limit circuit, except that we keep its secret
// and publish it. That stands in for a broken curve, where the secret could be worked out from the public key.
// Needs the stellar CLI with the funded testnet identities exit254, payee254 and thief254.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { compile, snarkjs } from '../src/circuits.js';
import { CURVES, forge, g1, g2, inverse, mod } from '../src/curve.js';
import { encoder } from '../src/encode.js';
import { payeeField } from '../src/simulate.js';

const ROOT = path.join(import.meta.dirname, '..'), WORK = path.join(ROOT, '.exit254', 'forge'), r = CURVES.bn128.r;
const NET = ['--network', 'testnet'], XLM = 10_000_000n;

/** The parts of an iden3 .r1cs file a verifying key depends on. */
function readR1cs(file) {
  const b = fs.readFileSync(file), at = new Map();
  for (let i = 12, n = b.readUInt32LE(8); n--;) { at.set(b.readUInt32LE(i), i + 12); i += 12 + Number(b.readBigUInt64LE(i + 4)); }
  let i = at.get(1);
  const size = b.readUInt32LE(i);
  i += 4 + size;
  const [, outputs, inputs] = [0, 4, 8].map((o) => b.readUInt32LE(i + o)), count = b.readUInt32LE(i + 24);
  i = at.get(2);
  const side = () => { const n = b.readUInt32LE(i); i += 4; return Array.from({ length: n }, () => { const wire = b.readUInt32LE(i), k = BigInt(`0x${Buffer.from(b.subarray(i + 4, i + 4 + size)).reverse().toString('hex')}`); i += 4 + size; return [wire, k]; }); };
  return { signals: outputs + inputs, rows: Array.from({ length: count }, () => [side(), side(), side()]) };
}

const pow = (b, e) => { let out = 1n; for (b = mod(b, r); e; e >>= 1n) { if (e & 1n) out = (out * b) % r; b = (b * b) % r; } return out; };

/** Groth16 setup, keeping the numbers a real setup throws away. */
function setup({ signals, rows }) {
  const [tau, alpha, beta, gamma, delta] = ['tau', 'alpha', 'beta', 'gamma', 'delta'].map((n) => BigInt(`0x${createHash('sha256').update(`exit254 forge demo ${n}`).digest('hex')}`) % r);
  const total = rows.length + signals + 1;
  let m = 1;
  while (m < total) m *= 2;
  const w = pow(5n, (r - 1n) / BigInt(m)), z = (pow(tau, BigInt(m)) - 1n) * inverse(BigInt(m), r);
  const lagrange = Array.from({ length: total }, (_, j) => { const x = pow(w, BigInt(j)); return mod(z * x * inverse(tau - x, r), r); });
  const [A, B, C] = [0, 1, 2].map(() => Array(signals + 1).fill(0n));
  rows.forEach((sides, j) => [A, B, C].forEach((at, s) => { for (const [wire, k] of sides[s]) if (wire <= signals) at[wire] = (at[wire] + k * lagrange[j]) % r; }));
  // Same extra rows snarkjs adds, one per public signal, so that each really is bound.
  for (let s = 0; s <= signals; s++) A[s] = (A[s] + lagrange[rows.length + s]) % r;
  const ic = A.map((a, s) => mod((beta * a + alpha * B[s] + C[s]) * inverse(gamma, r), r));
  return { alpha, beta, gamma, delta, ic };
}

const run = (...a) => { const x = spawnSync('stellar', a, { encoding: 'utf8' }); return { ok: x.status === 0, out: x.stdout.trim().split('\n').pop(), err: x.stderr, tx: (x.stderr.match(/\b[0-9a-f]{64}\b/g) ?? []).pop() }; };
const must = (x) => { if (!x.ok) throw new Error(x.err); return x; };
const address = (n) => execFileSync('stellar', ['keys', 'address', n], { encoding: 'utf8' }).trim();
const me = address('exit254'), supplier = address('payee254'), thief = address('thief254'), xlm = must(run('contract', 'id', 'asset', '--asset', 'native', ...NET)).out;

const circuit = compile(path.join(ROOT, 'examples/quiet-limit/circuits/quiet_limit.circom'), 'bn128', WORK);
const secret = setup(readR1cs(circuit.r1cs));
const oldKey = { alpha: g1('bn128', secret.alpha), beta: g2('bn128', secret.beta), gamma: g2('bn128', secret.gamma), delta: g2('bn128', secret.delta), ic: secret.ic.map((k) => g1('bn128', k)) };
const newKey = encoder('bls12381').vk(JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/quiet-limit-moved/keys/vk.json'))));

/** The commitment for the owner's hidden terms, hashed by the same Poseidon circuit the app uses. */
async function commit(curve, { limit, salt }) {
  const dir = path.join(WORK, curve), at = (f) => path.join(dir, f);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(at('h.circom'), 'pragma circom 2.1.6;\ninclude "circomlib/circuits/poseidon.circom";\ncomponent main = Poseidon(3);\n');
  const c = compile(at('h.circom'), curve, dir);
  fs.writeFileSync(at('i.json'), JSON.stringify({ inputs: [await payeeField(supplier), limit, salt].map(String) }));
  snarkjs('wtns', 'calculate', c.wasm, at('i.json'), at('w.wtns'));
  snarkjs('wtns', 'export', 'json', at('w.wtns'), at('w.json'));
  return BigInt(JSON.parse(fs.readFileSync(at('w.json')))[1]);
}
const terms = { limit: 5n * XLM, salt: 254n };

const out = { network: 'testnet', supplier, thief, token: xlm, terms: { limit: String(terms.limit), salt: String(terms.salt) }, secret: JSON.parse(JSON.stringify(secret, (_, v) => (typeof v === 'bigint' ? String(v) : v))), apps: {} };
for (const [name, curve, wasm, vk] of [['before', 'bn128', 'quiet_limit_bn254.wasm', oldKey], ['after', 'bls12381', 'quiet_limit_bls12_381.wasm', newKey]]) {
  const commitment = String(await commit(curve, terms));
  const d = must(run('contract', 'deploy', '--wasm', path.join(ROOT, 'wasm', wasm), '--source', 'exit254', ...NET, '--', '--owner', me, '--token', xlm, '--vk', JSON.stringify(vk)));
  const call = (id, ...a) => must(run('contract', 'invoke', '--id', id, '--source', 'exit254', ...NET, '--send=yes', '--', ...a));
  call(xlm, 'transfer', '--from', me, '--to', d.out, '--amount', String(2_000n * XLM));
  call(d.out, 'allow', '--commitment', commitment);
  const audit = call(d.out, 'audit', '--commitment', commitment, '--payee', supplier, '--limit', String(terms.limit), '--salt', String(terms.salt));
  if (audit.out !== 'true') throw new Error('The contract does not agree with the terms.');
  out.apps[name] = { curve, contract: d.out, deploy: d.tx, commitment };
  console.log(name, d.out);
}
// One forged payment for real, so there is a transaction to look at. The page only simulates.
const amount = 500n * XLM, spent = 0n;
const steal = async (app) => run('contract', 'invoke', '--id', app.contract, '--source', 'exit254', ...NET, '--send=yes', '--', 'pay', '--commitment', app.commitment, '--payee', thief, '--amount', String(amount),
  '--proof', JSON.stringify(forge(app.curve, secret, [app.commitment, await payeeField(thief), amount, spent])));
const before = must(await steal(out.apps.before)), after = await steal(out.apps.after);
if (after.ok || !after.err.includes('Error(Contract, #2)')) throw new Error(`The moved contract did not refuse as expected: ${after.err}`);
Object.assign(out.apps.before, { stolen: '500 XLM', tx: before.tx });
out.apps.after.refused = 'error 2, BadProof';
fs.writeFileSync(path.join(ROOT, 'data/forge.json'), JSON.stringify(out, null, 1));
console.log(out.apps);
