// Poseidon2 on BLS12-381 in plain JavaScript, for clients and tests.
// Reads its constants from the Noir package that goes into moved projects, so the two can't drift apart.
import fs from 'node:fs';
import path from 'node:path';
import { R_BLS as R } from './lint-core.js';

const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'noir', 'exit254_poseidon2', 'src', 'lib.nr'), 'utf8');
const hex = (from, to) => (src.slice(src.indexOf(from), src.indexOf(to)).match(/0x[0-9a-f]+/g) ?? []).map(BigInt);
const DIAG = hex('global DIAG', 'global RC'), flat = hex('global RC', 'fn m4'), RC = Array.from({ length: 64 }, (_, i) => flat.slice(i * 4, i * 4 + 4));

const mod = (n) => ((n % R) + R) % R, sbox = (x) => { const y = (x * x) % R; return (((y * y) % R) * x) % R; };
const mix = ([a, b, c, d]) => { const t0 = a + b, t1 = c + d, t2 = 2n * b + t1, t3 = 2n * d + t0, t4 = 4n * t1 + t3, t5 = 4n * t0 + t2; return [t3 + t5, t5, t2 + t4, t4].map(mod); };

export function permutation(input) {
  let s = mix(input.map((x) => mod(BigInt(x))));
  RC.forEach((c, r) => {
    if (r < 4 || r >= 60) s = mix(s.map((x, i) => sbox(mod(x + c[i]))));
    else { s[0] = sbox(mod(s[0] + c[0])); const all = s[0] + s[1] + s[2] + s[3]; s = s.map((x, i) => mod(x * DIAG[i] + all)); }
  });
  return s;
}

/** Same as Poseidon2::hash(input, input.len()) in a moved Noir app, and poseidon2_hash::<4, Bls12381Fr> in a contract. */
export function poseidon2(input) {
  let s = [0n, 0n, 0n, BigInt(input.length) << 64n];
  for (let i = 0; i === 0 || i < input.length; i += 3) s = permutation(s.map((x, j) => (j < 3 && i + j < input.length ? x + BigInt(input[i + j]) : x)));
  return s[0];
}
