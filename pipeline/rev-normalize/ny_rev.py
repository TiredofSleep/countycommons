# NY OSC level-3 county CSVs: ACCOUNT_CODE_SECTION REVENUE, all funds, by account narrative; transfers and debt proceeds left out.
import zipfile, csv, io, collections, sys, json
z = zipfile.ZipFile(sys.argv[1]); out = {}
for y in ('2024', '2025'):
    by = collections.defaultdict(collections.Counter)
    for r in csv.DictReader(io.TextIOWrapper(z.open(f'{y}_County.csv'), encoding='latin-1')):
        if r['ACCOUNT_CODE_SECTION'] != 'REVENUE' or r['LEVEL_1_CATEGORY'] in ('Other Sources', 'Proceeds of Debt'): continue
        v = float(r['AMOUNT'] or 0)
        if v: by[r['COUNTY'] + ' County'][r['ACCOUNT_CODE_NARRATIVE'].strip()] += v
    for n, t in by.items():
        out[n] = {'name': n, 'fy': int(y), 'total': sum(t.values()), 'sources': [{'name': k, 'amount': v} for k, v in t.items()]}
print(len(out), [k for k, v in out.items() if v['fy'] == 2024], file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
