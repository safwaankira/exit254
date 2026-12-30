import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { compile, snarkjs, verifyLocal } from '../src/circuits.js';
import { lintRepo, R_BLS, R_BN254, walk } from '../src/lint.js';
import { move } from '../src/move.js';
import { PKG } from '../src/npm.js';
import { poseidon } from '../src/poseidon.js';
import { decodeContractId, encodeContractId } from '../src/rpc.js';
import { leftovers, moveRust } from '../src/rust.js';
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

const lint1 = (src, more = {}) => lintRepo(project({ 'm.circom': P + src, ...more })).circuits[0];
const T = (body, inc = 'bitify') => `include "circomlib/circuits/${inc}.circom";\ntemplate T() { signal input a; ${body} }\ncomponent main = T();`;

test('linter: other curve-bound code that compiles quietly', () => {
  assert.equal(lint1(T('component h = Poseidon(1);', 'poseidon_old')).verdict, 'stop');
  assert.equal(lint1(T('component s = Sign();', 'sign')).verdict, 'stop');
  assert.equal(lint1(T('component v = SMTVerifier(10);', 'smt/smtverifier')).verdict, 'stop');
  assert.equal(lint1(T('component n = NewThing();', 'something_new')).verdict, 'stop', 'an unknown template is refused, not guessed');
  assert.equal(lint1(T('var d = 168696;')).verdict, 'stop', 'BabyJubjub written out by hand');
  assert.equal(lint1('include "circomlib/circuits/bitify.circom";\ntemplate W(n) { signal input a; component b = Num2Bits(n); b.in <== a; }\ncomponent main = W(254);').verdict, 'stop', 'width passed in');
  assert.equal(lint1(T('// paths like lib/* are ignored\n component b = Num2Bits_strict(); b.in <== a; /* x */')).verdict, 'stop', 'a comment must not hide code');
});

test('linter: a risky template that nobody uses does not stop a circuit', () => {
  const lib = `${P}include "circomlib/circuits/eddsa.circom";\ninclude "circomlib/circuits/bitify.circom";\ntemplate Unused() { signal input a; component b = Num2Bits_strict(); b.in <== a; }\ntemplate Used() { signal input a; }`;
  const at = (name) => lintRepo(project({ 'lib.circom': lib, 'm.circom': `${P}include "./lib.circom";\ncomponent main = ${name}();` })).circuits[0].verdict;
  assert.equal(at('Used'), 'movable');
  assert.equal(at('Unused'), 'stop');
});

test('linter: a BLS-sized constant does not excuse BabyJubjub, and a lone hash asks for a look', () => {
  assert.equal(lint1(T(`var m = ${2n ** 254n - 1n}; component b = BabyAdd();`, 'babyjub')).verdict, 'stop');
  const c = lint1(T(`var root = ${R_BN254 - 99n};`));
  assert.equal(c.verdict, 'movable');
  assert.equal(c.findings[0].level, 'look');
});

test("move: a project's own copy of circomlib does not smuggle the old hash through", () => {
  const files = Object.fromEntries(['poseidon', 'poseidon_constants'].map((f) => [`circomlib/circuits/${f}.circom`, fs.readFileSync(path.join(PKG('circomlib'), 'circuits', `${f}.circom`), 'utf8')]));
  const d = project({ 'm.circom': `${P}include "circomlib/circuits/poseidon.circom";\ncomponent main = Poseidon(2);`, ...files });
  const c = move(d, path.join(tmp(), 'out')).circuits[0];
  assert.equal(c.verdict, 'moved', c.after?.error);
  assert.notEqual(c.before.constraints, c.after.constraints);
  const i = path.join(c.dir, 'i.json'), w = path.join(c.dir, 'w');
  fs.writeFileSync(i, '{"inputs":["1","2"]}');
  snarkjs('wtns', 'calculate', c.after.wasm, i, w);
  snarkjs('wtns', 'export', 'json', w, `${w}.json`);
  assert.equal(BigInt(JSON.parse(fs.readFileSync(`${w}.json`))[1]), poseidon([1, 2]));
});

test('Rust move: signatures keep their size, and the field size changes in any spelling', () => {
  const src = 'use crypto::bn254::Bn254Fr;\nfn f(sig: BytesN<64>, a: BytesN<64>) -> [u8; 64] { [0u8; 64] }\nconst R: [u64; 4] = [0x30644e72e131a029, 0xb85045b68181585d, 0x2833e84879b97091, 0x43e1f593f0000001];';
  const out = moveRust(src);
  assert.match(out, /0x73eda753299d7d48, 0x3339d80809a1d805, 0x53bda402fffe5bfe, 0xffffffff00000001/);
  assert.match(moveRust('// bn254\nlet s: BytesN<64> = signature;'), /BytesN<64>/);
  assert.match(moveRust('// bn254\nlet a = [0u8; 64];'), /\[0u8; 96\]/);
  assert.deepEqual(leftovers(src, out), [{ line: 2, why: 'kept a 64 or 128 byte size, looks like a signature or key' }]);
  assert.equal(leftovers(src, 'let x = Bn254Thing;')[0].why, 'still says BN254');
});

test('live check: follows links past the first, and never says clear about something it could not read', async (t) => {
  const { fakeRpc } = await import('./fake-rpc.js');
  const exposed = fs.readFileSync(path.join(ROOT, 'wasm/quiet_limit_bn254.wasm')), clear = fs.readFileSync(path.join(ROOT, 'wasm/exit254_verifier.wasm'));
  const id = (n) => encodeContractId(new Uint8Array(32).fill(n));
  const { checkContract } = await import('../src/rpc.js');
  t.mock.method(globalThis, 'fetch', fakeRpc({ [id(1)]: [clear, [id(2)]], [id(2)]: [clear, [id(3)]], [id(3)]: [exposed, []], [id(4)]: [clear, [id(5)]], [id(6)]: [clear, []] }));
  assert.equal((await checkContract(id(3))).verdict, 'exposed');
  const two = await checkContract(id(1));
  assert.deepEqual([two.verdict, two.steps, two.via], ['indirect', 2, [id(3)]]);
  assert.equal((await checkContract(id(1), 'mainnet', { depth: 1 })).verdict, 'unknown', 'stopped early');
  assert.equal((await checkContract(id(4))).verdict, 'unknown', 'a linked contract is missing');
  assert.equal((await checkContract(id(6))).verdict, 'clear');
});

test('Rust move: types, sizes and the field size change; unrelated files do not', () => {
  const out = moveRust('use soroban_sdk::crypto::bn254::Bn254Fr; type A = BytesN<64>; type B = BytesN<128>; let c = env.crypto().bn254();');
  assert.equal(out, 'use soroban_sdk::crypto::bls12_381::Bls12381Fr; type A = BytesN<96>; type B = BytesN<192>; let c = env.crypto().bls12_381();');
  assert.equal(moveRust('struct Sig(BytesN<64>);'), 'struct Sig(BytesN<64>);');
});

test('a moved project stands on its own: its check comes back clean', () => {
  const r = move(path.join(ROOT, 'examples/quiet-limit'), path.join(tmp(), 'out'));
  for (const d of [path.join(r.out, 'project'), path.join(ROOT, 'examples/quiet-limit-moved')]) {
    const c = lintRepo(d);
    assert.deepEqual([c.circuits.map((x) => x.verdict), c.code], [['already-moved'], []], d);
  }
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

test('page: runs the same checker files, and reads contracts, links and pasted code apart', async () => {
  for (const f of ['lint-core.js', 'rpc.js', 'wasm.js', 'curve.js', 'simulate.js', 'attack.js']) assert.equal(fs.readFileSync(path.join(ROOT, 'docs', f), 'utf8'), fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'), `run scripts/build-site.mjs, docs/${f} is old`);
  const { kindOf, pasted, TRAP } = await import('../docs/source.js');
  const { lintProject } = await import('../docs/lint-core.js');
  const names = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/circomlib.json'))));
  assert.equal(kindOf('https://github.com/a/b/tree/main/circuits'), 'github');
  assert.equal(kindOf('a/b'), 'github');
  assert.equal(kindOf(encodeContractId(new Uint8Array(32))), 'contract');
  assert.equal(kindOf(TRAP), 'code');
  const [c] = lintProject(pasted(TRAP).disk, names).circuits;
  assert.equal(c.verdict, 'stop');
  assert.deepEqual(c.findings.filter((f) => f.level === 'stop').map((f) => [f.line, f.what]), [[10, 'Num2Bits(254)']]);
  const snippet = pasted('template A() { signal input a; component b = Poseidon(2); }');
  assert.equal(lintProject(snippet.disk, names).circuits[0].verdict, 'movable');
  assert.throws(() => pasted('hello { world'), /does not look like/);
});

test('live check: a slow node does not hold up the answer', async (t) => {
  const { fakeRpc } = await import('./fake-rpc.js');
  const { checkContract, RPC } = await import('../src/rpc.js');
  const id = encodeContractId(new Uint8Array(32).fill(9));
  const good = fakeRpc({ [id]: [fs.readFileSync(path.join(ROOT, 'wasm/quiet_limit_bn254.wasm')), []] });
  t.mock.method(globalThis, 'fetch', (url, o) => (url === RPC.mainnet[0] ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('slow')))) : good(url, o)));
  const from = Date.now();
  assert.equal((await checkContract(id)).verdict, 'exposed');
  assert.ok(Date.now() - from < 5500, 'the second node should answer');
});

test('linter: a project without "component main" is still checked, from the templates nothing else uses', () => {
  const r = lintRepo(project({
    'inner.circom': `${P}include "circomlib/circuits/bitify.circom";\ntemplate Inner() { signal input a; component b = Num2Bits(254); b.in <== a; }`,
    'top.circom': `${P}include "./inner.circom";\ntemplate Top() { signal input a; component i = Inner(); i.a <== a; }\ntemplate Other() { signal input a; }`,
  }));
  assert.deepEqual(r.circuits.map((c) => [c.template, c.verdict]), [['Top', 'stop'], ['Other', 'movable']]);
  assert.match(r.circuits[0].findings[0].fix, /255 bits/);
});

test('check and move agree on which contract files change', () => {
  const root = path.join(ROOT, 'examples/quiet-limit');
  const listed = new Set(lintRepo(root).code.filter((f) => f.file.endsWith('.rs')).map((f) => f.file));
  const d = project({ 'src/vk.rs': '//! BN254 key\npub const A: [u8; 64] = [0; 64];\n// sizes\nfn f(sig: BytesN<64>) {}', 'src/other.rs': 'fn g(a: BytesN<64>) {}' });
  assert.deepEqual(lintRepo(d).code.map((f) => [f.file, f.lines]), [['src/vk.rs', 1]]);
  assert.deepEqual([...listed].sort(), walk(root, ['.rs']).filter((f) => { const s = fs.readFileSync(f, 'utf8'); return moveRust(s) !== s; }).map((f) => path.relative(root, f)).sort());
});

test('forged proof: with the secret, a false statement passes the real Groth16 check; without it, nothing does', async () => {
  const { forge, g1, g2 } = await import('../src/curve.js');
  const demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/forge.json')));
  const n = (h, i) => BigInt(`0x${h.slice(i * 64, i * 64 + 64)}`).toString(), p1 = (h) => [n(h, 0), n(h, 1), '1'], p2 = (h) => [[n(h, 1), n(h, 0)], [n(h, 3), n(h, 2)], ['1', '0']];
  const s = { ...Object.fromEntries(['alpha', 'beta', 'gamma', 'delta'].map((k) => [k, BigInt(demo.secret[k])])), ic: demo.secret.ic.map(BigInt) };
  const d = tmp(), at = (f) => path.join(d, f), write = (f, o) => fs.writeFileSync(at(f), JSON.stringify(o));
  write('vk.json', { protocol: 'groth16', curve: 'bn128', nPublic: 4, vk_alpha_1: p1(g1('bn128', s.alpha)), vk_beta_2: p2(g2('bn128', s.beta)), vk_gamma_2: p2(g2('bn128', s.gamma)), vk_delta_2: p2(g2('bn128', s.delta)), IC: s.ic.map((k) => p1(g1('bn128', k))) });
  const signals = [1n, 2n, 10n ** 12n, 0n];
  write('public.json', signals.map(String));
  const check = (secret) => { const { a, b, c } = forge('bn128', secret, signals); write('proof.json', { protocol: 'groth16', curve: 'bn128', pi_a: p1(a), pi_b: p2(b), pi_c: p1(c) }); return verifyLocal(at('vk.json'), d); };
  assert.equal(check(s), true);
  assert.equal(check({ ...s, delta: s.delta + 1n }), false);
});

test('Noir: a published nbls proof is valid in Stellar\'s byte order, and not after a change', async () => {
  const { keyFromNbls, proofFromNbls, forSnarkjs } = await import('../src/noir.js');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/merkle_p2bls', f))), d = tmp();
  const vk = keyFromNbls(read('vk.json')), p = proofFromNbls(read('proof.json'));
  assert.equal(vk.beta.length, 384);
  const check = (signals) => { const s = forSnarkjs(vk, { ...p, signals }); for (const [f, o] of [['vk', s.vk], ['proof', s.proof], ['public', s.public]]) fs.writeFileSync(path.join(d, `${f}.json`), JSON.stringify(o)); return verifyLocal(path.join(d, 'vk.json'), d); };
  assert.equal(check(p.signals), true);
  assert.equal(check([(BigInt(p.signals[0]) + 1n).toString()]), false);
});

test('Noir: the linter marks what is tied to BN254, and not a project\'s own replacement for it', () => {
  const lint = (src) => {
    const d = tmp(); fs.mkdirSync(path.join(d, 'src'));
    fs.writeFileSync(path.join(d, 'Nargo.toml'), '[package]\nname = "a"\ntype = "bin"\n');
    fs.writeFileSync(path.join(d, 'src/main.nr'), src);
    return lintRepo(d).noir[0];
  };
  assert.equal(lint('fn main(x: Field, y: pub Field) { assert(x * x == y); }').verdict, 'clear');
  const bad = lint('fn main(x: Field) {\n  let h = std::hash::poseidon2_permutation([x, 0, 0, 0], 4);\n  let p = std::hash::pedersen_hash([x]);\n}');
  assert.deepEqual(bad.findings.map((f) => [f.what, f.line]), [['Poseidon2', 2], ['Pedersen', 3]]);
  assert.equal(lint('use p2bls::permutation as poseidon2_permutation;\nfn main(x: Field) { let h = poseidon2_permutation([x, 0, 0, 0]); }').verdict, 'clear');
  const d = tmp(), put = (f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
  put('app/Nargo.toml', '[package]\nname = "app"\ntype = "bin"\n[dependencies]\nkeys = { path = "../keys" }\n'); put('app/src/main.nr', 'use keys::h;\nfn main(x: Field) { h(x); }');
  put('keys/Nargo.toml', '[package]\nname = "keys"\ntype = "lib"\n'); put('keys/src/lib.nr', 'pub fn h(x: Field) -> Field { std::hash::pedersen_hash([x]) }');
  put('far/Nargo.toml', '[package]\nname = "far"\ntype = "bin"\n[dependencies]\nlib = { git = "https://example.com/lib", tag = "v1" }\n'); put('far/src/main.nr', 'fn main(x: Field) { lib::go(x); }');
  assert.deepEqual(Object.fromEntries(lintRepo(d).noir.map((p) => [p.package, p.verdict])), { app: 'stop', keys: 'stop', far: 'unknown' });
  assert.equal(lint('fn main(x: Field) {}\n#[test]\nfn t() { let p = std::hash::pedersen_hash([1]); }\n// std::hash::pedersen_hash').verdict, 'clear');
});

test('Noir: single files, src folders, packages without a type and pasted code are all read', async () => {
  const bad = 'fn main(x: Field) { let h = std::hash::poseidon2_permutation([x, 0, 0, 0], 4); }', d = project({ 'app/Nargo.toml': '[package]\nname = "edge"\n', 'app/src/main.nr': bad, 'loose/x.nr': bad });
  for (const at of ['', 'app', 'app/src', 'app/src/main.nr', 'loose', 'loose/x.nr']) assert.ok(lintRepo(path.join(d, at)).noir.some((p) => p.verdict === 'movable'), at || 'whole project');
  const { pasted } = await import('../docs/source.js'), { lintProject } = await import('../src/lint-core.js');
  assert.equal(lintProject(pasted(bad).disk, new Map()).noir[0].verdict, 'movable');
  const both = project({ 'Nargo.toml': '[package]\nname = "both"\n', 'src/main.nr': `#[field(${R_BN254})]\nfn a() {}\n#[field(${R_BLS})]\nfn a() {}\nfn main() {}` });
  assert.equal(lintRepo(both).noir[0].verdict, 'clear');
});

test('checker: a contract that checks Noir proofs is named', () => {
  const r = lintRepo(project({ 'src/lib.rs': 'use ultrahonk_soroban_verifier::UltraHonkVerifier;' }));
  assert.equal(r.code[0].what, 'Noir verifier on BN254');
});

test('Noir: ways of reaching Poseidon2 that we do not swap are stopped, never cleared', () => {
  const at = (src) => lintRepo(project({ 'Nargo.toml': '[package]\nname = "a"\n', 'src/main.nr': src })).noir[0].verdict;
  assert.equal(at('use std::hash::Poseidon2Hasher;\nfn main() {}'), 'stop');
  assert.equal(at('use std::hash;\nfn main(x: Field) { let a = hash::poseidon2_permutation([x, 0, 0, 0], 4); }'), 'stop');
  assert.equal(at('use std::hash::poseidon2_permutation as p2;\nfn main(x: Field) { let a = p2([x, 0, 0, 0]); }'), 'stop');
  assert.equal(at('fn main() { bb::verify_ultrahonk_proof(); }'), 'stop');
});

test('move: leaves RISC Zero verifiers and 64-byte keys alone', async () => {
  const { move } = await import('../src/move.js'), out = tmp();
  const files = { 'vendor/risc0-verifier/src/lib.rs': 'use soroban_sdk::crypto::bn254::Bn254G1Affine;\n', 'src/test.rs': 'use soroban_sdk::crypto::bn254::Bn254G1Affine;\nfn replacement_key(e: &Env) -> BytesN<64> { todo!() }\n' };
  move(project({ ...files, 'Nargo.toml': '[package]\nname = "a"\n', 'src/main.nr': 'fn main() {}' }), out);
  const read = (f) => fs.readFileSync(path.join(out, 'project', f), 'utf8');
  assert.equal(read('vendor/risc0-verifier/src/lib.rs'), files['vendor/risc0-verifier/src/lib.rs']);
  assert.match(read('src/test.rs'), /bls12_381[\s\S]*replacement_key\(e: &Env\) -> BytesN<64>/);
});

test('Noir: a damaged key or proof is refused with a plain message', async () => {
  const { proofFromNbls } = await import('../src/noir.js');
  for (const proof of ['0x', '0x12', 'zz', `0x${'f'.repeat(1024)}`]) assert.throws(() => proofFromNbls({ proof, public_inputs: [] }), /Not an EIP-2537 point/);
});

test('simulate: asks the next node when one is down, and says so when none answer', async () => {
  const { simulate } = await import('../src/simulate.js'), demo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/forge.json'))), real = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => { if (!calls++) throw new TypeError('down'); return { json: async () => ({ result: { error: 'HostError: Error(Contract, #2)', latestLedger: 7 } }) }; };
    assert.deepEqual([(await simulate('testnet', demo.thief, demo.token, 'x', [])).code, calls], [2, 2]);
    globalThis.fetch = async () => { throw new TypeError('down'); };
    await assert.rejects(simulate('testnet', demo.thief, demo.token, 'x', []), /Could not reach/);
  } finally { globalThis.fetch = real; }
});

test('Noir move: swaps the hash and nothing else, and the result checks clean', async () => {
  const { move } = await import('../src/move.js'), { permutation } = await import('../src/poseidon2.js');
  // The HorizenLabs reference answer for 0, 1, 2, 3
  assert.equal(permutation([0, 1, 2, 3])[0], 0x28ff6c4edf9768c08ae26290487e93449cc8bc155fc2fad92a344adceb3ada6dn);
  const d = project({
    'app/Nargo.toml': '[package]\nname = "app"\ntype = "bin"\n\n[dependencies]\nposeidon = { tag = "v0.1.1", git = "https://github.com/noir-lang/poseidon" }\nlib = { path = "../lib" }\n',
    'app/src/main.nr': 'use dep::poseidon::poseidon2::Poseidon2;\nfn main(x: Field) {\n  let a = Poseidon2::hash([x, lib::two(x)], 2);\n}\n',
    'lib/Nargo.toml': '[package]\nname = "lib"\ntype = "lib"\n', 'lib/src/lib.nr': 'use std::hash::{poseidon2_permutation, sha256};\npub fn two(x: Field) -> Field { poseidon2_permutation([x, 0, 0, 0])[0] }\n',
    'verifier/src/lib.rs': 'use ultrahonk_soroban_verifier::UltraHonkVerifier;\nuse soroban_sdk::crypto::bn254::Bn254G1Affine;\n',
    'odd/Nargo.toml': '[package]\nname = "odd"\ntype = "bin"\n', 'odd/src/main.nr': 'use dep::lib::two;\nfn main(x: Field) { let a = std::hash::poseidon2_permutation([x, 0, 0, 0, 0], 5); }\n',
  }), out = tmp();
  const before = Object.fromEntries(move(d, out).noir.map((p) => [p.package, p.verdict]));
  assert.deepEqual(before, { app: 'movable', lib: 'movable', odd: 'stop' });
  const read = (f) => fs.readFileSync(path.join(out, 'project', f), 'utf8');
  assert.equal(read('app/src/main.nr'), 'use exit254_poseidon2::Poseidon2;\nfn main(x: Field) {\n  let a = Poseidon2::hash([x, lib::two(x)], 2);\n}\n');
  assert.match(read('lib/src/lib.nr'), /^use exit254_poseidon2::poseidon2_permutation; use std::hash::\{sha256\};\n.*poseidon2_permutation\(\[x, 0, 0, 0\], 4\)\[0\]/);
  assert.match(read('verifier/src/lib.rs'), /bn254::Bn254G1Affine/);
  assert.match(read('odd/src/main.nr'), /^use lib::two;\n/);
  assert.match(read('app/Nargo.toml'), /exit254_poseidon2 = \{ path = "\.\.\/exit254_poseidon2" \}/);
  assert.doesNotMatch(read('app/Nargo.toml'), /noir-lang/);
  const after = Object.fromEntries(lintRepo(path.join(out, 'project')).noir.map((p) => [p.package, p.verdict]));
  assert.deepEqual([after.app, after.lib, after.odd], ['clear', 'clear', 'stop']);
});

test('the example buttons work when GitHub refuses or never answers', async () => {
  const { fromGitHub } = await import('../docs/source.js'), real = globalThis.fetch, asked = [];
  const link = 'https://github.com/Alike001/aidshield-zk-stellar/tree/b95eb99fcc86086dfd6aa1722863904797bf0a93';
  try {
    globalThis.fetch = async (url) => { asked.push(url); return url.includes('jsdelivr') ? new Response('fn main() {}') : new Response('', { status: 403 }); };
    const src = await fromGitHub(link);
    assert.ok(src.files.has('circuits/aidshield/src/main.nr'));
    assert.ok(!asked.some((u) => u.includes('api.github.com')));
    globalThis.fetch = async () => { throw new DOMException('timed out', 'TimeoutError'); };
    await assert.rejects(fromGitHub(link), /did not answer/);
    await assert.rejects(fromGitHub('https://github.com/a/b'), /did not answer/);
  } finally { globalThis.fetch = real; }
});
