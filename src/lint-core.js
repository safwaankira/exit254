// Finds everything in a project that is tied to BN254. No file access here, so the web page runs this same file.
// A project is passed in as `disk`: { root, list(endings), read(file), exists(file) }, with "/" paths,
// and `names` says which circomlib file defines each template.
// Circuits: follows calls from each `component main`, so templates nobody uses don't count.
// Findings carry a level:
//   swap   Exit254 changes this for you
//   stop   compiles on the new curve but is wrong there, so moving is refused
//   look   probably fine, but only you can tell
//   todo   code outside the circuit that you have to change
export const R_BN254 = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const R_BLS = 52435875175126190479447740508185965837690552500527637822603658699938581184513n;
const Q_BN254 = 21888242871839275222246405745257275088696311157297823662689037894645226208583n;

/** Joins an include onto the folder of the file that has it. */
export function beside(from, inc) {
  const out = [];
  for (const p of `${from.slice(0, from.lastIndexOf('/') + 1)}${inc}`.split('/')) {
    if (p === '..' && out.length && out.at(-1) !== '..') out.pop(); else if (p !== '.' && (p || !out.length)) out.push(p);
  }
  return out.join('/');
}
const inside = (root, file) => (root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file);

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
export function resolveInclude(inc, from, disk) {
  const local = beside(from, inc), here = disk.exists(local);
  const lib = (here ? local : inc).match(/circomlib\/circuits\/(.+)$/);
  if (lib) return { lib: lib[1] };
  if (here) return { file: local };
  if (SAFE_FILES.test(inc) || STOP_FILES[inc]) return { lib: inc };
  return { missing: inc };
}

const BLOCK = /\b(template|function)\s+(?:(?:custom|parallel)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
const CALL = /\b([A-Za-z_$][\w$]*)\s*\(/g;
const WORDS = new Set(['if', 'for', 'while', 'return', 'log', 'assert', 'else', 'do', 'template', 'function', 'parallel', 'main', 'public']);

/** Templates and functions in a source, each with its own text and where it starts. */
export function blocks(s) {
  const out = [];
  for (const m of s.matchAll(BLOCK)) {
    let i = m.index + m[0].length, depth = 1;
    while (i < s.length && depth) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
    out.push({ kind: m[1], name: m[2], at: m.index, bodyAt: m.index + m[0].length, body: s.slice(m.index + m[0].length, i) });
  }
  return out;
}

/** Template name -> circomlib file, from [file, source] pairs. */
export function templateNames(sources) {
  const names = new Map();
  for (const [file, s] of sources) for (const b of blocks(strip(s))) if (!names.has(b.name) || STOP_FILES[names.get(b.name)]) names.set(b.name, file);
  return names;
}

/** Every file a circuit pulls in, comments removed. */
function reach(main, disk) {
  const files = new Map(), queue = [main];
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    const s = strip(disk.read(file));
    const includes = [...s.matchAll(/include\s+"([^"]+)"/g)].map((m) => ({ at: m.index, text: m[1], ...resolveInclude(m[1], file, disk) }));
    files.set(file, { s, includes });
    for (const i of includes) if (i.file) queue.push(i.file);
  }
  return files;
}

/** The parts that `component main` really uses: project blocks, library calls, and names nobody defines. */
function used(files, main, names, entry) {
  const defs = new Map();
  for (const [file, f] of files) for (const b of blocks(f.s)) if (!defs.has(b.name)) defs.set(b.name, { ...b, file });
  const s = files.get(main).s, at = entry ? 0 : s.search(/\bcomponent\s+main\b/);
  const parts = [], lib = [], unknown = [], seen = new Set();
  const queue = [{ file: main, bodyAt: at, body: entry ? `${entry}(` : s.slice(at, s.indexOf(';', at) + 1) }];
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
      const from = name === 'Poseidon' && included.has('poseidon_old.circom') && !included.has('poseidon.circom') ? 'poseidon_old.circom' : names.get(name);
      if (from) lib.push({ ...where, from }); else unknown.push(where);
    }
  }
  return { parts, lib, unknown };
}

const TABLE = 20;

/** What a person can do about a stop. */
function advice({ what, why }) {
  if (/BabyJubjub/.test(what + why)) return 'Use Jubjub, the curve made for BLS12-381, or leave this circuit where it is for now.';
  if (/Num2Bits|Bits2Num|AliasCheck|CompConstant/.test(what)) return 'If the number is always small, split it into fewer bits. If it can be any value, use 255 bits and also check it is below the new field size.';
  if (/hash|MiMC|Poseidon/i.test(what + why)) return 'Use a hash with BLS12-381 constants, such as the Poseidon that comes with Exit254.';
  if (/half of the BN254/.test(why)) return 'Compare against half of the new field size instead.';
  if (/modulus/.test(what)) return 'Find out what the number protects, then use the BLS12-381 field size.';
}

/** Checks what `component main` uses, or what the template called `entry` uses. */
export function lintCircuit(main, disk, names, entry) {
  const findings = [], files = reach(main, disk), use = used(files, main, names, entry), said = new Set();
  const add = (level, file, at, what, why, more) => {
    const f = { level, file: inside(disk.root, file), line: lineOf(files.get(file).s, at), what, why, ...(level === 'stop' && !more?.undefined && { fix: advice({ what, why }) }), ...more }, k = `${f.file}:${f.line}:${what}`;
    if (!said.has(k)) { said.add(k); findings.push(f); }
  };
  const text = use.parts.map((p) => ({ ...p, nums: bigNumbers(p.body) }));
  const isBls = (p) => p.nums.length >= TABLE && p.nums.some((n) => n.v > Q_BN254 && n.v < R_BLS);
  const small = (p) => (isBls(p) ? [] : p.nums.filter((n) => n.v >= 2n ** 200n && n.v < R_BN254));
  const loose = text.reduce((n, p) => n + small(p).length, 0);
  const wide = text.some((p) => /\b25[4-9]\b/.test(p.body));

  for (const u of use.unknown) add('stop', u.file, u.at, u.name, 'Nothing in the project defines this, so it cannot be checked.', { undefined: true });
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
  return { main: inside(disk.root, main), ...(entry && { template: entry }), files: files.size, findings, blsTable: text.some(isBls) };
}

/** Anything that must stop, stops. "Already moved" needs a full BLS12-381 table and nothing left to swap. */
function verdict(c) {
  const has = (l) => c.findings.some((f) => f.level === l);
  return has('stop') ? 'stop' : c.blsTable && !has('swap') ? 'already-moved' : 'movable';
}

// 64 bytes is also the size of an ordinary signature, and those must not grow.
export const NOT_A_POINT = /(?<!verif(?:ication|ying)_|proving_)key\s*[(:]|sig|ed25519|secp256|pub_?key|public_?key|sha512|digest/i;

const CODE_RULES = [
  ['.rs', /\bcrypto::bn254\b|\bBn254(?:Fr|Fp|G1Affine|G2Affine)?\b|\.bn254\(\)|\bBN254_\w+/g, 'BN254 in the contract', 'Use the bls12_381 types and calls.'],
  ['.rs', /\bBytesN<(?:64|128)>|\[(?:u8|0u8|0); (?:64|128)\]/g, 'BN254 point size', 'BLS12-381 points are 96 and 192 bytes.', /bn254/i],
  ['.rs', /\bultrahonk_(?:soroban|rust)_verifier\b|\bUltraHonk\w*Verifier\b/gi, 'Noir verifier on BN254', 'It checks UltraHonk proofs, which are made on BN254. A Noir proof on BLS12-381 needs a Groth16 verifier, such as contracts/verifier.'],
  ['.rs', /0x30,\s*0x64,\s*0x4e,\s*0x72|0x72,\s*0x4e,\s*0x64,\s*0x30|30644e72_?e131a029|21888242871839275222246405745257275088/gi, 'BN254 modulus', 'Range check against the wrong field size.'],
  ['.js', /['"]circomlibjs['"]/g, 'circomlibjs', 'Hashes with BN254 constants. Use the hash that ships with Exit254.'],
  ['.js', /['"`](?:bn128|bn254|alt_bn128)['"`]/gi, 'curve name', 'Ask the prover for bls12381.'],
  ['.js', /30644e72e131a029|21888242871839275222246405745257275088548364400416034343698204186575808495617/gi, 'BN254 modulus', 'The field size is written into the client.'],
];

export function lintCode(disk) {
  const out = [];
  for (const file of disk.list(['.rs', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'])) {
    const raw = disk.read(file);
    if (raw.length > 2_000_000) continue;
    const s = strip(raw), kind = file.endsWith('.rs') ? '.rs' : '.js';
    for (const [ext, re, what, why, needs] of CODE_RULES) {
      if (ext !== kind || (needs && !needs.test(raw))) continue;
      const lines = new Set([...s.matchAll(re)].map((m) => lineOf(s, m.index)).filter((n) => !needs || !NOT_A_POINT.test(s.split('\n')[n - 1])));
      if (lines.size) out.push({ level: 'todo', file: inside(disk.root, file), line: Math.min(...lines), lines: lines.size, what, why });
    }
  }
  return out;
}

/** Files inside a project's own copy of circomlib. */
export const isLibraryCopy = (f) => `/${f}`.includes('/circomlib/circuits/');

// Noir. Its compiler targets BN254, and these parts of its library only make sense there.
const GRUMPKIN = 'Works on Grumpkin, a curve that only pairs up with BN254.';
const NOIR_RULES = [
  ['stop', /\bposeidon::(?:bn254|poseidon)\b|\bbn254::(?:hash|sponge)_?\w*/g, 'Poseidon', 'This Poseidon has BN254 constants.', 'Use a Poseidon written in Noir with BLS12-381 constants.'],
  ['stop', /\bmimc(?:_bn254)?::|\bmimc_bn254\b/g, 'MiMC', 'Its constants and exponent were chosen for BN254.', 'Use a hash with BLS12-381 constants.'],
  ['stop', /\bpedersen_(?:hash|commitment)\w*|\bderive_generators\b/g, 'Pedersen', GRUMPKIN, 'Use a hash with BLS12-381 constants.'],
  ['stop', /\bmulti_scalar_mul\b|\bfixed_base_scalar_mul\b|\bembedded_curve_add\w*|\bEmbeddedCurvePoint\s*::\s*generator\b/g, 'Grumpkin points', GRUMPKIN, 'Use Jubjub, the curve made for BLS12-381.'],
  ['stop', /\b(?:schnorr|eddsa|babyjub\w*|baby_jub\w*)\s*::|\beddsa_\w*verify\w*/gi, 'curve signature', 'Signs on a curve built for BN254.', 'Use Jubjub, the curve made for BLS12-381.'],
  ['stop', /\bverify_proof_with_type\b|\bverify_\w*honk\w*|\bstd::verify_proof\b/g, 'a proof inside the proof', 'The inner proof is a BN254 proof.', 'Check the inner proof in the contract instead.'],
  ['stop', /\bto_[lb]e_bits(?:\s*::\s*<\s*254\s*>|\s*\(\s*254\b)|\bassert_max_bit_size\s*::\s*<\s*254\s*>/g, '254 bits', 'BLS12-381 numbers need 255 bits, so honest proofs would fail.', 'Use 255 bits.'],
  ['stop', /#\[field\(bn254\)\]|\bfield::bn254\b/g, 'BN254-only code', 'This part is written for the BN254 field.', 'Add a version for bls12_381.'],
  ['look', /\bEmbeddedCurve(?:Point|Scalar)\b/g, 'the curve point type', 'Fine if it only carries two numbers. Adding or multiplying these points uses Grumpkin.'],
  ['look', /\b(?:keccak256|keccakf1600|sha256(?:_\w+)?|blake2s|blake3|verify_signature)\s*\(/g, 'a built-in hash or signature', 'It means the same on any field. The BLS12-381 route for Noir does not have it built in yet.'],
];

/** The arguments of a call, given the text right after its opening bracket. */
function callArgs(s) {
  const out = [''];
  let depth = 0;
  for (const ch of s) {
    if (depth === 0 && ch === ')') return out.map((x) => x.trim()).filter(Boolean);
    if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--;
    if (depth === 0 && ch === ',') out.push(''); else out[out.length - 1] += ch;
  }
  return [];
}

const OURS = 'exit254_poseidon2', BUILT_IN = /\b(?:std::hash|poseidon)::(?:poseidon2|\{[^}]*poseidon2)/;
/**
 * Points a Noir file at the BLS12-381 Poseidon2 that Exit254 adds.
 * Gives the new text, undefined when the file does not use the built-in one, or null when it uses it in a way we can't swap.
 */
export function swapPoseidon2(src) {
  if (!BUILT_IN.test(strip(src))) return undefined;
  let bad = /\bposeidon2_permutation\s+as\b|\bPoseidon2\s+as\b/.test(strip(src));
  let out = src
    .replace(/\b(?:dep::)?(?:std::hash|poseidon)::poseidon2::(?=Poseidon2\b|\{\s*Poseidon2\s*,?\s*\})/g, `${OURS}::`)
    .replace(/\b(?:dep::)?std::hash::poseidon2_permutation\b/g, `${OURS}::poseidon2_permutation`)
    .replace(/\buse\s+(?:dep::)?std::hash::\{([^{}]*)\}\s*;/g, (all, list) => {
      const names = list.split(',').map((x) => x.trim()).filter(Boolean), rest = names.filter((x) => x !== 'poseidon2_permutation');
      return rest.length === names.length ? all : `use ${OURS}::poseidon2_permutation;${rest.length ? ` use std::hash::{${rest.join(', ')}};` : ''}`;
    });
  // Newer Noir takes only the state, older Noir also its size. Ours takes both, and only a state of 4.
  out = out.replace(/(?<!\bfn\s+)\bposeidon2_permutation\s*\(/g, (all, at, whole) => {
    const args = callArgs(whole.slice(at + all.length));
    if (args.length === 1) return `${all}/*one*/`;
    if (args.length !== 2 || args[1] !== '4') bad = true;
    return all;
  });
  for (let at; (at = out.indexOf('/*one*/')) >= 0;) {
    const body = out.slice(at + 7);
    let end = 0, depth = 0;
    while (depth || body[end] !== ')') { if ('([{'.includes(body[end])) depth++; else if (')]}'.includes(body[end])) depth--; end++; }
    out = `${out.slice(0, at)}${body.slice(0, end).replace(/,\s*$/, '')}, 4${body.slice(end)}`;
  }
  const s = strip(out);
  return bad || BUILT_IN.test(s) || /\bPoseidon2\s*::\s*(?!hash\b)\w+/.test(s) ? null : out;
}
/** Does this file still need the outside `poseidon` package once the hash is swapped? */
const needsPoseidon = (src) => /\bposeidon::/.test(strip(swapPoseidon2(src) ?? src));

/** Noir code, one entry for each package. Test functions don't count. */
export function lintNoir(disk) {
  const all = disk.all ?? disk.list, asked = new Set(disk.list(['.nr'])), sources = all(['.nr']);
  if (!asked.size) return [];
  const homes = all(['Nargo.toml']).filter((f) => /^\s*\[package\]/m.test(disk.read(f))).map((f) => f.slice(0, -'Nargo.toml'.length)).sort((a, b) => b.length - a.length);
  // Noir files outside any package still get read, as one package of their own.
  const stray = '\0', homeOf = (file) => homes.find((h) => file.startsWith(h)) ?? stray;
  // What each package imports: a folder in this project, or somewhere we can't read.
  const needs = new Map(homes.map((h) => {
    const [, block = ''] = disk.read(`${h}Nargo.toml`).replace(/#[^\n]*/g, '').match(/^\s*\[dependencies\]([\s\S]*?)(?=^\s*\[|$(?![\s\S]))/m) ?? [];
    return [h, [...block.matchAll(/^\s*([\w-]+)\s*=\s*\{([^}]*)\}/gm)].map(([, name, at]) => {
      const local = at.match(/\bpath\s*=\s*"([^"]+)"/)?.[1], home = local && `${beside(h, local).replace(/\/$/, '')}/`;
      return { name, home: homes.includes(home) ? home : undefined };
    })];
  }));
  needs.set(stray, []);
  const packs = new Map([...homes, stray].map((h) => [h, h === stray ? { package: 'Files outside a package', files: 0, findings: [] } : { package: inside(disk.root, h).replace(/\/$/, '') || '.', type: disk.read(`${h}Nargo.toml`).match(/\btype\s*=\s*"(\w+)"/)?.[1] ?? 'bin', files: 0, findings: [] }]));
  for (const file of sources) {
    const home = homeOf(file), pack = packs.get(home);
    if (home === stray && !asked.has(file)) continue;
    if (disk.read(file).length > 2_000_000) continue;
    pack.files++;
    if (asked.has(file)) pack.asked = true;
    if (needsPoseidon(disk.read(file))) pack.poseidon = true;
    let s = strip(disk.read(file));
    for (const m of [...s.matchAll(/#\[test\b[^\n]*\][^{]*\{/g)].reverse()) {
      let i = m.index + m[0].length, depth = 1;
      while (i < s.length && depth) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
      s = s.slice(0, m.index) + s.slice(m.index, i).replace(/[^\n]/g, ' ') + s.slice(i);
    }
    const add = (level, at, what, why, fix, lines = 1) => pack.findings.push({ level, file: inside(disk.root, file), line: lineOf(s, at), lines, what, why, ...(fix && { fix }) });
    const hash = swapPoseidon2(s);
    const other = hash === undefined && !/\bexit254_poseidon2\b/.test(s) ? s.search(/\bPoseidon2Hasher\b|\bhash::(?:poseidon2|\{[^}]*poseidon2)/) : -1;
    if (other >= 0) add('stop', other, 'Poseidon2', 'The built-in Poseidon2 has BN254 constants, and this file uses it in a way Exit254 does not swap.', 'Use a Poseidon2 written in Noir with BLS12-381 constants.');
    if (hash !== undefined) add(hash ? 'swap' : 'stop', s.search(BUILT_IN), 'Poseidon2', hash ? 'The built-in Poseidon2 has BN254 constants. Replaced with the BLS12-381 set, same calls.' : 'The built-in Poseidon2 has BN254 constants, and this file uses it in a way Exit254 does not swap.', hash ? undefined : 'Use a Poseidon2 written in Noir with BLS12-381 constants.');
    for (const [level, re, what, why, fix] of NOIR_RULES) {
      if (what === 'BN254-only code' && /#\[field\(bls12_381\)\]/.test(s)) continue;
      if (what === 'the curve point type' && pack.findings.some((f) => f.what === 'Grumpkin points' && f.file === inside(disk.root, file))) continue;
      const spots = [...s.matchAll(re)].filter((m) => !/^\s*(?:pub(?:\(crate\))?\s+)?mod\b/.test(s.slice(s.lastIndexOf('\n', m.index) + 1)));
      if (spots.length) add(level, spots[0].index, what, why, fix, new Set(spots.map((m) => lineOf(s, m.index))).size);
    }
    const nums = bigNumbers(s), bls = nums.some((n) => n.v > Q_BN254 && n.v <= R_BLS), old = nums.filter((n) => n.v >= 2n ** 200n && n.v < R_BN254);
    const size = nums.find((n) => [R_BN254, R_BN254 - 1n, Q_BN254, (R_BN254 - 1n) / 2n].includes(n.v));
    if (size && !nums.some((n) => n.v === R_BLS)) add('stop', size.at, 'BN254 modulus', 'The size of the BN254 field is written into the program.', 'Find out what the number protects, then use the BLS12-381 field size.');
    else if (!bls && old.length >= TABLE) add('stop', old[0].at, `${old.length} vendored field constants`, 'They all fit BN254, so this looks like a hash built for BN254.', 'Use a hash with BLS12-381 constants.');
    else if (!bls && old.length) add('look', old[0].at, `${old.length} large constant${old.length > 1 ? 's' : ''}`, 'If this is a hash worked out in advance, such as an empty-tree root, work it out again after the move.');
  }
  // A package is only clear when everything it imports was read and is clear too.
  return [...packs].filter(([h, p]) => p.asked && (h !== stray || !homes.length || p.findings.some((f) => f.level === 'stop'))).reverse().map(([h, { asked: _, poseidon: _p, ...p }]) => {
    const seen = new Set([h]), unread = new Set(), via = [];
    let swaps = p.findings.some((f) => f.level === 'swap');
    for (const at of seen) for (const n of needs.get(at)) {
      if (n.name === 'poseidon' && !packs.get(at).poseidon) continue;
      if (!n.home) unread.add(n.name);
      else if (!seen.has(n.home)) { seen.add(n.home); if (packs.get(n.home).findings.some((f) => f.level === 'swap')) swaps = true; if (packs.get(n.home).findings.some((f) => f.level === 'stop')) via.push(packs.get(n.home).package); }
    }
    return { ...p, via, unread: [...unread], verdict: via.length || p.findings.some((f) => f.level === 'stop') ? 'stop' : unread.size ? 'unknown' : swaps ? 'movable' : 'clear' };
  });
}

export function lintProject(disk, names) {
  const files = disk.list(['.circom']).filter((f) => !isLibraryCopy(f)).map((file) => ({ file, s: strip(disk.read(file)) }));
  let todo = files.filter(({ s }) => /^\s*component\s+main\b/m.test(s)).map(({ file }) => [file]);
  if (!todo.length) {
    // Some projects add `component main` with a build tool. Then start from every template that no other one uses.
    const all = files.flatMap(({ file, s }) => blocks(s).map((b) => ({ ...b, file })));
    const called = new Set(all.flatMap((b) => [...b.body.matchAll(CALL)].map((m) => m[1])));
    todo = all.filter((b) => b.kind === 'template' && !called.has(b.name)).map((b) => [b.file, b.name]);
  }
  const circuits = todo.map(([file, entry]) => {
    const c = lintCircuit(file, disk, names, entry);
    return { ...c, verdict: verdict(c) };
  });
  return { root: disk.root, circuits, noir: lintNoir(disk), code: lintCode(disk) };
}
