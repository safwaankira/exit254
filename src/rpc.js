// Fetches a contract's code straight from a Stellar RPC node. No SDK, no key.
// Runs in Node and in the browser.
import { classify } from './wasm.js';

export const RPC = {
  mainnet: ['https://mainnet.sorobanrpc.com', 'https://rpc.lightsail.network'],
  testnet: ['https://soroban-testnet.stellar.org', 'https://soroban-rpc.testnet.stellar.gateway.fm', 'https://rpc.ankr.com/stellar_testnet_soroban'],
};

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function crc16(b) {
  let crc = 0;
  for (const x of b) {
    crc ^= x << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function decodeContractId(id) {
  if (!/^C[A-Z2-7]{55}$/.test(id)) throw new Error('A contract ID starts with C and has 56 characters.');
  let bits = 0, acc = 0;
  const out = [];
  for (const ch of id) {
    acc = (acc << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
  }
  const body = Uint8Array.from(out.slice(0, 33));
  if (crc16(body) !== (out[33] | (out[34] << 8))) throw new Error('That contract ID has a typo (checksum does not match).');
  return body.slice(1);
}

export function encodeContractId(raw) {
  const body = [2 << 3, ...raw];
  const crc = crc16(body);
  let bits = 0, acc = 0, s = '';
  for (const x of [...body, crc & 255, crc >> 8]) {
    acc = (acc << 8) | x;
    bits += 8;
    while (bits >= 5) { bits -= 5; s += B32[(acc >> bits) & 31]; acc &= (1 << bits) - 1; }
  }
  return s;
}

const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const rd = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const b64 = (a) => btoa(String.fromCharCode(...a));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// LedgerKey: CONTRACT_DATA(6) + contract address(1) + the instance key(20) + persistent(1)
const instanceKey = (raw) => b64([...u32(6), ...u32(1), ...raw, ...u32(20), ...u32(1)]);
// LedgerKey: CONTRACT_CODE(7) + wasm hash
const codeKey = (hash) => b64([...u32(7), ...hash]);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(url, keys, signal) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLedgerEntries', params: { keys } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return new Map((j.result.entries ?? []).map((e) => [e.key, unb64(e.xdr)]));
}

// Asks the first node. If it is slow (2 seconds) or fails, the next one is asked too, and the first answer wins.
async function entries(urls, keys) {
  if (!keys.length) return new Map();
  let last;
  for (let round = 0; round < 2; round++) {
    if (round) await wait(1500);
    const stop = new AbortController(), tries = [];
    for (const url of urls) {
      const before = tries.at(-1);
      tries.push((async () => {
        if (before) await Promise.race([wait(2000), before.then(() => wait(2000), () => {})]);
        return ask(url, keys, stop.signal);
      })());
    }
    try { return await Promise.any(tries); } catch (e) { last = e.errors.at(-1); } finally { stop.abort(); }
  }
  throw new Error(`Could not reach the Stellar network (${last.message}). Try again in a minute.`);
}

/** Contract addresses written inside an instance's own storage. */
export function storedContracts(b, self) {
  const found = new Set();
  for (let i = 0; i + 40 <= b.length; i += 4) {
    if (rd(b, i) === 18 && rd(b, i + 4) === 1) {
      const id = encodeContractId(b.subarray(i + 8, i + 40));
      if (id !== self) found.add(id);
    }
  }
  return [...found];
}

// Two requests however many contracts are asked for: all instances, then all code.
async function load(url, ids) {
  const out = new Map(), pending = [];
  const keys = ids.map((id) => instanceKey(decodeContractId(id)));
  const inst = await entries(url, keys);
  // data type, ext, address type, 32 bytes, key type, durability, then ScVal instance(19) + executable type
  const at = 4 + 4 + 4 + 32 + 4 + 4;
  ids.forEach((id, i) => {
    const b = inst.get(keys[i]);
    if (!b || rd(b, at) !== 19) out.set(id, { status: 'missing' });
    else if (rd(b, at + 4) === 1) out.set(id, { status: 'token' });
    else if (rd(b, at + 4) !== 0) out.set(id, { status: 'unsupported' });
    else pending.push({ id, key: codeKey(b.slice(at + 8, at + 40)), linked: storedContracts(b.subarray(at + 40), id) });
  });
  const code = await entries(url, [...new Set(pending.map((p) => p.key))]);
  for (const p of pending) {
    const c = code.get(p.key);
    if (!c) { out.set(p.id, { status: 'no-code' }); continue; }
    const o = rd(c, 4) === 1 ? 8 + 48 : 8;
    out.set(p.id, { status: 'ok', wasm: c.slice(o + 36, o + 36 + rd(c, o + 32)), linked: p.linked });
  }
  return out;
}

/**
 * Follows stored contract addresses up to `depth` steps and `budget` contracts.
 * "clear" is only said when every contract on the way was read.
 */
export async function checkContract(id, network = 'mainnet', { depth = 3, budget = 60 } = {}) {
  const url = RPC[network];
  if (!url) throw new Error(`Unknown network "${network}". Use mainnet or testnet.`);
  const base = { id, network };
  const c = (await load(url, [id])).get(id);
  if (c.status === 'token') return { ...base, verdict: 'clear', reason: 'Built-in Stellar asset contract, no custom code.' };
  if (c.status !== 'ok') {
    return { ...base, verdict: 'unknown', reason: { missing: `No live contract with this ID on ${network}.`, 'no-code': 'The contract exists but its code is archived.', unsupported: 'This contract uses an executable type Exit254 cannot read yet.' }[c.status] };
  }
  const own = classify(c.wasm);
  if (own.verdict === 'exposed') return { ...base, ...own, reason: 'It checks BN254 proofs itself.' };

  const seen = new Set([id]);
  let next = c.linked, read = 0, unread = 0;
  for (let step = 1; step <= depth && next.length; step++) {
    const fresh = [...new Set(next)].filter((x) => !seen.has(x)), now = fresh.slice(0, budget - read);
    unread += fresh.length - now.length;
    now.forEach((x) => seen.add(x));
    next = [];
    const via = [];
    for (const [other, o] of await load(url, now)) {
      read++;
      if (o.status === 'token') continue;
      if (o.status !== 'ok') { unread++; continue; }
      if (classify(o.wasm).verdict === 'exposed') via.push(other);
      next.push(...o.linked);
    }
    if (via.length) {
      return { ...base, ...own, verdict: 'indirect', via, steps: step, reason: step === 1 ? 'It stores the address of a contract that checks BN254 proofs.' : `A contract ${step} steps away checks BN254 proofs.` };
    }
  }
  unread += [...new Set(next)].filter((x) => !seen.has(x)).length;
  if (own.verdict === 'uses') return { ...base, ...own, reason: 'It does BN254 arithmetic but checks no proofs with it.' };
  if (unread) return { ...base, ...own, verdict: 'unknown', reason: `Its own code is clear, but ${unread} contract${unread > 1 ? 's' : ''} it links to could not be read.` };
  return { ...base, ...own, linked: read, reason: `No BN254 call in its code${read ? ` or in the ${read} contract${read > 1 ? 's' : ''} it links to` : ''}. Addresses kept outside its main storage are not seen.` };
}
