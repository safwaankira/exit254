// Just enough curve arithmetic to forge a proof in a browser tab. For the demo only:
// it is not constant-time, so never use it with a secret that matters.
import { R_BLS, R_BN254 } from './lint-core.js';

const mod = (a, p) => ((a % p) + p) % p;
function inverse(a, p) {
  let [r0, r1, s0, s1] = [p, mod(a, p), 0n, 1n];
  while (r1) { const q = r0 / r1; [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1]; }
  return mod(s0, p);
}

export const CURVES = {
  bn128: {
    p: 21888242871839275222246405745257275088696311157297823662689037894645226208583n, r: R_BN254, bytes: 32,
    g1: [1n, 2n],
    g2: [
      [10857046999023057135944570762232829481370756359578518086990519993285655852781n, 11559732032986387107991004021392285783925812861821192530917403151452391805634n],
      [8495653923123431417604973247489272438418190587263600148770280649306958101930n, 4082367875863433681332203403145435568316851327593401208105741076214120093531n],
    ],
  },
  bls12381: {
    p: 0x1a0111ea397fe69a4b1ba7b6434bacd764774b84f38512bf6730d2a0f6b0f6241eabfffeb153ffffb9feffffffffaaabn, r: R_BLS, bytes: 48,
    g1: [
      0x17f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac586c55e83ff97a1aeffb3af00adb22c6bbn,
      0x08b3f481e3aaa0f1a09e30ed741d8ae4fcf5e095d5d00af600db18cb2c04b3edd03cc744a2888ae40caa232946c5e7e1n,
    ],
    g2: [
      [0x024aa2b2f08f0a91260805272dc51051c6e47ad4fa403b02b4510b647ae3d1770bac0326a805bbefd48056c8c121bdb8n, 0x13e02b6052719f607dacd3a088274f65596bd0d09920b61ab5da61bbdc7f5049334cf11213945d57e5ac7d055d042b7en],
      [0x0ce5d527727d6e118cc9cdc6da2e351aadfd9baa8cbdd3a76d429a695160d12c923ac9cc3baca289e193548608b82801n, 0x0606c4a02ea734cc32acd2b02bc28b99cb3e287e85a763af267492ab572e99ab3f370d275cec1da1aaa9075ff05f79ben],
    ],
  },
};

// G1 works over numbers, G2 over pairs of them (u * u = -1 on both curves). Same formulas, different fields.
const field = (p) => ({
  add: (a, b) => mod(a + b, p), sub: (a, b) => mod(a - b, p), mul: (a, b) => mod(a * b, p),
  inv: (a) => inverse(a, p), same: (a, b) => a === b,
});
const pairs = (p) => ({
  add: (a, b) => [mod(a[0] + b[0], p), mod(a[1] + b[1], p)], sub: (a, b) => [mod(a[0] - b[0], p), mod(a[1] - b[1], p)],
  mul: (a, b) => [mod(a[0] * b[0] - a[1] * b[1], p), mod(a[0] * b[1] + a[1] * b[0], p)],
  inv: (a) => { const n = inverse(a[0] * a[0] + a[1] * a[1], p); return [mod(a[0] * n, p), mod(-a[1] * n, p)]; },
  same: (a, b) => a[0] === b[0] && a[1] === b[1],
});

function add(F, a, b) {
  if (!a || !b) return a ?? b;
  let slope;
  if (F.same(a[0], b[0])) {
    if (!F.same(a[1], b[1])) return null;
    const xx = F.mul(a[0], a[0]);
    slope = F.mul(F.add(F.add(xx, xx), xx), F.inv(F.add(a[1], a[1])));
  } else slope = F.mul(F.sub(b[1], a[1]), F.inv(F.sub(b[0], a[0])));
  const x = F.sub(F.sub(F.mul(slope, slope), a[0]), b[0]);
  return [x, F.sub(F.mul(slope, F.sub(a[0], x)), a[1])];
}

function times(F, point, k) {
  let out = null;
  for (const bit of k.toString(2)) { out = add(F, out, out); if (bit === '1') out = add(F, out, point); }
  return out;
}

const hex = (n, bytes) => n.toString(16).padStart(bytes * 2, '0');

/** k times the generator, in the byte layout Stellar expects. */
export function g1(curve, k) {
  const c = CURVES[curve];
  return times(field(c.p), c.g1, mod(k, c.r)).map((x) => hex(x, c.bytes)).join('');
}
export function g2(curve, k) {
  const c = CURVES[curve];
  return times(pairs(c.p), c.g2, mod(k, c.r)).flatMap(([re, im]) => [hex(im, c.bytes), hex(re, c.bytes)]).join('');
}

/**
 * A proof for any statement, true or not, from the secret numbers behind a verifying key.
 * Normally nobody knows them: they are thrown away when the key is made, and finding them again
 * from the public key is the hard problem the curve is there for.
 */
export function forge(curve, secret, signals) {
  const { r } = CURVES[curve], { alpha, beta, gamma, delta, ic } = secret;
  const [a, b] = [0, 0].map(() => BigInt(`0x${[...crypto.getRandomValues(new Uint8Array(31))].map((x) => hex(BigInt(x), 1)).join('')}`) + 1n);
  const x = signals.reduce((sum, s, i) => sum + BigInt(s) * ic[i + 1], ic[0]);
  const c = (a * b - alpha * beta - x * gamma) * inverse(delta, r);
  return { a: g1(curve, a), b: g2(curve, b), c: g1(curve, c) };
}

export { inverse, mod };
