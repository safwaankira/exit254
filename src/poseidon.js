// Poseidon in plain JavaScript, on either curve.
// Constants are read from the same circom files the circuits compile with, so the
// client and the circuit can't drift apart.
import fs from 'node:fs';
import path from 'node:path';
import { R_BLS, R_BN254 } from './lint.js';

/** Folder of an installed package, wherever npm put it. */
export function PKG(name) {
  for (let d = import.meta.dirname; ; d = path.dirname(d)) {
    const p = path.join(d, 'node_modules', name);
    if (fs.existsSync(p)) return p;
    if (d === path.dirname(d)) throw new Error(`${name} is not installed. Run: npm install`);
  }
}

const cache = new Map();

/** Round constants and matrix for state size t on BLS12-381. */
export function blsParams(t) {
  if (!cache.size) {
    const s = fs.readFileSync(path.join(PKG('poseidon-bls12381-circom'), 'circuits/poseidon255_constants.circom'), 'utf8');
    const [head, tail] = [s.slice(0, s.indexOf('function MATRIX')), s.slice(s.indexOf('function MATRIX'))];
    const read = (src) => {
      const m = new Map(), marks = [...src.matchAll(/t\s*==\s*(\d+)/g)];
      marks.forEach((k, i) => m.set(+k[1], (src.slice(k.index + k[0].length, marks[i + 1]?.index).match(/0x[0-9a-fA-F]+|\d{20,}/g) ?? []).map(BigInt)));
      return m;
    };
    const C = read(head), M = read(tail);
    for (const [k, c] of C) cache.set(k, { c, m: M.get(k), rf: 8, rp: c.length / k - 8 });
  }
  const p = cache.get(t);
  if (!p || p.m.length !== t * t || !Number.isInteger(p.rp)) throw new Error(`No Poseidon constants for ${t - 1} inputs.`);
  return p;
}

/** Poseidon on BLS12-381, same as the circuit and Stellar's own host function. */
export function poseidon(inputs) {
  const t = inputs.length + 1, { c, m, rf, rp } = blsParams(t), r = R_BLS;
  let s = [0n, ...inputs.map(BigInt)];
  if (s.some((x) => x < 0n || x >= r)) throw new Error('Input is outside the BLS12-381 field.');
  const p5 = (x) => { const q = (x * x) % r; return (((q * q) % r) * x) % r; };
  for (let i = 0; i < rf + rp; i++) {
    s = s.map((x, j) => (x + c[i * t + j]) % r);
    if (i < rf / 2 || i >= rf / 2 + rp) s = s.map(p5); else s[0] = p5(s[0]);
    s = s.map((_, a) => s.reduce((acc, x, b) => (acc + x * m[a * t + b]) % r, 0n));
  }
  return s[0];
}

export const FIELD = { bn128: R_BN254, bls12381: R_BLS };
