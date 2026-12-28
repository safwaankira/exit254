#!/usr/bin/env bash
# Moves a real app we did not write, then runs that app's own tests before and after.
# This runs AgentVault's code, so use a throwaway machine. Needs Node 22, Rust 1.92, git.
#   bench/agentvault/run.sh <work folder>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; exit254="$here/../.."
work="${1:?give a work folder}"; mkdir -p "$work"; work="$(cd "$work" && pwd)"
commit=f4a093668e0d6c6923d6f9c16e9993139525f0fd

git clone -q https://github.com/vwfest/agentvault "$work/before"
git -C "$work/before" checkout -q "$commit"
(cd "$exit254" && npm ci --silent)
(cd "$work/before" && npm install --ignore-scripts --no-audit --no-fund --silent)

node "$here/move.mjs" "$work/before" "$work/after" | tee "$work/move.log"
cd "$work/after"
git init -q . && git apply "$here/client.patch"
node scripts/export-vk.mjs
npm install --ignore-scripts --no-audit --no-fund --silent
npm install --ignore-scripts --no-audit --no-fund --silent -w packages/zk-bid-proof "$exit254"

for side in before after; do
  cd "$work/$side"
  code=0; CARGO_TARGET_DIR="$work/target-$side" cargo test --workspace --no-fail-fast >"$work/$side-contracts.log" 2>&1 || code=$?
  echo "$side contracts: exit $code"; grep -E '^test |^test result|BN254 Groth16' "$work/$side-contracts.log" || tail -30 "$work/$side-contracts.log"
  code=0; npm test -w packages/zk-bid-proof >"$work/$side-prover.log" 2>&1 || code=$?
  echo "$side prover: exit $code"; grep -E '^(ℹ|#|✖|not ok)' "$work/$side-prover.log" || tail -30 "$work/$side-prover.log"
done
