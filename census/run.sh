#!/usr/bin/env bash
# Rebuilds data/mainnet.json and data/programs.csv from Stellar's public history archive.
# About 5 GB of downloads, no API key. Needs curl, gcc, zlib and python3.
set -euo pipefail
cd "$(dirname "$0")"
W=../.exit254/census; mkdir -p "$W/b"
A=https://history.stellar.org/prd/core-live/core_live_001
gcc -O3 scan.c -o "$W/scan" -lz
curl -sSf "$A/.well-known/stellar-history.json" -o "$W/has.json"
rm -f "$W"/*.out
python3 - "$W/has.json" <<'P' | while read -r kind hot hash; do
import json, sys
d = json.load(open(sys.argv[1]))
for kind, hot, key in (("live", 0, "currentBuckets"), ("archived", 1, "hotArchiveBuckets")):
    for level in d.get(key, []):
        for part in ("curr", "snap"):
            if set(level[part]) != {"0"}: print(kind, hot, level[part])
P
  f="$W/b/$hash.gz"
  [ -f "$f" ] || { curl -sSf --retry 4 "$A/bucket/${hash:0:2}/${hash:2:2}/${hash:4:2}/bucket-$hash.xdr.gz" -o "$f.part" && mv "$f.part" "$f"; }
  "$W/scan" "$f" "$hot" "$W/code_$kind.out" "$W/inst_$kind.out"
done
python3 analyze.py "$W" ../data
