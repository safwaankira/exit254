// snarkjs JSON -> the byte layout Stellar's host functions expect.
const SIZE = { bn128: 32, bls12381: 48 };
const hex = (n, bytes) => BigInt(n).toString(16).padStart(bytes * 2, '0');

export function encoder(curve) {
  const b = SIZE[curve];
  if (!b) throw new Error(`Unknown curve ${curve}`);
  const g1 = (p) => hex(p[0], b) + hex(p[1], b);
  const g2 = (p) => hex(p[0][1], b) + hex(p[0][0], b) + hex(p[1][1], b) + hex(p[1][0], b);
  return {
    proof: (p) => ({ a: g1(p.pi_a), b: g2(p.pi_b), c: g1(p.pi_c) }),
    vk: (v) => ({ alpha: g1(v.vk_alpha_1), beta: g2(v.vk_beta_2), gamma: g2(v.vk_gamma_2), delta: g2(v.vk_delta_2), ic: v.IC.map(g1) }),
  };
}

export const rustBytes = (h) => `[${h.match(/../g).map((x) => `0x${x}`).join(', ')}]`;
