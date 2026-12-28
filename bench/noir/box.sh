#!/usr/bin/env bash
# Runs on a throwaway machine that has nbls built. Builds every moved program, then proves the ones with inputs.
#   bench/noir/box.sh <nbls binary> <work folder from prepare.mjs> <results folder>
set -uo pipefail
nbls="$1"; work="$(cd "$2" && pwd)"; mkdir -p "$3"; out="$(cd "$3" && pwd)"
: >"$out/build.tsv"; : >"$out/prove.tsv"
while read -r app program kind file; do
  [ -n "$app" ] || continue
  cp "$work/$file" "$work/$app/$program/Prover.toml"
  dir="$out/$app.$kind"; mkdir -p "$dir"
  if timeout 1200 "$nbls" run "$work/$app/$program" "$dir" >"$dir/log.txt" 2>&1; then r=proved; else r="no proof"; fi
  find "$dir" -type f ! -name 'vk.json' ! -name 'proof.json' ! -name 'report.json' ! -name 'log.txt' -delete
  printf '%s\t%s\t%s\t%s\t%s\n' "$app" "$program" "$kind" "$r" "$(tail -1 "$dir/log.txt" | cut -c1-200)" | tee -a "$out/prove.tsv"
done <"$work/prove.txt"
# The apps' own inputs were made with the old hash, so "execution failed" is expected here. It comes after compiling.
while read -r app program; do
  [ -n "$app" ] || continue
  log="$out/$(echo "$app $program" | tr ' /' '__').log"
  [ -f "$work/$app/$program/Prover.toml" ] || : >"$work/$app/$program/Prover.toml"
  (ulimit -v 9000000; exec timeout 300 "$nbls" execute "$work/$app/$program") >"$log" 2>&1; code=$?
  if [ $code = 124 ]; then r="too big for this machine"
  elif grep -qE 'compilation of .* failed|cannot resolve workspace|has no binary package|cannot open package' "$log"; then r="does not compile"
  elif [ $code = 0 ] || grep -qE 'nbls: (cannot parse inputs|cannot encode inputs|execution failed|Prover.toml)' "$log"; then r="compiles"
  elif grep -qE "memory allocation|Killed" "$log" || [ $code -ge 134 ]; then r="too big for this machine"
  else r="unclear"; fi
  why=""; [ "$r" = compiles ] || why="$(grep '^nbls:' "$log" | tail -1 | sed "s#$work/##g" | cut -c1-300)"
  printf '%s\t%s\t%s\t%s\n' "$app" "$program" "$r" "$why" | tee -a "$out/build.tsv"
done <"$work/build.txt"
