// Inputs we wrote for one program each from 8 public Stellar apps: an honest one, and one that breaks the program's main rule.
import { permutation, poseidon2 as h } from '../../src/poseidon2.js';

const zeros = (n) => Array(n).fill(0n), ladder = (n) => Array.from({ length: n }, (_, i) => BigInt(1000 + i));
const root = (leaf, siblings, bits, node = (a, b) => h([a, b])) => siblings.reduce((cur, s, i) => (bits[i] ? node(s, cur) : node(cur, s)), leaf);
const pair = (a, b) => permutation([a, b, 0n, 2n << 64n])[0], bare = (a, b) => permutation([a, b, 0n, 0n])[0];

const obol = (() => { const s = ladder(20), b = s.map((_, i) => BigInt(i % 2)), [nullifier, secret, epoch] = [7n, 9n, 3n], leaf = h([nullifier, secret]); return { root: root(leaf, s, b.map(Number)), identity_commitment: leaf, nullifier_hash: h([nullifier, epoch]), epoch, nullifier, secret, path_siblings: s, path_bits: b }; })();
const nullis = (() => { const s = ladder(8), b = s.map((_, i) => BigInt(i % 2)), k = 77n, [policy_id, app_domain_hash, action_id] = [1n, 2n, 3n]; return { policy_id, app_domain_hash, action_id, approved_root: root(h([k]), s, b.map(Number)), nullifier: h([k, policy_id, app_domain_hash, action_id]), credential_secret: k, path_siblings: s, path_bits: b }; })();
const decoy = (() => { const s = ladder(20), b = s.map((_, i) => BigInt(i % 2)), [nullifier, secret, tripwire, wasm_hi, wasm_lo] = [5n, 6n, 0x7219n, 0x1111n, 0x2222n]; return { root: root(h([nullifier, secret, wasm_hi, wasm_lo]), s, b.map(Number)), nullifier_hash: h([nullifier, tripwire]), recipient: 171n, tripwire, wasm_hi, wasm_lo, nullifier, secret, path_siblings: s, path_bits: b }; })();
const kyc = (dob) => ({ name_hash: 11n, id_hash: 12n, dob_timestamp: dob, secret: 13n, commitment: h([11n, 12n, dob, 13n]), nullifier: h([13n, 99n]), stellar_address: 99n, current_timestamp: 1798500000n, min_age_secs: 567648000n });
const send = (to, back) => { const s = [...ladder(3), ...zeros(29)], key = 21n, all = 1000n; return { merkle_root: root(h([key, all]), s.slice(0, 3), [0, 1, 0]), nullifier_hash: h([key, 0n]), recipient_commitment: h([22n, to]), change_commitment: h([23n, back]), unshield_amount: 0n, input_amount: all, secret_key: key, depth: 3n, indices: s.map((_, i) => i === 1), siblings: s, recipient_secret: 22n, recipient_amount: to, change_secret: 23n, change_amount: back }; };
const withdraw = (amount) => { const note = (n, rho, blind) => pair(pair(2n, n), pair(3n, pair(rho, blind))), s = ladder(8), b = s.map((_, i) => i % 2 === 1), left = 10000n - amount; return { note_amount: 10000n, withdraw_amount: amount, root: root(note(10000n, 4n, 5n), s, b, pair), nullifier: pair(6n, 4n), token_digest: 2n, recipient_digest: 8n, change_commitment: left > 0n ? note(left, 14n, 15n) : 0n, asset_digest: 2n, owner_digest: 3n, rho_digest: 4n, blinding: 5n, spend_secret_digest: 6n, path_siblings: s, path_indices: b, change_rho_digest: 14n, change_blinding: 15n, zero_value: 0n }; };
const aid = (leaf) => ({ root: bare(bare(1n, 2n), 3n), nullifier: bare(leaf, 9001n), leaf, nullifier_secret: 9001n, sibling1: 2n, sibling2: 3n, is_left1: true, is_left2: true });
const trade = (direction) => ({ amount: 500n, direction, entry_price: 64000n, salt: 31n, secret: 32n });

export const CASES = [
  { repo: 'Alike001/aidshield-zk-stellar', program: 'circuits/aidshield', rule: 'Only people on the aid list can claim', good: aid(1n), bad: aid(4n) },
  { repo: '0day-Ashish/luminar.io', program: 'circuits/kyc_proof', rule: 'The person is over the minimum age', good: kyc(946684800n), bad: kyc(1700000000n) },
  { repo: 'chigozzdevv/PNLX', program: 'circuits/withdraw', rule: 'Nobody withdraws more than their note holds', good: withdraw(4000n), bad: withdraw(10001n) },
  { repo: 'ELDEVODE/fydel', program: 'circuits/private_send', rule: 'A private payment creates no money', good: send(400n, 600n), bad: send(400n, 601n) },
  { repo: 'capinhoooo/decoy', program: 'zk/anon_claim', rule: 'A bounty claim matches the registered code', good: decoy, bad: { ...decoy, wasm_lo: 0x3333n } },
  { repo: 'Enoch208/nullis', program: 'circuits/nullis', rule: 'Only approved members act, once each', good: nullis, bad: { ...nullis, credential_secret: 78n } },
  { repo: 'RomarioKavin1/obol', program: 'circuits/liveness', rule: 'Only a registered person can check in', good: obol, bad: { ...obol, root: obol.root + 1n } },
  { repo: 'Tofunmi1/cerida', program: 'tee-zk-stellar/circuit', rule: 'An order is either long or short', good: trade(1n), bad: trade(2n) },
];

const show = (v) => (Array.isArray(v) ? `[${v.map(show).join(', ')}]` : typeof v === 'boolean' ? String(v) : `"${v}"`);
export const toml = (input) => `${Object.entries(input).map(([k, v]) => `${k} = ${show(v)}`).join('\n')}\n`;
