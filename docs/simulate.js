// Asks a Stellar node what a contract call would do, without sending it. No wallet, no key, no fee, no SDK.
import { decodeContractId, RPC } from './rpc.js';

const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const big = (n, bytes) => Array.from({ length: bytes }, (_, i) => Number((BigInt.asUintN(bytes * 8, n) >> BigInt(8 * (bytes - 1 - i))) & 255n));
const pad = (b) => [...u32(b.length), ...b, ...Array((4 - (b.length % 4)) % 4).fill(0)];
const text = (s) => pad([...new TextEncoder().encode(s)]);
const unhex = (h) => h.match(/../g).map((x) => parseInt(x, 16));

/** The 32 key bytes inside a G... account address. */
export function accountKey(g) {
  let acc = 0, bits = 0;
  const out = [];
  for (const ch of g) { acc = ((acc << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch)) & 0xffff; bits += 5; if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); } }
  return out.slice(1, 33);
}

// Contract values as XDR
const address = (a) => (a[0] === 'C' ? [...u32(1), ...decodeContractId(a)] : [...u32(0), ...u32(0), ...accountKey(a)]);
export const val = {
  u256: (n) => [...u32(11), ...big(n, 32)],
  i128: (n) => [...u32(10), ...big(n, 16)],
  address: (a) => [...u32(18), ...address(a)],
  /** Keys must be in alphabetical order, as a, b, c are. */
  bytesMap: (o) => [...u32(17), ...u32(1), ...u32(Object.keys(o).length), ...Object.entries(o).flatMap(([k, h]) => [...u32(15), ...text(k), ...u32(13), ...pad(unhex(h))])],
};

/** A payee as the one number the contract and the circuit use: sha256 of the address, top byte cleared. */
export async function payeeField(a) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from([...u32(18), ...address(a)])));
  h[0] = 0;
  return h.reduce((n, x) => (n << 8n) | BigInt(x), 0n);
}

const envelope = (from, contract, fn, args) => [
  ...u32(2), ...u32(0), ...accountKey(from), ...u32(100), ...big(1n, 8), ...u32(0), ...u32(0),
  ...u32(1), ...u32(0), ...u32(24), ...u32(0), ...address(contract), ...text(fn), ...u32(args.length), ...args.flat(), ...u32(0),
  ...u32(0), ...u32(0),
];

/** { ok, code } where code is the contract's own error number, or { ok, result } with the raw return value. */
export async function simulate(network, from, contract, fn, args) {
  const transaction = btoa(String.fromCharCode(...envelope(from, contract, fn, args)));
  let last;
  for (const url of RPC[network]) {
    try {
      const r = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'simulateTransaction', params: { transaction } }),
      }).then((x) => x.json());
      if (r.error) throw new Error(r.error.message);
      const { error, results, latestLedger } = r.result;
      if (error) return { ok: false, code: +(error.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? 0), error, ledger: latestLedger };
      return { ok: true, result: Uint8Array.from(atob(results[0].xdr), (c) => c.charCodeAt(0)), ledger: latestLedger };
    } catch (e) { last = e; }
  }
  throw new Error(`Could not reach the Stellar ${network}. Try again in a minute.`, { cause: last });
}

/** Reads an i128 return value. */
export const i128 = (b) => b.slice(4, 20).reduce((n, x) => (n << 8n) | BigInt(x), 0n);
