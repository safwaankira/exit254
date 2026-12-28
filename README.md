# Exit254

**Moves a Stellar zero-knowledge app off BN254, or shows you the exact line that makes moving it risky.**

[Live checker](https://safwaankira.github.io/exit254/): paste any contract ID. No wallet, no login.

![The checker after finding an exposed contract](site/lights-out.png)

On 6 December 2026 the Ethereum Foundation [warned](https://blog.ethereum.org/2026/12/06/bn254-security-warning) that BN254 should be treated as insecure, even against ordinary computers. Stellar added BN254 to its contracts in January, and it is what Circom, Noir and RISC Zero proofs on Stellar use by default. OpenZeppelin says its own Stellar Confidential Token [uses BN254 and is being redesigned](https://www.openzeppelin.com/news/bn254-warning-what-to-do-next).

**Who it is for:** anyone with a Circom Groth16 app on Stellar, or about to ship one.

## How to run

Needs Node 20 or newer. No Rust, no circom install, no keys, no environment variables.

```bash
git clone https://github.com/safwaankira/exit254 && cd exit254
npm install
npm run demo
```

The demo takes a few seconds. It moves a small app, proves with it, shows a dishonest proof can't be made, and checks both versions live on testnet.

On your own project:

```bash
node bin/exit254.js check <contract ID>          # add --testnet for testnet
node bin/exit254.js check <build.wasm>
node bin/exit254.js check <project folder>
node bin/exit254.js move  <project folder> --out <new folder>
```

`check` exits with 0 (clear), 1 (needs work) or 2 (could not tell), so it fits in CI.

## What it found

**Mainnet.** We read every contract program in Stellar's public history archive at ledger 66,236,607: 6,650 programs. 97 check BN254 proofs. 26 live contracts run one, and 39 more store the address of one. The live check over RPC, a separate code path, gave the same answer for all 65. Little money sits behind them today: about 2,770 XLM and 105 USDC, plus a few private tokens.
Data: [`data/mainnet.json`](data/mainnet.json), [`data/programs.csv`](data/programs.csv). Rebuild: [`census/run.sh`](census/run.sh).

**12 public Stellar apps, 47 circuits.** 17 moved, 24 stopped, 5 were already off BN254, 1 would not compile as published. For 10 of the 17 we wrote an honest input and a dishonest one. All 10 honest proofs verified on testnet. All 10 dishonest ones were refused.

| Circuit | Its rule | Proof on BLS12-381 |
| --- | --- | --- |
| [MongliPool](https://github.com/ALFA117/MongliPool/tree/84e4b85ae01d33d956331aadfe13678ae183ab28) `withdraw.circom` | You withdraw exactly what you deposited | [verified](https://stellar.expert/explorer/testnet/tx/2ac4e9993abd9689d246b7257655ed1f56d002ac47e57946c6a314453bc2026f) |
| [quorum-zero](https://github.com/CrowAleksito/quorum-zero/tree/005608b56d3f5a8335c8ec153b716002321eeadd) `quorum_vote.circom` | Only members vote, once, for a real option | [verified](https://stellar.expert/explorer/testnet/tx/e77884109af531562877d4f18d7ba8a4420c17c20d7f7abb797aff036404616c) |
| [evenhand](https://github.com/GTU-Blockchain/evenhand/tree/be496ffcbf8d209f44852db01abf86800bf10da5) `main.circom` | A household spends only its own coupons | [verified](https://stellar.expert/explorer/testnet/tx/56e157177a5673845c1bd509bbb079d2249f848773792ab163ed8a163b77ae5e) |
| [ZK-VOTE](https://github.com/ZK-VOTE/ZK-VOTE/tree/9183fba6e89ce13538813ae645e917a702584e2f) `weighted_vote.circom` | Vote weight equals the balance held | [verified](https://stellar.expert/explorer/testnet/tx/5257ce28f7d0164bdce61055a027f80cffc0d4565a31b6578dd784c62ca54d3f) |
| [zkella](https://github.com/ZKELLA-org/zkella/tree/4e7abc5d498c84be7889cced663d32bc5bc877f3) `shield.circom` | A deposit note holds the amount deposited | [verified](https://stellar.expert/explorer/testnet/tx/b9aa43ff78cfb1ac678475db1b2757ad7d7922bf4da123f19215b50369021f73) |
| [zkella](https://github.com/ZKELLA-org/zkella/tree/4e7abc5d498c84be7889cced663d32bc5bc877f3) `swap_fairness.circom` | A swap pays at least the promised minimum | [verified](https://stellar.expert/explorer/testnet/tx/80dc371be9df4a728ec4e0c0e09e58408470a0f6468b9f00c831e2893158241b) |
| [detent](https://github.com/faroukobayanju/detent/tree/45a2b1a479bb8196a14529ece72944653bfc0d7e) `blind_policy.circom` | A payout stays under a private cap | [verified](https://stellar.expert/explorer/testnet/tx/d0079b3f405867eb899f3033a96fdfccd3dde741e6ea250f1618380112337af9) |
| [agentvault](https://github.com/vwfest/agentvault/tree/f4a093668e0d6c6923d6f9c16e9993139525f0fd) `bid_validity.circom` | A sealed bid stays within the budget | [verified](https://stellar.expert/explorer/testnet/tx/b4ba2ba75336248806b9e58caeb71eba8b0a7b8666dc64578c7af1ee075e6637) |
| [ZeroWage](https://github.com/zerowage-protocol/ZeroWage/tree/ea1620162b961f7ffe12e176c3660e56ac536258) `payroll.circom` | Everyone on the payroll gets the minimum | [verified](https://stellar.expert/explorer/testnet/tx/46034af90cae7118aac3f61dbbc22b1592af0f4c1950e49ae7191c97f618fc54) |
| [ZeroWage](https://github.com/zerowage-protocol/ZeroWage/tree/ea1620162b961f7ffe12e176c3660e56ac536258) `payroll_v2.circom` | Everyone on the payroll gets the minimum | [verified](https://stellar.expert/explorer/testnet/tx/5196d1ed6937e630bc4640e7c194d7ea42cfc4e15d26a5a61bc4451ed13d89ea) |

Data: [`data/apps.json`](data/apps.json). Rebuild: `node bench/run.mjs` (slow, it makes a large test setup). BN254 was the documented way to build on Stellar, so none of this is a flaw in those projects. We compiled their circuits and ran those with our own inputs, and ran nothing else of theirs.

## Why not just switch the compiler flag

`circom -p bls12381` accepts all of these without a warning. Each one is broken, and each has a test that shows it in [`test/exit254.test.js`](test/exit254.test.js).

| In your circuit | What goes wrong | What Exit254 does |
| --- | --- | --- |
| circomlib `Poseidon` | Keeps constants made for BN254 | Swaps in the BLS12-381 set |
| Your own hash table | Same, and no longer matches any reviewed hash | Stops |
| `Num2Bits(254)`, `Num2Bits_strict` | About 45% of field values don't fit, so honest proofs fail | Stops |
| BabyJubjub, EdDSA, Pedersen | The base point is not on the curve | Stops |

It also rewrites the Soroban contract: types, point sizes, field size and on-chain Poseidon.

## On chain

[Quiet Limit](examples/quiet-limit) pays a supplier up to a limit nobody can see. We wrote it on BN254, then let the tool move it. The [moved copy](examples/quiet-limit-moved) is tool output plus new keys and test data. Its 7 contract tests are [word for word the same file](examples/quiet-limit-moved/contract/src/test.rs) and pass on both.

| Testnet | Contract | Payment |
| --- | --- | --- |
| Before, BN254 | [`CCJGWZNRYWCVFDVEUUDQGUUJSKUE547RXS7A747OAY5GAAMQYHZ7HTAT`](https://stellar.expert/explorer/testnet/contract/CCJGWZNRYWCVFDVEUUDQGUUJSKUE547RXS7A747OAY5GAAMQYHZ7HTAT) | [tx](https://stellar.expert/explorer/testnet/tx/05d8276c855df256367d98081eb8df36e0bd755f7760b616d18325e0fef70e21) |
| After, BLS12-381 | [`CDCNA2EPAADELD4TEDXFWGAF5GRP3QMAUG5V3PNX2WTJSVLLWD7R2Q3M`](https://stellar.expert/explorer/testnet/contract/CDCNA2EPAADELD4TEDXFWGAF5GRP3QMAUG5V3PNX2WTJSVLLWD7R2Q3M) | [tx](https://stellar.expert/explorer/testnet/tx/46fda78f0c675e66a20c93b5c797575f6f6402fd7e99ad76375fcb42361fa914) |

A higher amount or a repeat with the same proof is refused by both ([`data/testnet.json`](data/testnet.json)).

## Where the hard parts live

| | |
| --- | --- |
| Reading what a contract can call, from its wasm | [`src/wasm.js`](src/wasm.js) |
| Contract ID to verdict over plain RPC, also used by the page | [`src/rpc.js`](src/rpc.js) |
| Finding what is tied to BN254, following includes | [`src/lint.js`](src/lint.js) |
| Rewriting the contract | [`src/rust.js`](src/rust.js) |
| Verifier for any moved circuit. No admin, key fixed at deploy | [`contracts/verifier`](contracts/verifier/src/lib.rs) |
| Proof that Stellar's own `poseidon_permutation` agrees with the circuit, 1 to 16 inputs | [`contracts/verifier/tests/verifier.rs`](contracts/verifier/tests/verifier.rs) |

## Tests

```bash
npm test                                          # checker, linter, hash, and every "why we stop"
(cd contracts && cargo test)                      # verifier
(cd examples/quiet-limit/contract && cargo test)
(cd examples/quiet-limit-moved/contract && cargo test)
```

The last three need Rust 1.92 or newer.

## What it does not do

- **Noir and RISC Zero** proofs stay on BN254. They need a change in those tools first.
- **Old state does not carry over.** Merkle roots and commitments were made with the old hash. Start a fresh tree, or drain and redeposit.
- **Client code** is listed, not rewritten. `circomlibjs` hashes for BN254. Use [`src/poseidon.js`](src/poseidon.js).
- **The linter works per file.** It may stop on a template you include but never use.
- **"Indirect" means one hop**, through an address in the contract's instance storage. Other links are not followed.
- **Keys are for testing.** Real money needs a real trusted setup and a review. The contracts here are not audited.
- **BLS12-381 buys time.** It is stronger than BN254 and is not quantum-safe.

## Built for Stellar Hacks: Full Orbit

All code here was written during the event. Dependencies, each under its own licence: [circomlib](https://github.com/iden3/circomlib), [circom2](https://www.npmjs.com/package/circom2) and [snarkjs](https://github.com/iden3/snarkjs) (GPL-3.0, installed by npm and run as separate programs), [poseidon-bls12381-circom](https://github.com/jmagan/poseidon-bls12381-circom) (MIT), [soroban-sdk](https://github.com/stellar/rs-soroban-sdk) and [soroban-poseidon](https://github.com/stellar/rs-soroban-poseidon) (Apache-2.0). Page font: [Overpass](https://github.com/RedHatOfficial/Overpass) (OFL).

MIT licensed.
