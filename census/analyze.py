"""Turns scan output into data/mainnet.json and data/programs.csv."""
import base64, collections, csv, json, re, sys

W, OUT = sys.argv[1], sys.argv[2]
PAIRING, BN, BLS = "o", set("mnorstuvwz"), set("456789abcdefghijklxy")


def load(name):
    seen = {}
    try:
        for line in open(f"{W}/{name}"):
            p = line.rstrip("\n").split(" ")
            seen.setdefault(p[1], p)
    except FileNotFoundError:
        pass
    return seen


def leb(b, i):
    r = s = 0
    while True:
        x = b[i]; i += 1
        r |= (x & 127) << s; s += 7
        if x < 128: return r, i


def imports(b):
    out, i = set(), 8
    while i < len(b):
        kind = b[i]; n, i = leb(b, i + 1)
        if kind == 2:
            count, j = leb(b, i)
            for _ in range(count):
                m, j = leb(b, j); mod = b[j:j + m].decode(); j += m
                m, j = leb(b, j); name = b[j:j + m].decode(); j += m
                assert b[j] == 0; _, j = leb(b, j + 1)
                out.add((mod, name))
            return out
        i += n
    return out


def strkey(raw):
    body, crc = bytes([16]) + raw, 0
    for x in body:
        crc ^= x << 8
        for _ in range(8): crc = ((crc << 1) ^ 0x1021 if crc & 0x8000 else crc << 1) & 0xFFFF
    return base64.b32encode(body + crc.to_bytes(2, "little")).decode()


programs = {}
for state in ("live", "archived"):
    for h, p in load(f"code_{state}.out").items():
        if p[0] == "L" and h not in programs:
            im = imports(bytes.fromhex(p[4]))
            c = {n for m, n in im if m == "c"}
            programs[h] = dict(state=state, verdict="exposed" if PAIRING in c else "uses" if c & BN else "clear",
                               bls=bool(c & BLS), upgradeable=bool({("l", "6"), ("l", "j")} & im))

contracts = {}
for state in ("live", "archived"):
    for a, p in load(f"inst_{state}.out").items():
        if p[0] == "L" and a not in contracts and p[3][:16] == "0000001300000000":
            contracts[a] = dict(state=state, code=p[3][16:80], raw=p[3])

exposed = {a for a, c in contracts.items() if programs.get(c["code"], {}).get("verdict") == "exposed"}
rows = []
for a, c in contracts.items():
    if c["state"] != "live": continue
    p = programs.get(c["code"])
    if a in exposed:
        rows.append(dict(id=strkey(bytes.fromhex(a)), verdict="exposed", upgradeable=p["upgradeable"]))
        continue
    via = {m[1] for m in re.finditer("0000001200000001([0-9a-f]{64})", c["raw"]) if m.start() % 8 == 0 and m[1] in exposed}
    if via:
        rows.append(dict(id=strkey(bytes.fromhex(a)), verdict="indirect", upgradeable=bool(p and p["upgradeable"]),
                         via=sorted(strkey(bytes.fromhex(v)) for v in via)))
rows.sort(key=lambda r: (r["verdict"], r["id"]))
n = collections.Counter
json.dump(dict(
    ledger=json.load(open(f"{W}/has.json"))["currentLedger"],
    programs=dict(total=len(programs), live=sum(p["state"] == "live" for p in programs.values()),
                  exposed=sum(p["verdict"] == "exposed" for p in programs.values()),
                  exposedLive=sum(p["verdict"] == "exposed" and p["state"] == "live" for p in programs.values())),
    contracts=dict(custom=len(contracts), live=sum(c["state"] == "live" for c in contracts.values()),
                   exposedEver=len(exposed), **{f"{k}Live": v for k, v in n(r["verdict"] for r in rows).items()}),
    list=rows), open(f"{OUT}/mainnet.json", "w"), indent=1)
with open(f"{OUT}/programs.csv", "w", newline="") as f:
    w = csv.writer(f, lineterminator="\n"); w.writerow(["wasm_hash", "state", "verdict", "uses_bls12_381", "upgradeable"])
    for h, p in sorted(programs.items()): w.writerow([h, p["state"], p["verdict"], int(p["bls"]), int(p["upgradeable"])])
print(json.dumps({k: v for k, v in json.load(open(f"{OUT}/mainnet.json")).items() if k != "list"}, indent=1))
