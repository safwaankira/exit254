// Rewrites a Soroban contract from the BN254 types to the BLS12-381 ones.
// Only mechanical changes. Whatever looks like BN254 and was not changed is reported, never guessed.
import fs from 'node:fs';
import path from 'node:path';
import { NOT_A_POINT, R_BLS, R_BN254, strip, walk } from './lint.js';

const hex = (n) => n.toString(16).padStart(64, '0');
const BN = hex(R_BN254), BLS = hex(R_BLS);

/** The field size, however it was typed: bytes either way round, 64-bit limbs, one hex string or decimal. */
function modulus(s) {
  const bytes = (h) => h.match(/../g), limbs = (h) => h.match(/.{16}/g);
  const swapList = (from, to) => {
    const re = new RegExp(from.map((x) => `0x${x}`).join('(,\\s*)'), 'gi');
    s = s.replace(re, (_, ...gaps) => to.map((x, i) => `0x${x}${i < to.length - 1 ? gaps[i] : ''}`).join(''));
  };
  swapList(bytes(BN), bytes(BLS));
  swapList(bytes(BN).reverse(), bytes(BLS).reverse());
  swapList(limbs(BN), limbs(BLS));
  swapList(limbs(BN).reverse(), limbs(BLS).reverse());
  return s.replace(new RegExp(BN, 'gi'), BLS).replaceAll(R_BN254.toString(), R_BLS.toString());
}

function sizes(s) {
  return s.split('\n').map((l) => (NOT_A_POINT.test(l) ? l : l
    .replace(/\bBytesN<64>/g, 'BytesN<96>')
    .replace(/\bBytesN<128>/g, 'BytesN<192>')
    .replace(/\[(u8|0u8|0); 64\]/g, '[$1; 96]')
    .replace(/\[(u8|0u8|0); 128\]/g, '[$1; 192]'))).join('\n');
}

export function moveRust(src) {
  if (!/bn254/i.test(src)) return src;
  return sizes(modulus(src))
    .replace(/\bcrypto::bn254\b/g, 'crypto::bls12_381')
    .replace(/\.bn254\(\)/g, '.bls12_381()')
    .replace(/\bBN254_(G1|G2|FP)_SERIALIZED_SIZE\b/g, '$1_SERIALIZED_SIZE')
    .replace(/\bBn254(Fr|Fp|G1Affine|G2Affine)\b/g, 'Bls12381$1');
}

const LEFT = [
  [/bn254/i, 'still says BN254'],
  [/30644e72|0x30,\s*0x64,\s*0x4e|43e1f593|2188824287183927522/i, 'still has the BN254 field size'],
  [/(?:BytesN<|; )(?:64|128)[>\]]/, 'kept a 64 or 128 byte size, looks like a signature or key'],
];

/** Lines a person should look at after the rewrite. */
export function leftovers(before, after) {
  if (!/bn254/i.test(before)) return [];
  return strip(after).split('\n').flatMap((l, i) => LEFT.filter(([re]) => re.test(l)).slice(0, 1).map(([, why]) => ({ line: i + 1, why })));
}

// UltraHonk (Noir) and RISC Zero proofs are only made on BN254. Rewriting their verifiers would give ones that check nothing real.
const HONK = /ultrahonk|sumcheck|shplemini|risc[_-]?0|risc_?zero/i;

export function moveContracts(root, out) {
  const changed = [];
  for (const f of walk(root, ['.rs', 'Cargo.toml', 'Cargo.lock'])) {
    const a = fs.readFileSync(f, 'utf8'), honk = f.endsWith('.rs') && HONK.test(f + strip(a)), b = f.endsWith('.rs') && !honk ? moveRust(a) : a;
    const rel = path.relative(root, f), to = path.join(out, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, b);
    if (honk) { changed.honk = [...(changed.honk ?? []), rel]; continue; }
    const left = f.endsWith('.rs') ? leftovers(a, b) : [];
    if (a !== b || left.length) {
      const y = b.split('\n');
      changed.push({ file: rel, lines: a.split('\n').filter((l, i) => l !== y[i]).length, left });
    }
  }
  return changed;
}
