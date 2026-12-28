// Finds everything in a project that is tied to BN254.
// Circuits: follows includes from each `component main`, so unused files don't count.
// Findings carry a level:
//   swap   Exit254 changes this for you
//   stop   compiles on the new curve but is wrong there, so moving is refused
//   todo   code outside the circuit that you have to change
import fs from 'node:fs';
import path from 'node:path';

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

/** Blank out comments, keeping every line number. */
export const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  .replace(/(^|[^:"'])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));

const lineOf = (s, i) => s.slice(0, i).split('\n').length;

// circomlib files whose numbers only make sense on BN254
const STOP_FILES = {
  'babyjub.circom': 'BabyJubjub is a curve built on BN254. On BLS12-381 its base point is not even on the curve.',
  'escalarmul.circom': 'Hard-codes BabyJubjub points.',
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

const BITS = 'BLS12-381 numbers need 255 bits. About 45% of them do not fit in 254, so honest proofs would fail.';
const STOP_CALLS = [
  [/\bNum2Bits_strict\s*\(/g, 'Num2Bits_strict', BITS],
  [/\bBits2Num_strict\s*\(/g, 'Bits2Num_strict', BITS],
  [/\bAliasCheck\s*\(/g, 'AliasCheck', 'Compares against 254 bits only. ' + BITS],
  [/\bCompConstant\s*\(/g, 'CompConstant', 'Reads 254 bits of its constant and drops the top one.'],
  [/\bNum2Bits\s*\(\s*(25[4-9])\s*\)/g, 'Num2Bits(254)', BITS],
  [/\bPoseidonEx\s*\(/g, 'PoseidonEx', 'No BLS12-381 version with the same interface.'],
];

/** Decimal or hex literals too big to be anything but field constants. */
function bigNumbers(s) {
  const out = [];
  for (const m of s.matchAll(/\b(0x[0-9a-fA-F]{55,64}|\d{70,78})\b/g)) out.push({ at: m.index, v: BigInt(m[1]) });
  return out;
}

export function resolveInclude(inc, from, root) {
  const local = path.resolve(path.dirname(from), inc);
  const lib = inc.match(/circomlib\/circuits\/(.+)$/);
  if (lib) return { lib: lib[1] };
  if (fs.existsSync(local)) return { file: local };
  if (/^(poseidon|comparators|bitify|mux\d|switcher|gates|babyjub|eddsa\w*|pedersen|escalarmul\w*|mimc\w*|aliascheck|compconstant)\.circom$/.test(path.basename(inc))) return { lib: path.basename(inc) };
  return { missing: inc, root };
}

export function lintCircuit(main, root) {
  const findings = [], seen = new Set();
  const add = (level, file, line, what, why) => findings.push({ level, file: path.relative(root, file), line, what, why });
  const queue = [main];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const s = strip(fs.readFileSync(file, 'utf8'));
    for (const m of s.matchAll(/include\s+"([^"]+)"/g)) {
      const r = resolveInclude(m[1], file, root), line = lineOf(s, m.index);
      if (r.file) queue.push(r.file);
      else if (r.missing) add('stop', file, line, `include "${m[1]}"`, 'File not found, so it cannot be checked.');
      else if (r.lib === 'poseidon.circom') add('swap', file, line, 'circomlib Poseidon', 'Its constants are for BN254. Replaced with the BLS12-381 set, same interface.');
      else if (STOP_FILES[r.lib]) add('stop', file, line, r.lib, STOP_FILES[r.lib]);
      else if (/^smt\//.test(r.lib)) add('stop', file, line, r.lib, 'circomlib sparse trees use Num2Bits_strict. ' + BITS);
    }
    for (const [re, what, why] of STOP_CALLS) for (const m of s.matchAll(re)) add('stop', file, lineOf(s, m.index), what, why);
    for (const m of s.matchAll(/\bPoseidon\s*\(\s*(\d+)\s*\)/g)) if (+m[1] > 16) add('stop', file, lineOf(s, m.index), `Poseidon(${m[1]})`, 'Constants exist for up to 16 inputs.');
    const nums = bigNumbers(s);
    const mod = nums.filter((n) => [R_BN254, R_BN254 - 1n, Q_BN254, (R_BN254 - 1n) / 2n].includes(n.v));
    for (const n of mod) add('stop', file, lineOf(s, n.at), 'BN254 modulus', 'The size of the BN254 field is written into the circuit.');
    // A round-constant table: many huge literals, none of which fits only BLS12-381.
    if (nums.length >= 20 && nums.every((n) => n.v < R_BN254)) {
      add('stop', file, lineOf(s, nums[0].at), `${nums.length} vendored field constants`, 'They all fit BN254, so this is a hash built for BN254. It compiles on BLS12-381 with no warning, and no longer matches any reviewed hash.');
    }
  }
  return { main: path.relative(root, main), files: seen.size, findings };
}

const CODE_RULES = [
  ['.rs', /\bcrypto::bn254\b|\bBn254(?:Fr|Fp|G1Affine|G2Affine)?\b|\.bn254\(\)|\bBN254_\w+/g, 'BN254 in the contract', 'Use the bls12_381 types and calls.'],
  ['.rs', /\bBytesN<(?:64|128)>/g, 'BN254 point size', 'BLS12-381 points are 96 and 192 bytes.', /bn254/i],
  ['.rs', /0x30,\s*0x64,\s*0x4e,\s*0x72/g, 'BN254 modulus', 'Range check against the wrong field size.'],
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

/** Which curve a circuit is on today, judged from its own constants. */
export function alreadyMoved(main, root) {
  const seen = new Set(), q = [main];
  while (q.length) {
    const f = q.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const s = strip(fs.readFileSync(f, 'utf8'));
    if (bigNumbers(s).some((n) => n.v > Q_BN254 && n.v < R_BLS)) return true;
    for (const m of s.matchAll(/include\s+"([^"]+)"/g)) { const r = resolveInclude(m[1], f, root); if (r.file) q.push(r.file); }
  }
  return false;
}

export function lintRepo(root) {
  root = path.resolve(root);
  const mains = walk(root, ['.circom']).filter((f) => /^\s*component\s+main\b/m.test(strip(fs.readFileSync(f, 'utf8'))));
  const circuits = mains.map((m) => {
    const r = lintCircuit(m, root);
    const stop = r.findings.some((f) => f.level === 'stop');
    r.verdict = alreadyMoved(m, root) ? 'already-moved' : stop ? 'stop' : 'movable';
    return r;
  });
  return { root, circuits, code: lintCode(root) };
}
