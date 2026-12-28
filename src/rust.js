// Rewrites a Soroban contract from the BN254 types to the BLS12-381 ones.
// Only mechanical changes. Point sizes change only in files that already use BN254.
import fs from 'node:fs';
import path from 'node:path';
import { walk } from './lint.js';

const R_BLS_HEX = '73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001';
const R_BN_HEX = '30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001';

function modulus(s) {
  const bn = R_BN_HEX.match(/../g), bls = R_BLS_HEX.match(/../g);
  const re = new RegExp(bn.map((x) => `0x${x}`).join('(,\\s*)'), 'gi');
  return s
    .replace(re, (_, ...g) => bls.map((x, i) => `0x${x}${i < 31 ? g[i] : ''}`).join(''))
    .replace(new RegExp(R_BN_HEX, 'gi'), R_BLS_HEX);
}

export function moveRust(src) {
  if (!/bn254/i.test(src)) return src;
  return modulus(src)
    .replace(/\bcrypto::bn254\b/g, 'crypto::bls12_381')
    .replace(/\.bn254\(\)/g, '.bls12_381()')
    .replace(/\bBN254_(G1|G2|FP)_SERIALIZED_SIZE\b/g, '$1_SERIALIZED_SIZE')
    .replace(/\bBn254(Fr|Fp|G1Affine|G2Affine)\b/g, 'Bls12381$1')
    .replace(/\bBytesN<64>/g, 'BytesN<96>')
    .replace(/\bBytesN<128>/g, 'BytesN<192>')
    .replace(/\[u8; 64\]/g, '[u8; 96]')
    .replace(/\[u8; 128\]/g, '[u8; 192]');
}

export function moveContracts(root, out) {
  const changed = [];
  for (const f of walk(root, ['.rs', 'Cargo.toml', 'Cargo.lock'])) {
    const a = fs.readFileSync(f, 'utf8'), b = f.endsWith('.rs') ? moveRust(a) : a;
    const rel = path.relative(root, f), to = path.join(out, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, b);
    if (a !== b) {
      const y = b.split('\n');
      changed.push({ file: rel, lines: a.split('\n').filter((l, i) => l !== y[i]).length });
    }
  }
  return changed;
}
