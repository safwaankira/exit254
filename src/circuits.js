// Compiles circuits on both curves, and proves with them.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG } from './npm.js';
import { folder, isLibraryCopy, resolveInclude, walk } from './lint.js';

const CACHE = path.join(import.meta.dirname, '..', '.exit254');
const SHIM = path.join(import.meta.dirname, '..', 'lib', 'circuits', 'poseidon.circom');
export const SNARK = { bn128: 'bn128', bls12381: 'bls12-381' };

/** The BLS12-381 Poseidon: our drop-in plus the published constants. */
function writePoseidon(dir) {
  const src = path.join(PKG('poseidon-bls12381-circom'), 'circuits');
  for (const f of ['poseidon255.circom', 'poseidon255_constants.circom']) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  fs.copyFileSync(path.join(src, '..', 'LICENSE'), path.join(dir, 'LICENSE-poseidon-bls12381-circom'));
  fs.copyFileSync(SHIM, path.join(dir, 'poseidon.circom'));
}

/** A circomlib folder: the original, or one whose Poseidon carries BLS12-381 constants. */
export function library(curve) {
  const dir = path.join(CACHE, 'lib', curve), dst = path.join(dir, 'circomlib', 'circuits');
  if (!fs.existsSync(path.join(dst, '.done'))) {
    fs.cpSync(path.join(PKG('circomlib'), 'circuits'), dst, { recursive: true });
    if (curve === 'bls12381') writePoseidon(dst);
    fs.writeFileSync(path.join(dst, '.done'), '');
  }
  return dir;
}

/**
 * Copy every circuit, pointing library includes at the compiler's library folder.
 * With `moved`, Poseidon comes from a copy inside the project, so the result stands on its own.
 */
export function copyCircuits(root, out, { moved = false } = {}) {
  const own = path.join(out, 'exit254-lib'), disk = folder(root);
  if (moved) { fs.mkdirSync(own, { recursive: true }); writePoseidon(own); }
  for (const f of walk(root, ['.circom'])) {
    if (isLibraryCopy(f.replaceAll(path.sep, '/'))) continue;
    const to = path.join(out, path.relative(root, f));
    const s = fs.readFileSync(f, 'utf8').replace(/include\s+"([^"]+)"/g, (all, inc) => {
      const r = resolveInclude(inc, f.replaceAll(path.sep, '/'), disk);
      if (!r.lib) return all;
      if (moved && r.lib === 'poseidon.circom') return `include "${path.relative(path.dirname(to), path.join(own, 'poseidon.circom')).replaceAll(path.sep, '/')}"`;
      return `include "circomlib/circuits/${r.lib}"`;
    });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, s);
  }
}

/** Deepest folder that holds all of these. */
function common(paths) {
  const parts = paths.map((p) => path.resolve(p).split(path.sep));
  let i = 0;
  while (parts.every((p) => i < p.length && p[i] === parts[0][i])) i++;
  return parts[0].slice(0, i).join(path.sep) || path.sep;
}

const clean = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

export function compile(file, curve, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  // The bundled compiler can't follow "../" out of the folder it starts in, so start it above everything it reads.
  file = path.resolve(file); outDir = path.resolve(outDir);
  const cwd = common([path.dirname(file), outDir, library(curve)]);
  const r = spawnSync(process.execPath, [path.join(PKG('circom2'), 'cli.js'), file, '--r1cs', '--wasm', '-p', curve, '-l', library(curve), '-o', outDir], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  const text = clean(r.stdout + r.stderr), name = path.basename(file, '.circom');
  const r1cs = path.join(outDir, `${name}.r1cs`);
  if (r.status !== 0 || !fs.existsSync(r1cs)) {
    return { ok: false, error: text.split('\n').filter((l) => /error/i.test(l) && !/previous errors/.test(l)).join(' ').trim().slice(0, 200) || 'compiler stopped' };
  }
  const n = (k) => +(text.match(new RegExp(`(?:^|\\n)${k}: (\\d+)`))?.[1] ?? 0);
  return { ok: true, constraints: n('non-linear constraints') + n('linear constraints'), r1cs, wasm: path.join(outDir, `${name}_js`, `${name}.wasm`) };
}

export function snarkjs(...args) {
  const r = spawnSync(process.execPath, [path.join(PKG('snarkjs'), 'build', 'cli.cjs'), ...args.map(String)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const text = clean(r.stdout + r.stderr);
  if (r.status !== 0) throw new Error(text.split('\n').filter((l) => /error|assert/i.test(l)).slice(0, 2).join(' ').trim() || text.slice(-300));
  return text;
}

/** A throwaway trusted setup. Good for testing, never for money. */
export function testSetup(r1cs, constraints, curve, outDir) {
  fs.mkdirSync(CACHE, { recursive: true });
  const need = Math.max(8, Math.ceil(Math.log2(constraints + 64)));
  const file = (pow) => path.join(CACHE, `test-${curve}-${pow}.ptau`);
  // A setup made for a bigger circuit also fits a smaller one.
  const pow = Array.from({ length: 21 - need }, (_, i) => need + i).find((n) => fs.existsSync(file(n))) ?? need;
  const tau = file(pow);
  if (!fs.existsSync(tau)) {
    const a = `${tau}.a`, b = `${tau}.b`, c = `${tau}.c`;
    snarkjs('powersoftau', 'new', SNARK[curve], pow, a);
    snarkjs('powersoftau', 'contribute', a, b, `-e=${Math.random()}`);
    snarkjs('powersoftau', 'prepare', 'phase2', b, c);
    fs.renameSync(c, tau);
    fs.rmSync(a); fs.rmSync(b);
  }
  const z0 = path.join(outDir, 'k0.zkey'), zkey = path.join(outDir, 'test.zkey'), vk = path.join(outDir, 'vk.json');
  snarkjs('groth16', 'setup', r1cs, tau, z0);
  snarkjs('zkey', 'contribute', z0, zkey, `-e=${Math.random()}`);
  fs.rmSync(z0);
  snarkjs('zkey', 'export', 'verificationkey', zkey, vk);
  return { zkey, vk };
}

/** Throws if the inputs break the circuit's rules. */
export function prove(wasm, zkey, input, outDir) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exit254-'));
  try {
    const inp = path.join(dir, 'in.json'), w = path.join(dir, 'w.wtns');
    fs.writeFileSync(inp, JSON.stringify(input, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    snarkjs('wtns', 'calculate', wasm, inp, w);
    const proof = path.join(outDir, 'proof.json'), signals = path.join(outDir, 'public.json');
    snarkjs('groth16', 'prove', zkey, w, proof, signals);
    return { proof: JSON.parse(fs.readFileSync(proof)), signals: JSON.parse(fs.readFileSync(signals)) };
  } finally { fs.rmSync(dir, { recursive: true }); }
}

export function verifyLocal(vk, outDir) {
  try { return /OK!/.test(snarkjs('groth16', 'verify', vk, path.join(outDir, 'public.json'), path.join(outDir, 'proof.json'))); } catch { return false; }
}
