// Asks a live RPC node about every contract in data/mainnet.json: does it agree, and what does it hold?
// Writes data/crosscheck.json. Takes about two minutes.
import fs from 'node:fs';
import path from 'node:path';
import { checkContract, decodeContractId, RPC } from '../src/rpc.js';

const DATA = path.join(import.meta.dirname, '../data');
const { list } = JSON.parse(fs.readFileSync(path.join(DATA, 'mainnet.json')));
const TOKENS = { XLM: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA', USDC: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

/** Balance entry of a built-in asset contract: key is ["Balance", holder]. */
const balanceKey = (token, holder) => Buffer.concat([
  u32(6), u32(1), decodeContractId(token),
  u32(16), u32(1), u32(2), u32(15), u32(7), Buffer.from('Balance\0'), u32(18), u32(1), decodeContractId(holder),
  u32(1)]).toString('base64');

const held = Object.fromEntries(list.map((c) => [c.id, {}]));
for (const [name, token] of Object.entries(TOKENS)) {
  const keys = list.map((c) => balanceKey(token, c.id));
  const r = await fetch(RPC.mainnet[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLedgerEntries', params: { keys } }) });
  for (const e of (await r.json()).result.entries ?? []) {
    const x = Buffer.from(e.xdr, 'base64'), at = x.indexOf('amount\0\0') + 12;
    held[list[keys.indexOf(e.key)].id][name] = Number(x.readBigInt64BE(at + 8)) / 1e7;
  }
}
const rows = [];
for (const c of list) {
  const live = await checkContract(c.id);
  rows.push({ id: c.id, archive: c.verdict, live: live.verdict, ...held[c.id] });
  await wait(700);
}
const sum = (t) => +rows.reduce((n, r) => n + (r[t] ?? 0), 0).toFixed(2);
const out = { checkedAt: new Date().toISOString(), agree: rows.filter((r) => r.archive === r.live).length, of: rows.length, XLM: sum('XLM'), USDC: sum('USDC'), rows };
fs.writeFileSync(path.join(DATA, 'crosscheck.json'), JSON.stringify(out, null, 1));
console.log({ ...out, rows: undefined });
