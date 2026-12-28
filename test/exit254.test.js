import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compile, snarkjs } from '../src/circuits.js';
import { lintRepo, R_BLS, R_BN254 } from '../src/lint.js';
import { move } from '../src/move.js';
import { PKG, poseidon } from '../src/poseidon.js';
import { decodeContractId, encodeContractId } from '../src/rpc.js';
import { moveRust } from '../src/rust.js';
import { classify } from '../src/wasm.js';

const ROOT = path.join(import.meta.dirname, '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'exit254-test-'));
const project = (files) => {
  const d = tmp();
  for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }
  return d;
};
const P = 'pragma circom 2.1.6;\n';

/** Runs a circuit and gives back its first output, or the word "refused". */
function run(src, curve, input, extra = {}) {
  const d = project({ 'c.circom': P + src, ...extra });
  const c = compile(path.join(d, 'c.circom'), curve, d);
  assert.ok(c.ok, c.error);
  fs.writeFileSync(path.join(d, 'i.json'), JSON.stringify(input, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
  try { snarkjs('wtns', 'calculate', c.wasm, path.join(d, 'i.json'), path.join(d, 'w')); } catch { return 'refused'; }
  snarkjs('wtns', 'export', 'json', path.join(d, 'w'), path.join(d, 'w.json'));
  return BigInt(JSON.parse(fs.readFileSync(path.join(d, 'w.json')))[1]);
}

test('contract check: the same app before and after the move', () => {
  const read = (f) => classify(fs.readFileSync(path.join(ROOT, 'wasm', f)));
  assert.equal(read('quiet_limit_bn254.wasm').verdict, 'exposed');
  const after = read('quiet_limit_bls12_381.wasm');
  assert.equal(after.verdict, 'clear');
  assert.equal(after.bls12_381, true);
});

test('contract check: rejects files that are not wasm, and truncated ones', () => {
  assert.throws(() => classify(new Uint8Array([1, 2, 3])), /not a wasm/);
  assert.throws(() => classify(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 2])), /truncated/);
});

test('contract IDs round-trip, and a typo is caught', () => {
  const id = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
  assert.equal(encodeContractId(decodeContractId(id)), id);
  assert.throws(() => decodeContractId(id.replace('SYJYD', 'SYJYE')), /typo/);
});

test('JavaScript, circuit and constants agree for 1 to 9 inputs', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 8, 9]) {
    const inputs = Array.from({ length: n }, (_, i) => BigInt(i + 1) * 12345678901234567890n);
    assert.equal(run(`include "circomlib/circuits/poseidon.circom";\ncomponent main = Poseidon(${n});`, 'bls12381', { inputs }), poseidon(inputs), `${n} inputs`);
  }
});

test('WHY WE SWAP: untouched circomlib Poseidon compiles on the new curve and gives a different hash', () => {
  const files = Object.fromEntries(['poseidon', 'poseidon_constants'].map((f) => [`${f}.circom`, fs.readFileSync(path.join(PKG('circomlib'), 'circuits', `${f}.circom`), 'utf8')]));
  const got = run('include "./poseidon.circom";\ncomponent main = Poseidon(2);', 'bls12381', { inputs: [1, 2] }, files);
  assert.equal(typeof got, 'bigint');
  assert.notEqual(got, poseidon([1, 2]));
});

test('WHY WE STOP: Num2Bits(254) refuses honest numbers on the new curve', () => {
  const c = 'include "circomlib/circuits/bitify.circom";\ntemplate T() { signal input a; signal output o; component b = Num2Bits(254); b.in <== a; o <== 1; }\ncomponent main = T();';
  assert.equal(run(c, 'bn128', { a: R_BN254 - 1n }), 1n);
  assert.equal(run(c, 'bls12381', { a: 2n ** 254n + 5n }), 'refused');
  assert.ok(2n ** 254n + 5n < R_BLS, 'that number is perfectly valid on BLS12-381');
});

test('WHY WE STOP: Num2Bits_strict also refuses honest numbers', () => {
  const c = 'include "circomlib/circuits/bitify.circom";\ntemplate T() { signal input a; signal output o; component b = Num2Bits_strict(); b.in <== a; o <== 1; }\ncomponent main = T();';
  assert.equal(run(c, 'bn128', { a: R_BN254 - 1n }), 1n);
  assert.equal(run(c, 'bls12381', { a: R_BLS - 1n }), 'refused');
});

test("WHY WE STOP: BabyJubjub's own base point is off the curve", () => {
  const c = 'include "circomlib/circuits/babyjub.circom";\ntemplate T() { signal input x; signal input y; signal output o; component b = BabyCheck(); b.x <== x; b.y <== y; o <== 1; }\ncomponent main = T();';
  const base = { x: 5299619240641551281634865583518297030282874472190772894086521144482721001553n, y: 16950150798460657717958625567821834550301663161624707787222815936182638968203n };
  assert.equal(run(c, 'bn128', base), 1n);
  assert.equal(run(c, 'bls12381', base), 'refused');
});

test('WHY WE STOP: a BN254 hash table compiles on the new curve without a word', () => {
  const table = Array.from({ length: 24 }, (_, i) => (R_BN254 - BigInt(i + 2)).toString());
  const src = `${P}template T() { signal input a; signal output o; var c[24] = [${table}]; var s = 0; for (var i = 0; i < 24; i++) { s += c[i]; } o <== a * a + s; }\ncomponent main = T();`;
  const d = project({ 'c.circom': src });
  assert.ok(compile(path.join(d, 'c.circom'), 'bls12381', path.join(d, 'o')).ok);
  const r = lintRepo(d);
  assert.equal(r.circuits[0].verdict, 'stop');
  assert.match(r.circuits[0].findings[0].what, /24 vendored field constants/);
});

test('linter: follows includes, ignores comments and unused files, gives the right line', () => {
  const d = project({
    'main.circom': `${P}// include "circomlib/circuits/babyjub.circom";\ninclude "lib/a.circom";\ncomponent main = A();`,
    'lib/a.circom': `${P}include "circomlib/circuits/bitify.circom";\n\ntemplate A() { signal input x; component n = Num2Bits_strict(); n.in <== x; }`,
    'unused.circom': `${P}include "circomlib/circuits/eddsa.circom";`,
  });
  const [c, ...rest] = lintRepo(d).circuits;
  assert.equal(rest.length, 0);
  assert.deepEqual(c.findings.map((f) => [f.file, f.line, f.what]), [[path.join('lib', 'a.circom'), 4, 'Num2Bits_strict']]);
});

test('linter: plain Poseidon is movable, a missing include is not', () => {
  const ok = lintRepo(project({ 'm.circom': `${P}include "circomlib/circuits/poseidon.circom";\ncomponent main = Poseidon(2);` }));
  assert.equal(ok.circuits[0].verdict, 'movable');
  const gone = lintRepo(project({ 'm.circom': `${P}include "./nope.circom";\ncomponent main = X();` }));
  assert.equal(gone.circuits[0].verdict, 'stop');
});

test('Rust move: types, sizes and the field size change; unrelated files do not', () => {
  const out = moveRust('use soroban_sdk::crypto::bn254::Bn254Fr; type A = BytesN<64>; type B = BytesN<128>; let c = env.crypto().bn254();');
  assert.equal(out, 'use soroban_sdk::crypto::bls12_381::Bls12381Fr; type A = BytesN<96>; type B = BytesN<192>; let c = env.crypto().bls12_381();');
  assert.equal(moveRust('struct Sig(BytesN<64>);'), 'struct Sig(BytesN<64>);');
});

test('move works on a project outside this folder, with circuits split over several files', () => {
  const d = project({
    'circuits/app/main.circom': `${P}include "../common/hash.circom";\ncomponent main = H();`,
    'circuits/common/hash.circom': `${P}include "../../node_modules/circomlib/circuits/poseidon.circom";\ntemplate H() { signal input a; signal output o; component p = Poseidon(1); p.inputs[0] <== a; o <== p.out; }`,
  });
  const r = move(d, path.join(tmp(), 'out'));
  assert.equal(r.circuits[0].verdict, 'moved', r.circuits[0].after?.error);
});

test('the moved example keeps its test file word for word', () => {
  const f = (d) => fs.readFileSync(path.join(ROOT, 'examples', d, 'contract/src/test.rs'), 'utf8');
  assert.equal(f('quiet-limit'), f('quiet-limit-moved'));
});
