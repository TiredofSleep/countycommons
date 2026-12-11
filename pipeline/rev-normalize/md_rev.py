# MD DLS Local Government Finances, Table II (county pages): "Total Operations" column
# (governmental operating + capital + enterprise), revenues by source; debt proceeds and
# county contributions left out; checked against Total Revenues.
import sys, json, re, pymupdf
URL = 'https://dls.maryland.gov/pubs/prod/InterGovMatters/LocFinTaxRte/Local_Government_Finances_FY_2024.pdf'
LINES = [('Taxes - Local - Property', 'Property taxes'), ('Taxes - Local - Income', 'Local income tax'), ('Taxes - Local - Other', 'Other local taxes'),
         ('Licenses and Permits', 'Licenses and permits'), ('Federal Grants', 'Federal grants'), ('State Grants', 'State grants and shared taxes'),
         ('Other Grants', 'Other grants'), ('Service Charges', 'Service charges'), ('Fines and Forfeitures', 'Fines and forfeitures'), ('Miscellaneous', 'Miscellaneous (interest, rents, sales of property, other)')]
SKIP = ['Debt Proceeds', 'County Contributions']
doc = pymupdf.open(sys.argv[1]); out = {}; bad = []
num = lambda s: float(s.replace(',', '').replace('(', '-').replace(')', ''))
for i, p in enumerate(doc):
    t = p.get_text()
    if 'Revenues by Source' not in t or 'Enterprise' not in t: continue
    words = p.get_text('words'); rows = {}
    for x0, y0, x1, y1, w, *_ in words: rows.setdefault(round(y0 / 3), []).append((x0, x1, w))
    rows = [sorted(rows[k]) for k in sorted(rows)]
    title = next((' '.join(w for *_, w in r) for r in rows[:3] if any(w in ('County', 'City') for *_, w in r) and not any(w == 'Year' for *_, w in r)), None)
    if not title or not re.search(r'(County|Baltimore City)$', title): continue
    # column: the "Operations" word under the "Total" header word that sits right of "Enterprise"
    ent = next(x for r in rows for x in r if x[2] == 'Enterprise')
    tot = next(x for r in rows for x in r if x[2] == 'Total' and x[0] > ent[1])
    ops = [x for r in rows for x in r if x[2] == 'Operations' and abs(x[0] - tot[0]) < 25]
    if not ops: bad.append(f"p{i}: {title}: no column"); continue
    right = max(x[1] for x in ops)
    def val(label):
        for r in rows:
            txt = ' '.join(w for *_, w in r)
            if txt.startswith(label + ' ') or txt == label:
                vals = [x for x in r if re.fullmatch(r'\(?[\d,]+\)?', x[2]) and abs(x[1] - right) < 8]
                return num(vals[0][2]) if vals else 0.0
        return None
    src = []
    for lab, name in LINES:
        v = val(lab)
        if v is None: bad.append(f'{title}: no {lab}'); continue
        if v: src.append({'name': name, 'amount': v})
    total = val('Total Revenues') - sum(val(s) or 0 for s in SKIP)
    s = sum(x['amount'] for x in src)
    if abs(s - total) > 2: bad.append(f'{title}: {s} vs {total}'); continue
    name = title.replace(' (City)', '')
    if name in out: continue
    out[name] = {'name': name, 'total': s, 'url': f'{URL}#page={i + 1}', 'sources': src}
print(len(out), bad, file=sys.stderr)
json.dump({'fy': 2024, 'counties': out}, open(sys.argv[2], 'w'), indent=0)
