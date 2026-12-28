// One honest input per circuit, plus one that breaks its main rule.
// Written from reading the public circuits. No code from these projects is run.
import { poseidon as H } from '../src/poseidon.js';

const zeros = (n) => Array(n).fill(0);
/** Root of a tree where our leaf sits leftmost and siblings are 1..depth. */
const climb = (leaf, depth) => {
  const path = Array.from({ length: depth }, (_, i) => BigInt(i + 1));
  return { path, root: path.reduce((h, s) => H([h, s]), leaf) };
};

export const RECIPES = {
  'vwfest/agentvault:circuits/bid-validity/bid_validity.circom': () => {
    const ok = { bid_amount: 900, salt: 12345678901234567890n, auction_id: 3, max_budget: 1000, bidder_hash: 777 };
    return { rule: 'A sealed bid stays within the budget', ok, bad: { ...ok, bid_amount: 1001 } };
  },
  'faroukobayanju/detent:circuits/blind_policy.circom': () => {
    const { path, root } = climb(H([111, 222, 5000, 987654321]), 4);
    const ok = { policyRoot: root, recipientField: 111, tokenField: 222, amount: 4000, payloadField: 7, secretPerTxCap: 5000, secretSalt: 987654321, pathElements: path, pathIndices: zeros(4) };
    return { rule: 'A payout stays under a private cap', ok, bad: { ...ok, amount: 6000 } };
  },
  'GTU-Blockchain/evenhand:circuits/src/main.circom': () => {
    const secret = 42n, N = 4, activeFrom = 1, category = 2, period = 10;
    const { path, root } = climb(H([H([secret]), N, activeFrom]), 10);
    const k = [0, 1, 0, 0, 0];
    const nullifier = [0, 1, 2, 3, 4].map((i) => (i < 2 ? H([secret, category, period, k[i]]) : 0n));
    const ok = { root, category, period, consortiumId: 5, merchantId: 6, count: 2, nullifier, secret, N, activeFrom, pathElements: path, pathIndices: zeros(10), k };
    return { rule: 'A household spends only its own coupons', ok, bad: { ...ok, count: 3 } };
  },
  'CrowAleksito/quorum-zero:circuits/quorum_vote.circom': () => {
    const s = 11n, n = 22n, ext = 33n, { path, root } = climb(H([s, n]), 12);
    const ok = { merkleRoot: root, nullifierHash: H([n, ext]), externalNullifier: ext, voteChoice: 1, identitySecret: s, identityNullifier: n, pathElements: path, pathIndices: zeros(12) };
    return { rule: 'Only members vote, once, for a real option', ok, bad: { ...ok, voteChoice: 3 } };
  },
  'ALFA117/MongliPool:circuits/withdraw.circom': () => {
    const secret = 5n, nul = 6n, amount = 100n, { path, root } = climb(H([secret, nul, amount]), 20);
    const ok = { secret, nullifierSecret: nul, amount, poolPathElements: path, poolPathIndices: zeros(20), aspPathElements: path, aspPathIndices: zeros(20), poolMerkleRoot: root, aspMerkleRoot: root, nullifierHash: H([nul]), recipient: 99, amountPub: amount };
    return { rule: 'You withdraw exactly what you deposited', ok, bad: { ...ok, amountPub: 101 } };
  },
  'zerowage-protocol/ZeroWage:circuits/payroll.circom': () => {
    const salaries = [3000, 3500, 4000, ...zeros(17)];
    const ok = { salaries, total: 10500, min_salary: 2500, n_recipients: 3, commitment: H(salaries.slice(0, 8)) };
    return { rule: 'Everyone on the payroll gets the minimum', ok, bad: { ...ok, min_salary: 3200 } };
  },
  'zerowage-protocol/ZeroWage:circuits/payroll_v2.circom': () => {
    const salaries = [3000, 3500, 4000, ...zeros(17)], e = 71, c = 72;
    const commitment = H([H(salaries.slice(0, 8)), H(salaries.slice(8, 16)), H([...salaries.slice(16), 0, 0, 0, 0])]);
    const ok = { salaries, total: 10500, min_salary: 2500, n_recipients: 3, commitment, employer_digest: e, cycle_digest: c, statement_binding: H([20261227, e, c, commitment]) };
    return { rule: 'Everyone on the payroll gets the minimum', ok, bad: { ...ok, min_salary: 3200 } };
  },
  'ZKELLA-org/zkella:circuits/swap/swap_fairness.circom': () => {
    const amount_in = 500n, min = 480n, nonce = 9n;
    const ok = { intent_nonce: nonce, amount_in, intent_commitment: H([H([1, 2]), H([amount_in * 2n ** 64n + min, nonce])]), asset_in: 1, asset_out: 2, amount_out: 490, min_amount_out: min };
    return { rule: 'A swap pays at least the promised minimum', ok, bad: { ...ok, amount_out: 479 } };
  },
  'ZKELLA-org/zkella:circuits/shield/shield.circom': () => {
    const value = 250, asset_id = 1, rho = 2, rcm = 3, rcv = 4, pk = 5;
    const ok = { value, asset_id, rho, rcm, rcv, pk, commitment: H([H([H([value, asset_id]), H([rho, rcm])]), pk]), value_commit: H([value, rcv]), pub_value: value, pub_asset_id: asset_id };
    return { rule: 'A deposit note holds the amount deposited', ok, bad: { ...ok, pub_value: 251 } };
  },
  'ZK-VOTE/ZK-VOTE:circuits/weighted_vote.circom': () => {
    const ok = { balanceCommitment: H([40, 8]), maxSupply: 1000, voteWeight: 40, balance: 40, blindingFactor: 8 };
    return { rule: 'Vote weight equals the balance held', ok, bad: { ...ok, voteWeight: 41 } };
  },
};
