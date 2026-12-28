// Answers getLedgerEntries for a made-up set of contracts: { id: [wasm, [linked ids]] }.
import { createHash } from 'node:crypto';
import { decodeContractId } from '../src/rpc.js';

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const address = (id) => Buffer.concat([u32(1), Buffer.from(decodeContractId(id))]);

export function fakeRpc(world) {
  const entries = new Map();
  for (const [id, [wasm, links]] of Object.entries(world)) {
    const hash = createHash('sha256').update(wasm).digest();
    const key = Buffer.concat([u32(6), address(id), u32(20), u32(1)]).toString('base64');
    entries.set(key, Buffer.concat([u32(6), u32(0), address(id), u32(20), u32(1), u32(19), u32(0), hash, ...links.flatMap((l) => [u32(18), address(l)])]).toString('base64'));
    entries.set(Buffer.concat([u32(7), hash]).toString('base64'), Buffer.concat([u32(7), u32(0), hash, u32(wasm.length), wasm]).toString('base64'));
  }
  return async (_, { body }) => {
    const { keys } = JSON.parse(body).params;
    return new Response(JSON.stringify({ result: { entries: keys.filter((k) => entries.has(k)).map((k) => ({ key: k, xdr: entries.get(k) })) } }));
  };
}
