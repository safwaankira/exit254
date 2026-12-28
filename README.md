# Exit254

**Moves a Stellar zero-knowledge app off BN254, or shows you the exact line that makes moving it risky.**

[Live checker](https://safwaankira.github.io/exit254/): paste a contract ID, a GitHub link or a circuit. No wallet, no login.

![The checker after finding an exposed contract](site/lights-out.png)

On 6 December 2026 the Ethereum Foundation [warned](https://blog.ethereum.org/2026/12/06/bn254-security-warning) that BN254 should be treated as insecure, even against ordinary computers. Stellar added BN254 to its contracts in January, and it is what Circom, Noir and RISC Zero proofs on Stellar use by default. OpenZeppelin says its own Stellar Confidential Token [uses BN254 and is being redesigned](https://www.openzeppelin.com/news/bn254-warning-what-to-do-next).

**See the danger:** press [Forge a payment](https://safwaankira.github.io/exit254/#forge), or run `npx github:safwaankira/exit254 forge`. A Stellar testnet contract on BN254 pays a thief everything it holds. The moved copy, with a new BLS12-381 key whose secret nobody kept, refuses. We can't break BN254, so we published the BN254 test key's secret to stand in for a break.

**The proof it works:** we moved [AgentVault](https://github.com/vwfest/agentvault/tree/f4a093668e0d6c6923d6f9c16e9993139525f0fd), a Stellar auction app we did not write, and ran its own tests. All 35 contract tests and all 12 prover tests pass before the move and after it.

**Who it is for:** anyone with a zero-knowledge app on Stellar. Circom apps get moved. Noir apps get the lines to change, and a way to check the new proof on Stellar. Any live contract gets checked.

## How to run

Needs Node 20 or newer. No Rust, no circom install, no keys, no environment variables.

```bash
git clone https://github.com/safwaankira/exit254 && cd exit254
npm install
npm run demo
```

The demo takes a few seconds. It moves a small app, proves with it, shows a dishonest proof can't be made, and checks both versions live on testnet.

On your own project, without cloning anything:

```bash
npx github:safwaankira/exit254 check <project folder>
```

Or from the clone:

```bash
node bin/exit254.js check <contract ID>          # add --testnet for testnet
node bin/exit254.js check <build.wasm>            # try wasm/quiet_limit_bn254.wasm
node bin/exit254.js check <project folder>
node bin/exit254.js move  <project folder> --out <new folder>
node bin/exit254.js noir  <folder with an nbls vk.json and proof.json>
node bin/exit254.js forge
```

`check` exits with 0 (clear), 1 (needs work) or 2 (could not tell), so one line in CI keeps BN254 from coming back.

## What a forged proof does

Two copies of [Quiet Limit](examples/quiet-limit) are live on testnet. In both, the owner allowed a supplier 5 XLM. The thief asks for everything.

| Contract | Forged proof |
| --- | --- |
| BN254, [`CCL6HWLS...`](https://stellar.expert/explorer/testnet/contract/CCL6HWLSGJL6PJPF5EKKVWIBAZLSTOS5C2ZMH6624NEMLZQF5CT3KA7R) | Paid. We sent it once for real and it [took 500 test XLM](https://stellar.expert/explorer/testnet/tx/6de2e63b2b4610bdf398d1c8d315f5c83b6a8388e6fd7a620c294024cf9d8f13) |
| BLS12-381, [`CCLVG3V3...`](https://stellar.expert/explorer/testnet/contract/CCLVG3V3YXBBZYSHC2JDFIEOLAV5TLY26LPXBYX22PL6PWRMKADV27IV) | Refused, `BadProof` |

**What is real and what is a stand-in.** The contracts, the proof check and the payment are real. The break is not: nobody has published a way to break BN254. A Groth16 key hides a few secret numbers behind the curve, and anyone who works them out can prove anything. For the BN254 copy we chose those numbers and [published them](data/forge.json), so the page can do what an attacker with a break could do. The moved copy has an ordinary key whose secret we did not keep, so the forgery has nothing to work with. This shows what a break costs, not that BLS12-381 forgives a leak: if a setup secret gets out, Groth16 fails on any curve. The same app paying an honest supplier is [below](#on-chain). Code: [`src/curve.js`](src/curve.js) builds the proof, [`src/attack.js`](src/attack.js) aims it, [`scripts/forge-demo.mjs`](scripts/forge-demo.mjs) set it up.

## Noir

Noir proves on BN254, and so do the Noir verifiers on Stellar. [nbls](https://github.com/hisoka-io/noir-groth16-bls12-381) builds Noir programs on BLS12-381 instead, but writes keys and proofs for Ethereum. Exit254 closes the gap to Stellar:

1. `exit254 check <Noir project>` marks the lines that only make sense on BN254: the built-in Poseidon2, Pedersen, Grumpkin points, proofs inside proofs.
2. You change those lines and build with nbls.
3. `exit254 noir <nbls output>` turns the key and proof into Stellar's byte order, checks them with snarkjs, and prints the two commands that deploy the verifier and check the proof on chain.

We did step 3 for all 11 proofs nbls publishes. Stellar testnet accepted all 11 and refused all 11 after a change.

| Noir program | Constraints | Public inputs | On Stellar |
| --- | --- | --- | --- |
| Howl, private withdrawal | 46,170 | 18 | [accepted](https://stellar.expert/explorer/testnet/tx/5909c5bad13940d81b91dd999a2b0ee5e056cec58c41cdc774e37dd1c6777855) |
| Howl, private deposit | 10,442 | 12 | [accepted](https://stellar.expert/explorer/testnet/tx/ca6c5eedcc709b812e6e232d20c12694ffa1564c76b1935d2c78c9ad881f7507) |
| Noir test program, biggest circuit | 184,771 | 192 | [accepted](https://stellar.expert/explorer/testnet/tx/02aa0c0d3065517a5ffd7af40a84aa34bef8e68af4f54684c12379318214c608) |

**How common is it?** We read the Noir code of 40 public Stellar apps, the most recently updated ones we found on GitHub, 179 programs in all. 124 programs, in 36 of the apps, use something that only works on BN254. 11 more import a package we did not read, and in 44 we found nothing. The built-in Poseidon2 is the usual reason, in 27 apps. We read these projects and ran none of their code: [`data/noir-apps.json`](data/noir-apps.json), rebuild with `node bench/noir.mjs`.

All 11: [`data/noir.json`](data/noir.json). Run it again: [`scripts/noir-testnet.mjs`](scripts/noir-testnet.mjs). The proofs and the BLS12-381 version of Howl are nbls's work, not ours, and we did not run nbls itself. It is experimental and its keys are for testing. The proof type changes from UltraHonk to Groth16, so every program needs its own trusted setup.

## A whole app, moved

AgentVault's tests make a fresh proof for each bid, so they pass only when the circuit, the prover and the contract agree on the curve.

| AgentVault's own tests | On BN254 | After the move |
| --- | --- | --- |
| Contracts (`cargo test --workspace`) | 35 of 35 | 35 of 35 |
| Prover (`npm test`) | 12 of 12 | 12 of 12 |

- **By Exit254:** the circuit, and 43 lines in 4 contract files. 9 of those lines are point sizes in the tests.
- **By hand:** 3 TypeScript and JavaScript files, 41 lines in and 45 out ([`client.patch`](bench/agentvault/client.patch)). Exit254 lists client code and does not rewrite it. 4 of these lines are point lengths in the prover tests.
- **Then** a throwaway test key. AgentVault's own script writes it into `vk.rs`, one of the 4 files, over what Exit254 left there.

Full output: [`data/agentvault.log`](data/agentvault.log). Run it again with [`bench/agentvault/run.sh`](bench/agentvault/run.sh) on a throwaway machine, because it runs their code.

## What it found

**Mainnet.** We read every contract program in Stellar's public history archive at ledger 66,236,607: 6,650 programs. 97 check BN254 proofs. 26 live contracts run one, and 39 more store the address of one. Asking a live node gave the same answer for all 65 of 65. Together they hold about 2,882 XLM and 106 USDC, so moving is cheap today. Of the 30 exposed programs still live, 15 name Groth16 in their code and 5 name UltraHonk, Noir's proof type. The other 10 name neither.
Data: [`mainnet.json`](data/mainnet.json), [`programs.csv`](data/programs.csv), [`crosscheck.json`](data/crosscheck.json). Rebuild: [`census/run.sh`](census/run.sh), [`census/crosscheck.mjs`](census/crosscheck.mjs).

**12 public Stellar apps, 47 circuits.** 17 moved. 5 stopped at curve-bound code. 5 were already off BN254. 20, all in one app, did not compile here, because they include a file the published circomlib does not have or use an undefined name.

For 10 of the 17, from 8 apps, we wrote an honest input and one that breaks the circuit's main rule. Every honest proof verified on testnet. Every rule-breaking input failed before a proof could be made.

| Circuit | Its rule | Proof on BLS12-381 |
| --- | --- | --- |
| [MongliPool](https://github.com/ALFA117/MongliPool/tree/84e4b85ae01d33d956331aadfe13678ae183ab28) `withdraw.circom` | You withdraw exactly what you deposited | [verified](https://stellar.expert/explorer/testnet/tx/86207a722b466893b2a6dd05841e3bd715a01d385449ad20239efea8afde871c) |
| [quorum-zero](https://github.com/CrowAleksito/quorum-zero/tree/005608b56d3f5a8335c8ec153b716002321eeadd) `quorum_vote.circom` | Only members vote, once, for a real option | [verified](https://stellar.expert/explorer/testnet/tx/3c6a3f4c522db941a2e6c681ad8771dd6e68224b459a80c3ac39e108a488f100) |
| [evenhand](https://github.com/GTU-Blockchain/evenhand/tree/be496ffcbf8d209f44852db01abf86800bf10da5) `main.circom` | A household spends only its own coupons | [verified](https://stellar.expert/explorer/testnet/tx/0567c566b6b70dae0cc990218118d3c22a5eb0fd2724d3e6c7b5fac42f27436c) |
| [ZK-VOTE](https://github.com/ZK-VOTE/ZK-VOTE/tree/9183fba6e89ce13538813ae645e917a702584e2f) `weighted_vote.circom` | Vote weight equals the balance held | [verified](https://stellar.expert/explorer/testnet/tx/5849599ddf7b9514ac232a33fcf778e79d2139f3846b193f70280f99756cfdb4) |
| [zkella](https://github.com/ZKELLA-org/zkella/tree/4e7abc5d498c84be7889cced663d32bc5bc877f3) `shield.circom` | A deposit note holds the amount deposited | [verified](https://stellar.expert/explorer/testnet/tx/6f0a69ef256bd345e5d6a1271ff4afeea741ff9d5013cf7c58a6ac6e4cc95b4b) |
| [zkella](https://github.com/ZKELLA-org/zkella/tree/4e7abc5d498c84be7889cced663d32bc5bc877f3) `swap_fairness.circom` | A swap pays at least the promised minimum | [verified](https://stellar.expert/explorer/testnet/tx/de9bbb45d8b42123813c7b548faea3cddb6a85ca531ef66a18033119279bdb0f) |
| [detent](https://github.com/faroukobayanju/detent/tree/45a2b1a479bb8196a14529ece72944653bfc0d7e) `blind_policy.circom` | A payout stays under a private cap | [verified](https://stellar.expert/explorer/testnet/tx/51ba57abad9d52e18dfea0b09042a1874ef9556a297eefc24c045c1e373b6489) |
| [agentvault](https://github.com/vwfest/agentvault/tree/f4a093668e0d6c6923d6f9c16e9993139525f0fd) `bid_validity.circom` | A sealed bid stays within the budget | [verified](https://stellar.expert/explorer/testnet/tx/96c3d46e14f9f0550bbc01f7ae55f84e04e2de6e7aed546a909d3c0fb3750746) |
| [ZeroWage](https://github.com/zerowage-protocol/ZeroWage/tree/ea1620162b961f7ffe12e176c3660e56ac536258) `payroll.circom` | Everyone on the payroll gets the minimum | [verified](https://stellar.expert/explorer/testnet/tx/f0b8d9a65cdcfa080305b56d824590ffa63dc5a75b80a55e93c4fef3439df130) |
| [ZeroWage](https://github.com/zerowage-protocol/ZeroWage/tree/ea1620162b961f7ffe12e176c3660e56ac536258) `payroll_v2.circom` | Everyone on the payroll gets the minimum | [verified](https://stellar.expert/explorer/testnet/tx/88aa32c4c490b10950ea9a9c3502ad853294c8bb6ff7365159b8382655964bc0) |

Data: [`apps.json`](data/apps.json). Rebuild: `node bench/run.mjs` (slow, it makes a large test setup). BN254 was the documented way to build on Stellar, so none of this is a flaw in those projects. We compiled their circuits and ran those with our own inputs. AgentVault is the only one whose other code we ran, in a throwaway cloud machine.

## Why not just switch the compiler flag

`circom -p bls12381` accepts all of these without a warning. Each one is broken, and each has a test that shows it in [`test/exit254.test.js`](test/exit254.test.js).

| In your circuit | What goes wrong | What Exit254 does |
| --- | --- | --- |
| circomlib `Poseidon` | Keeps constants made for BN254 | Swaps in the BLS12-381 set |
| Your own hash table | Same, and no longer matches any reviewed hash | Stops |
| `Num2Bits(254)`, `Num2Bits_strict` | About 45% of field values don't fit, so honest proofs fail | Stops |
| BabyJubjub, EdDSA, Pedersen | The base point is not on the curve | Stops |

It follows calls from `component main`, so a risky template nobody uses does not stop a circuit. A template it does not know is refused, not guessed.

It also rewrites the Soroban contract: curve types and calls, point sizes, the field size in any common spelling, and the type given to `soroban-poseidon`. It then lists every line that still looks like BN254.

## What is already out there

| Tool | What it does | What it leaves |
| --- | --- | --- |
| [Caatinga](https://github.com/Dione-b/caatinga) | Starts new Stellar apps on BLS12-381. A good choice for a fresh project | BN254 is [out of its scope](https://github.com/Dione-b/caatinga/blob/main/docs/zk.md). It warns about circomlib's Poseidon and leaves the change to you |
| [qready](https://github.com/swiftbotlabs/qready) | Scans Solana programs for BN254 and quantum risk, and suggests a path | Solana only, and it does not change code |
| [bn254.live](https://bn254.live) | Tracks value that depends on BN254 on Ethereum and its rollups | Does not cover Stellar, does not migrate anything |

Exit254 is for a Stellar app that already exists: it finds BN254 in the live contract, says which circuits are safe to move, and moves them.

## On chain

[Quiet Limit](examples/quiet-limit) pays a supplier up to a total nobody can see. We wrote it on BN254, then let the tool move it. The [moved copy](examples/quiet-limit-moved) is tool output plus new keys and test data. Its 7 contract tests are [word for word the same file](examples/quiet-limit-moved/contract/src/test.rs) and pass on both.

| Testnet | Contract | Payments |
| --- | --- | --- |
| Before, BN254 | [`CBAGUPV6TYSTHNVK7O4E6XPLIDJ5TDRK5ZPJU6JAYROOBKURGGACPKGG`](https://stellar.expert/explorer/testnet/contract/CBAGUPV6TYSTHNVK7O4E6XPLIDJ5TDRK5ZPJU6JAYROOBKURGGACPKGG) | [first](https://stellar.expert/explorer/testnet/tx/cd6d68299115e8f252b6eb0824a86cfb5e5fae59e6ef1042d05cf61673aa8a37), [second](https://stellar.expert/explorer/testnet/tx/ad847540c14ffdcb3823c50fb92f4a80abadadf1c53de1037472aa24cf3bf89b) |
| After, BLS12-381 | [`CDHW2UKOMU4TLYVOQ7LRG3EUE2AZNGTYDJBAM5AMFORZJ4AXGRPSCBWS`](https://stellar.expert/explorer/testnet/contract/CDHW2UKOMU4TLYVOQ7LRG3EUE2AZNGTYDJBAM5AMFORZJ4AXGRPSCBWS) | [first](https://stellar.expert/explorer/testnet/tx/e4da9aaafa04ddeea35f187f5c7a2e622999edb00389baa4218c64f58a25a248), [second](https://stellar.expert/explorer/testnet/tx/d60c76686d8519d5b6baa6717aebaa8b451992a1012023a8a421f57e2d77a27e) |

Both contracts refused a higher amount and a second use of the same proof ([`data/testnet.json`](data/testnet.json)).

## Where the hard parts live

| | |
| --- | --- |
| Reading what a contract can call, from its wasm | [`src/wasm.js`](src/wasm.js) |
| Contract ID to verdict over plain RPC, also used by the page | [`src/rpc.js`](src/rpc.js) |
| Forging a proof from a published secret, and asking Stellar what it would do, with no wallet | [`src/curve.js`](src/curve.js), [`src/simulate.js`](src/simulate.js) |
| Noir proofs in Stellar's byte order | [`src/noir.js`](src/noir.js) |
| Finding what is tied to BN254, following calls. Also used by the page | [`src/lint-core.js`](src/lint-core.js) |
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

- **Noir code** is marked, not rewritten. A program that imports a package from another project gets "unknown", not "clear", because that package is not read. **RISC Zero** proofs stay on BN254 until RISC Zero changes.
- **Old state does not carry over.** Merkle roots and commitments were made with the old hash. Start a fresh tree, or drain and redeposit.
- **Client code** is listed, not rewritten. `circomlibjs` hashes for BN254. Use [`src/poseidon.js`](src/poseidon.js).
- **Vendored Poseidon tables in Rust** are reported, not converted. So is a direct `poseidon_permutation` call on BN254.
- **The live check follows addresses in a contract's instance storage**, up to 3 steps. Addresses kept elsewhere or passed in a call are not seen.
- **Keys are for testing.** Real money needs a real trusted setup and a review. The contracts here are not audited.
- **BLS12-381 buys time.** It is stronger than BN254 and is not quantum-safe.

## Built for Stellar Hacks: Full Orbit

All code here was written during the event. Dependencies, each under its own licence: [circomlib](https://github.com/iden3/circomlib), [circom2](https://www.npmjs.com/package/circom2) and [snarkjs](https://github.com/iden3/snarkjs) (GPL-3.0, installed by npm and run as separate programs), [poseidon-bls12381-circom](https://github.com/jmagan/poseidon-bls12381-circom) (MIT, its constants are copied into moved projects with its licence), [nbls](https://github.com/hisoka-io/noir-groth16-bls12-381) (MIT or Apache-2.0, one of its proofs is a [test fixture](test/fixtures/merkle_p2bls)), [soroban-sdk](https://github.com/stellar/rs-soroban-sdk) and [soroban-poseidon](https://github.com/stellar/rs-soroban-poseidon) (Apache-2.0). Page font: [Overpass](https://github.com/RedHatOfficial/Overpass) (OFL).

MIT licensed.
