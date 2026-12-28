// Finds everything in a project that is tied to BN254.
// Circuits: follows calls from each `component main`, so templates nobody uses don't count.
// Findings carry a level:
//   swap   Exit254 changes this for you
//   stop   compiles on the new curve but is wrong there, so moving is refused
//   look   probably fine, but only you can tell
//   todo   code outside the circuit that you have to change
import fs from 'node:fs';
import path from 'node:path';
import { PKG } from './npm.js';

export const R_BN254 = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const R_BLS = 52435875175126190479447740508185965837690552500527637822603658699938581184513n;
const Q_BN254 = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;

const SKIP = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.next', 'exit254-out']);

export function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), ext, out); }
    else if (ext.some((x) => e.name.endsWith(x))) out.push(path.join(dir, e.name));
  }
  return out;
}

/** Blank out comments, keeping every line number. One pass, so "//" can hide a "/*" and strings are left alone. */
export function strip(s) {
  let out = '', i = 0;
  while (i < s.length) {
    const two = s.slice(i, i + 2);
    if (two === '//' || two === '/*') {
      const end = two === '//' ? s.indexOf('\n', i) : s.indexOf('*/', i + 2) + 2;
      const stop = end <= 1 ? s.length : end;
      out += s.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (s[i] === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"' && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else out += s[i++];
  }
  return out;
}

const lineOf = (s, i) => s.slice(0, i).split('\n').length;

// circomlib files whose numbers only make sense on BN254
const STOP_FILES = {
  'babyjub.circom': 'BabyJubjub is a curve built on BN254. On BLS12-381 its base point is not even on the curve.',
  'escalarmul.circom': 'Hard-codes BabyJubjub points.',
  'escalarmulw4table.circom': 'Hard-codes BabyJubjub points.',
  'sign.circom': 'Compares against half of the BN254 field size.',
  'poseidon_old.circom': 'An older Poseidon with BN254 constants.',
  'escalarmulany.circom': 'BabyJubjub point multiplication.',
  'escalarmulfix.circom': 'BabyJubjub point multiplication.',
  'montgomery.circom': 'BabyJubjub in Montgomery form.',
  'pedersen.circom': 'Hashes to BabyJubjub points.',
  'pedersen_old.circom': 'Hashes to BabyJubjub points.',
  'eddsa.circom': 'Signatures on BabyJubjub.',
  'eddsamimc.circom': 'Signatures on BabyJubjub.',
  'eddsamimcsponge.circom': 'Signatures on BabyJubjub.',
  'eddsaposeidon.circom': 'Signatures on BabyJubjub.',
  'mimc.circom': 'MiMC with round constants and an exponent chosen for BN254.',
  'mimcsponge.circom': 'MiMC with round constants and an exponent chosen for BN254.',
  'pointbits.circom': 'Packs BabyJubjub points and assumes a 254-bit field.',
};

// circomlib files that are safe on any field. Anything not listed anywhere is refused, not guessed.
const SAFE_FILES = /^(poseidon|comparators|bitify|aliascheck|compconstant|mux[1-4]|multiplexer|switcher|gates|binsum|binsub|sha256\/\w+)\.circom$/;

const BITS = 'BLS12-381 numbers need 255 bits. About 45% of them do not fit in 254, so honest proofs would fail.';
const STOP_CALLS = [
  [/\bNum2Bits_strict\s*\(/g, 'Num2Bits_strict', BITS],
  [/\bBits2Num_strict\s*\(/g, 'Bits2Num_strict', BITS],
  [/\bAliasCheck\s*\(/g, 'AliasCheck', 'Compares against 254 bits only. ' + BITS],
  [/\bCompConstant\s*\(/g, 'CompConstant', 'Reads 254 bits of its constant and drops the top one.'],
  [/\bNum2Bits\s*\(\s*(25[4-9])\s*\)/g, 'Num2Bits(254)', BITS],
  [/\bSign\s*\(\s*\)/g, 'Sign', 'Compares against half of the BN254 field size.'],
  [/\b(?:168700|168696)\b/g, 'BabyJubjub parameter', STOP_FILES['babyjub.circom']],
  [/\bPoseidonEx\s*\(/g, 'PoseidonEx', 'No BLS12-381 version with the same interface.'],
];

/** Decimal or hex literals too big to be anything but field constants. */
function bigNumbers(s) {
  const out = [];
  for (const m of s.matchAll(/\b(0x[0-9a-fA-F]{55,64}|\d{70,78})\b/g)) out.push({ at: m.index, v: BigInt(m[1]) });
  return out;
}

/** A project's own copy of circomlib counts as circomlib: the move leaves it behind and uses ours. */
export function resolveInclude(inc, from) {
  const local = path.resolve(path.dirname(from), inc);
  const lib = (fs.existsSync(local) ? local : inc).replaceAll(path.sep, '/').match(/circomlib\/circuits\/(.+)$/);
  if (lib) return { lib: lib[1] };
  if (fs.existsSync(local)) return { file: local };
  if (SAFE_FILES.test(inc) || STOP_FILES[inc]) return { lib: inc };
  return { missing: inc };
}

const BLOCK = /\b(?:template|function)\s+(?:(?:custom|parallel)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
const CALL = /\b([A-Za-z_$][\w$]*)\s*\(/g;
const WORDS = new Set(['if', 'for', 'while', 'return', 'log', 'assert', 'else', 'do', 'template', 'function', 'parallel', 'main', 'public']);

/** Templates and functions in a source, each with its own text and where it starts. */
function blocks(s) {
  const out = [];
  for (const m of s.matchAll(BLOCK)) {
    let i = m.index + m[0].length, depth = 1;
    while (i < s.length && depth) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
    out.push({ name: m[1], at: m.index, bodyAt: m.index + m[0].length, body: s.slice(m.index + m[0].length, i) });
  }
  return out;
}

/** Which circomlib file defines which template. */
let libNames;
function library() {
  if (libNames) return libNames;
  libNames = new Map();
  const dir = path.join(PKG('circomlib'), 'circuits');
  for (const f of walk(dir, ['.circom'])) {
    const rel = path.relative(dir, f).replaceAll(path.sep, '/');
    for (const b of blocks(strip(fs.readFileSync(f, 'utf8')))) if (!libNames.has(b.name) || STOP_FILES[libNames.get(b.name)]) libNames.set(b.name, rel);
  }
  return libNames;
}

/** Every file a circuit pulls in, comments removed. */
function reach(main) {
  const files = new Map(), queue = [main];
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    const s = strip(fs.readFileSync(file, 'utf8'));
    const includes = [...s.matchAll(/include\s+"([^"]+)"/g)].map((m) => ({ at: m.index, text: m[1], ...resolveInclude(m[1], file) }));
    files.set(file, { s, includes });
    for (const i of includes) if (i.file) queue.push(i.file);
  }
  return files;
}

/** The parts that `component main` really uses: project blocks, library calls, and names nobody defines. */
function used(files, main) {
  const defs = new Map();
  for (const [file, f] of files) for (const b of blocks(f.s)) if (!defs.has(b.name)) defs.set(b.name, { ...b, file });
  const s = files.get(main).s, at = s.search(/\bcomponent\s+main\b/);
  const parts = [], lib = [], unknown = [], seen = new Set();
  const queue = [{ file: main, bodyAt: at, body: s.slice(at, s.indexOf(';', at) + 1) }];
  // circomlib files this circuit includes, whichever file does the including
  const included = new Set([...files.values()].flatMap((f) => f.includes.filter((i) => i.lib).map((i) => i.lib)));
  while (queue.length) {
    const part = queue.pop();
    parts.push(part);
    for (const m of part.body.matchAll(CALL)) {
      const name = m[1], where = { name, file: part.file, at: part.bodyAt + m.index };
      if (WORDS.has(name)) continue;
      if (defs.has(name)) { if (!seen.has(name)) { seen.add(name); queue.push(defs.get(name)); } continue; }
      // Old and new Poseidon share a name, so the include decides.
      const from = name === 'Poseidon' && included.has('poseidon_old.circom') && !included.has('poseidon.circom') ? 'poseidon_old.circom' : library().get(name);
      if (from) lib.push({ ...where, from }); else unknown.push(where);
    }
  }
  return { parts, lib, unknown };
}

const TABLE = 20;

export function lintCircuit(main, root) {
  const findings = [], files = reach(main), use = used(files, main), said = new Set();
  const add = (level, file, at, what, why) => {
    const f = { level, file: path.relative(root, file), line: lineOf(files.get(file).s, at), what, why }, k = `${f.file}:${f.line}:${what}`;
    if (!said.has(k)) { said.add(k); findings.push(f); }
  };
  const text = use.parts.map((p) => ({ ...p, nums: bigNumbers(p.body) }));
  const isBls = (p) => p.nums.length >= TABLE && p.nums.some((n) => n.v > Q_BN254 && n.v < R_BLS);
  const small = (p) => (isBls(p) ? [] : p.nums.filter((n) => n.v >= 2n ** 200n && n.v < R_BN254));
  const loose = text.reduce((n, p) => n + small(p).length, 0);
  const wide = text.some((p) => /\b25[4-9]\b/.test(p.body));

  for (const u of use.unknown) add('stop', u.file, u.at, u.name, 'Nothing in the project defines this, so it cannot be checked.');
  for (const l of use.lib) {
    if (l.from === 'poseidon.circom') {
      if (l.name === 'PoseidonEx') continue;
      const inc = files.get(l.file).includes.find((i) => i.lib === 'poseidon.circom');
      add('swap', l.file, inc?.at ?? l.at, 'circomlib Poseidon', 'Its constants are for BN254. Replaced with the BLS12-381 set, same interface.');
    } else if (STOP_FILES[l.from]) add('stop', l.file, l.at, l.name, STOP_FILES[l.from]);
    else if (/^smt\//.test(l.from)) add('stop', l.file, l.at, l.name, `circomlib sparse trees use Num2Bits_strict. ${BITS}`);
    else if (!SAFE_FILES.test(l.from)) add('stop', l.file, l.at, l.name, 'Exit254 has not checked this library template on BLS12-381.');
  }
  for (const p of text) {
    const at = (i) => p.bodyAt + i;
    for (const [re, what, why] of STOP_CALLS) for (const m of p.body.matchAll(re)) add('stop', p.file, at(m.index), what, why);
    if (wide) for (const m of p.body.matchAll(/\bNum2Bits\s*\(\s*([A-Za-z_][^)]*)\)/g)) add('stop', p.file, at(m.index), `Num2Bits(${m[1].trim()})`, `A width of 254 or more appears in this circuit, so this may split into 254 bits. ${BITS}`);
    for (const m of p.body.matchAll(/\bPoseidon\s*\(\s*(\d+)\s*\)/g)) if (+m[1] > 16) add('stop', p.file, at(m.index), `Poseidon(${m[1]})`, 'Constants exist for up to 16 inputs.');
    for (const n of p.nums) if ([R_BN254, R_BN254 - 1n, Q_BN254, (R_BN254 - 1n) / 2n].includes(n.v)) add('stop', p.file, at(n.at), 'BN254 modulus', 'The size of the BN254 field is written into the circuit.');
  }
  // One line per file, however many functions the numbers are spread over.
  const big = new Map();
  for (const p of text) for (const n of small(p)) big.set(p.file, [...(big.get(p.file) ?? []), p.bodyAt + n.at]);
  for (const [file, spots] of big) {
    const n = spots.length, first = Math.min(...spots);
    if (loose >= TABLE) add('stop', file, first, `${n} vendored field constants`, 'They all fit BN254, so this looks like a hash built for BN254. It compiles on BLS12-381 with no warning, and no longer matches any reviewed hash.');
    else add('look', file, first, `${n} large constant${n > 1 ? 's' : ''}`, 'If this is a hash worked out in advance, such as an empty-tree root, work it out again. The old one is wrong after the move.');
  }
  return { main: path.relative(root, main), files: files.size, findings, blsTable: text.some(isBls) };
}

/** Anything that must stop, stops. "Already moved" needs a full BLS12-381 table and nothing left to swap. */
function verdict(c) {
  const has = (l) => c.findings.some((f) => f.level === l);
  return has('stop') ? 'stop' : c.blsTable && !has('swap') ? 'already-moved' : 'movable';
}

const CODE_RULES = [
  ['.rs', /\bcrypto::bn254\b|\bBn254(?:Fr|Fp|G1Affine|G2Affine)?\b|\.bn254\(\)|\bBN254_\w+/g, 'BN254 in the contract', 'Use the bls12_381 types and calls.'],
  ['.rs', /\bBytesN<(?:64|128)>/g, 'BN254 point size', 'BLS12-381 points are 96 and 192 bytes.', /bn254/i],
  ['.rs', /0x30,\s*0x64,\s*0x4e,\s*0x72|0x72,\s*0x4e,\s*0x64,\s*0x30|30644e72_?e131a029|21888242871839275222246405745257275088/gi, 'BN254 modulus', 'Range check against the wrong field size.'],
  ['.js', /['"]circomlibjs['"]/g, 'circomlibjs', 'Hashes with BN254 constants. Use the hash that ships with Exit254.'],
  ['.js', /['"`](?:bn128|bn254|alt_bn128)['"`]/gi, 'curve name', 'Ask the prover for bls12381.'],
  ['.js', /30644e72e131a029|21888242871839275222246405745257275088548364400416034343698204186575808495617/gi, 'BN254 modulus', 'The field size is written into the client.'],
];

export function lintCode(root) {
  const out = [];
  for (const file of walk(root, ['.rs', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'])) {
    const raw = fs.readFileSync(file, 'utf8');
    if (raw.length > 2_000_000) continue;
    const s = strip(raw), kind = file.endsWith('.rs') ? '.rs' : '.js';
    for (const [ext, re, what, why, needs] of CODE_RULES) {
      if (ext !== kind || (needs && !needs.test(s))) continue;
      const lines = new Set([...s.matchAll(re)].map((m) => lineOf(s, m.index)));
      if (lines.size) out.push({ level: 'todo', file: path.relative(root, file), line: Math.min(...lines), lines: lines.size, what, why });
    }
  }
  return out;
}

/** Files inside a project's own copy of circomlib. */
export const isLibraryCopy = (f) => f.replaceAll(path.sep, '/').includes('/circomlib/circuits/');

export function lintRepo(root) {
  root = path.resolve(root);
  const mains = walk(root, ['.circom']).filter((f) => !isLibraryCopy(f) && /^\s*component\s+main\b/m.test(strip(fs.readFileSync(f, 'utf8'))));
  const circuits = mains.map((m) => {
    const r = lintCircuit(m, root);
    r.verdict = verdict(r);
    return r;
  });
  return { root, circuits, code: lintCode(root) };
}
