// Writes the fixtures in contracts/verifier/tests/. poseidon.txt: what Stellar's host must return.
import fs from 'node:fs';
import path from 'node:path';
import { encoder } from '../src/encode.js';
import { blsParams, poseidon } from '../src/poseidon.js';
const lines = [];
for (let n = 1; n <= 16; n++) {
  const { c, m, rf, rp } = blsParams(n + 1), inputs = Array.from({ length: n }, (_, i) => BigInt(i + 1) ** 40n % (2n ** 250n));
  const h = (a) => a.map((x) => x.toString(16).padStart(64, '0')).join(',');
  lines.push([n + 1, rf, rp, h(inputs), h(m), h(c), h([poseidon(inputs)])].join(' '));
}
fs.writeFileSync(path.join(import.meta.dirname, '../contracts/verifier/tests/poseidon.txt'), lines.join('\n') + '\n');

// And one real proof for the verifier's own tests.
const K = path.join(import.meta.dirname, '../examples/quiet-limit-moved/keys'), j = (f) => JSON.parse(fs.readFileSync(path.join(K, f)));
const e = encoder('bls12381'), v = e.vk(j('vk.json')), p = e.proof(j('proof.json'));
fs.writeFileSync(path.join(import.meta.dirname, '../contracts/verifier/tests/proof.txt'),
  [v.alpha, v.beta, v.gamma, v.delta, v.ic.join(','), p.a, p.b, p.c, j('public.json').map((x) => BigInt(x).toString(16).padStart(64, '0')).join(',')].join('\n') + '\n');

// poseidon2.txt: inputs and the hash that Stellar's own library must also return.
const { poseidon2 } = await import('../src/poseidon2.js'), word = (n) => n.toString(16).padStart(64, '0');
fs.writeFileSync(path.join(import.meta.dirname, '../contracts/verifier/tests/poseidon2.txt'), `${Array.from({ length: 8 }, (_, n) => {
  const a = Array.from({ length: n + 1 }, (_, i) => BigInt(i + 1) * 7n ** BigInt(30 + i));
  return `${a.map(word).join(',')} ${word(poseidon2(a))}`;
}).join('\n')}\n`);
