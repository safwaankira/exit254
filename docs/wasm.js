// Reads the import section of a Soroban wasm. Runs in Node and in the browser.
// A contract can only reach a curve through a host function, and every host
// function it can reach is listed in its imports. So this needs no guessing.

export const HOST = {
  m: 'bn254_g1_add', n: 'bn254_g1_mul', o: 'bn254_multi_pairing_check', r: 'bn254_g1_msm',
  s: 'bn254_fr_add', t: 'bn254_fr_sub', u: 'bn254_fr_mul', v: 'bn254_fr_pow', w: 'bn254_fr_inv',
  z: 'bn254_g1_is_on_curve',
  g: 'bls12_381_multi_pairing_check',
  p: 'poseidon_permutation', q: 'poseidon2_permutation',
};
for (const c of '456789abcdefhijklxy') HOST[c] = 'bls12_381';

function leb(b, i) {
  let r = 0, s = 0, x;
  do {
    if (i >= b.length) throw new Error('truncated wasm');
    x = b[i++];
    r += (x & 127) * 2 ** s;
    s += 7;
  } while (x & 128);
  return [r, i];
}

export function readImports(b) {
  if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d) throw new Error('not a wasm file');
  const out = [];
  let i = 8;
  while (i < b.length) {
    const id = b[i];
    let size;
    [size, i] = leb(b, i + 1);
    if (id === 2) {
      let j = i, count;
      [count, j] = leb(b, j);
      const str = () => {
        let n;
        [n, j] = leb(b, j);
        const s = String.fromCharCode(...b.subarray(j, j + n));
        j += n;
        return s;
      };
      for (let k = 0; k < count; k++) {
        const module = str(), name = str(), kind = b[j++];
        if (kind !== 0) throw new Error('unexpected import kind for a Soroban contract');
        [, j] = leb(b, j);
        out.push({ module, name });
      }
      return out;
    }
    i += size;
  }
  return out;
}

/**
 * exposed: the wasm calls the BN254 pairing check, so a proof on that curve decides something.
 * uses:    BN254 arithmetic without a pairing check (commitments, ring signatures).
 * clear:   no BN254 host function at all.
 */
export function classify(bytes) {
  const imports = readImports(bytes);
  const crypto = imports.filter((x) => x.module === 'c').map((x) => HOST[x.name]).filter(Boolean);
  const bn254 = [...new Set(crypto.filter((n) => n.startsWith('bn254')))];
  return {
    verdict: bn254.includes('bn254_multi_pairing_check') ? 'exposed' : bn254.length ? 'uses' : 'clear',
    bn254,
    bls12_381: crypto.some((n) => n.startsWith('bls12_381')),
    poseidon: crypto.some((n) => n.startsWith('poseidon')),
    upgradeable: imports.some((x) => x.module === 'l' && (x.name === '6' || x.name === 'j')),
  };
}
