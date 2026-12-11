# PA DCED Statewide County AFR (xls via the report page's Display Report, Excel): governmental funds revenue, latest year filed.
import sys, json, xlrd
COLS = [(14, 'Real estate tax'), (15, 'Hotel tax'), (16, 'Per capita tax'), (17, 'Occupation tax'), (18, 'Sales tax'), (19, 'Other taxes'),
        (20, 'Federal aid'), (21, 'State aid'), (22, 'Aid from local governments'), (23, 'Aid from combined sources'),
        (25, 'Charges for services'), (26, 'Interest earnings'), (27, 'Rents'), (28, 'Private gifts and donations'), (29, 'Other revenue')]
out = {}; bad = []
for f in sys.argv[1:-1]:
    sh = xlrd.open_workbook(f).sheet_by_index(0)
    for i in range(1, sh.nrows):
        r = sh.row_values(i); name = ' '.join(str(r[0]).split()).title().replace('Mckean', 'McKean')
        if name in out or not isinstance(r[5], float): continue
        src = [{'name': n, 'amount': float(r[c] or 0)} for c, n in COLS if isinstance(r[c], float) and r[c]]
        tot = sum(s['amount'] for s in src)
        if abs(tot - r[5]) > 2: bad.append(f'{name} {r[2]}: {tot} vs {r[5]}'); continue
        if not tot: continue
        out[name] = {'name': name, 'fy': int(r[2]), 'total': tot, 'sources': src}
print(len(out), bad, file=sys.stderr)
json.dump({'fy': 2024, 'counties': out}, open(sys.argv[-1], 'w'))
