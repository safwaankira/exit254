// Noir programs compiled over BLS12-381 by nbls (github.com/hisoka-io/noir-groth16-bls12-381, MIT or Apache-2.0)
// come with proofs in Ethereum's byte layout. This turns them into Stellar's, for contracts/verifier.
import { CURVES } from './curve.js';

const { p } = CURVES.bls12381;
/** 64-byte words, each a 48-byte number behind 16 zero bytes. */
function numbers(hex) {
  const h = String(hex).replace(/^0x/, ''), out = h.match(/[0-9a-fA-F]{128}/g) ?? [];
  if (!h || out.length * 128 !== h.length || out.some((w) => !/^0{32}/.test(w))) throw new Error('Not an EIP-2537 point.');
  return out.map((w) => BigInt(`0x${w}`));
}
const bytes = (n) => n.toString(16).padStart(96, '0');
const minus = (n) => (n ? p - n : n);
const g1 = (hex) => numbers(hex).map(bytes).join('');
// Ethereum writes the real part first, Stellar the imaginary part.
const g2 = (hex, flip) => { const [x0, x1, y0, y1] = numbers(hex); return [x1, x0, ...(flip ? [minus(y1), minus(y0)] : [y1, y0])].map(bytes).join(''); };

/** nbls negates three points of the key in advance. The Stellar verifier negates A instead, so they are turned back. */
export const keyFromNbls = (v) => ({ alpha: g1(v.alpha_g1), beta: g2(v.neg_beta_g2, true), gamma: g2(v.neg_gamma_g2, true), delta: g2(v.neg_delta_g2, true), ic: v.ic.map(g1) });

const big = (h) => BigInt(`0x${h}`).toString(), at = (h, i) => big(h.slice(i * 96, i * 96 + 96));
const p1 = (h) => [at(h, 0), at(h, 1), '1'], p2 = (h) => [[at(h, 1), at(h, 0)], [at(h, 3), at(h, 2)], ['1', '0']];
/** The same key and proof in snarkjs's format, so a second program can check them before anything is deployed. */
export const forSnarkjs = (vk, { proof, signals }) => ({
  vk: { protocol: 'groth16', curve: 'bls12381', nPublic: signals.length, vk_alpha_1: p1(vk.alpha), vk_beta_2: p2(vk.beta), vk_gamma_2: p2(vk.gamma), vk_delta_2: p2(vk.delta), IC: vk.ic.map(p1) },
  proof: { protocol: 'groth16', curve: 'bls12381', pi_a: p1(proof.a), pi_b: p2(proof.b), pi_c: p1(proof.c) },
  public: signals,
});

export function proofFromNbls({ proof, public_inputs }) {
  const h = proof.replace(/^0x/, '');
  return { proof: { a: g1(h.slice(0, 256)), b: g2(h.slice(256, 768)), c: g1(h.slice(768)) }, signals: public_inputs.map((x) => BigInt(`0x${x.replace(/^0x/, '')}`).toString()) };
}
