# Generic one-row-per-county workbook -> normalized revenue JSON keyed by county name.
# args: xlsx sheet namecol totalcol fy out.json filtercol=value|- col1 [col2 ...]   (col "Header=Display name")
import sys, json, openpyxl
f, sheet, namecol, totcol, fy, out, flt = sys.argv[1:8]
cols = [c.split('=', 1) if '=' in c else [c, c] for c in sys.argv[8:]]
wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
it = wb[sheet].iter_rows(values_only=True); h = [str(x).strip() if x is not None else '' for x in next(it)]
res = {}; bad = []
for r in it:
    d = dict(zip(h, r))
    if not d.get(namecol): continue
    if flt != '-':
        k, v = flt.split('='); 
        if str(d.get(k)) != v: continue
    src = [{'name': nm, 'amount': float(d.get(c) or 0)} for c, nm in cols]
    tot = sum(s['amount'] for s in src)
    if totcol != '-' and abs(tot - float(d.get(totcol) or 0)) > 2: bad.append(f"{d[namecol]}: {tot} vs {d.get(totcol)}"); continue
    if not tot: bad.append(f"{d[namecol]}: none"); continue
    res[str(d[namecol]).strip()] = {'name': str(d[namecol]).strip(), 'total': tot, 'sources': [s for s in src if s['amount']]}
print(len(res), 'ok; bad:', bad, file=sys.stderr)
json.dump({'fy': int(fy), 'counties': res}, open(out, 'w'))
