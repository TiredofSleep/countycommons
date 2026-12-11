import sys, json, collections
rows = json.load(open(sys.argv[1]))
print('line>=49000:', sum(1 for r in rows if r[10] >= 49000), collections.Counter(r[11] for r in rows if r[10] >= 48990).most_common(8), file=sys.stderr)
by = collections.defaultdict(lambda: collections.Counter())
for yr, cn, cid, pre, fund, at, maj, majd, mi, mid, ln, lnd, amt in rows:
    if pre not in ('PRI', 'SCH') or ln == 48998 or not amt: continue
    by[cn][lnd.strip()] += amt
out = {}
for cn, t in by.items():
    out[cn] = {'name': cn, 'total': sum(t.values()), 'sources': [{'name': k, 'amount': v} for k, v in t.items() if v]}
print(len(out), file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
