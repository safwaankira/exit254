// Client side of Quiet Limit: turns a payee and a limit into circuit inputs.
import { createHash } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Same number the contract's payee_field() gives: sha256 of the address, top byte cleared. */
export function payeeField(address) {
  let bits = 0, acc = 0;
  const raw = [];
  for (const c of address) {
    acc = ((acc << 5) | B32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) { bits -= 8; raw.push((acc >> bits) & 255); }
  }
  const key = raw.slice(1, 33);
  const xdr = address[0] === 'C' ? [0, 0, 0, 18, 0, 0, 0, 1, ...key] : [0, 0, 0, 18, 0, 0, 0, 0, 0, 0, 0, 0, ...key];
  const h = createHash('sha256').update(Buffer.from(xdr)).digest();
  h[0] = 0;
  return BigInt('0x' + h.toString('hex'));
}

export function inputs(hash, { payee, limit, salt, amount, paymentId }) {
  const p = payeeField(payee);
  return { commitment: hash([p, BigInt(limit), BigInt(salt)]), payee: p, amount, paymentId, limit, salt };
}
