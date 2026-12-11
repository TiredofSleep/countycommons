# NE Auditor of Public Accounts county budget filings (Budgets_Filed/<yyyy>/<County>_County_B<yy><yy>.pdf):
# the "Summary of All Funds" page, Adopted 2025-2026 column (Column 4 on the Auditor's form, the 5th column on
# county-software versions): property taxes and the form's federal, state and local intergovernmental
# receipts; beginning cash and transfers in left out. Checked: net balance + those four + transfers in =
# Total Resources Available. Scanned filings (no text) skipped.
# Args: urls.txt pdf-dir out.json
import sys, json, re, os, pymupdf
LAB = [('Net Cash Balance', None), ('Intergovernmental Federal', 'Intergovernmental: federal'), ('Intergovernmental State', 'Intergovernmental: state'),
       ('Intergovernmental Local', 'Intergovernmental: local'), ('Personal and Real Property Taxes', 'Property taxes'), ('Transfers In', None), ('Total Resources Available', None)]
N = r'(-?[\d,]+\.\d\d)'
NUM = re.compile(r'\(?-?[\d,]+\.\d\d\)?')
def num(s): return -float(s.strip('()').replace(',', '')) if s.startswith('(') else float(s.replace(',', ''))
def by_coords(p):  # the Auditor's form: each label row's rightmost number, if it sits in the Adopted column
    W = [w[:5] for w in p.get_text('words')]; val = {}
    ads = [w for w in W if w[4] == 'Adopted']
    if not ads: return val
    ad = max(ads, key=lambda w: w[0]); rows = {}
    for w in W: rows.setdefault(round(w[1] / 4), []).append(w)
    for ws in rows.values():
        ws.sort(key=lambda w: w[0]); txt = ' '.join(w[4] for w in ws)
        for lab, _ in LAB:
            if txt.startswith('Net Fund Balance' if lab == 'Net Cash Balance' else lab):
                nums = [w for w in ws if NUM.fullmatch(w[4])]
                val[lab] = num(nums[-1][4]) if nums and nums[-1][2] > ad[0] - 5 else 0.0
    return val
def by_tokens(t):  # the Auditor's form read as text: 13 rows of 4 numbers, then the labels
    if '(Column 4)' not in t: return {}
    seq = []
    for w in t.split('(Column 4)', 1)[1].split():
        if re.fullmatch(r'\d+%', w): break
        if NUM.fullmatch(w): seq.append(num(w))
        elif w == '-': seq.append(0.0)
        elif w != '$': break
    if len(seq) != 52: return {}
    rows = [seq[i:i + 4] for i in range(0, 52, 4)]
    return {lab: rows[5 + k][3] for k, (lab, _) in enumerate(LAB)}
ALIAS = {'Net Cash Balance': ['Net Cash Balance', 'Net Fund Balance (Note 1)', 'Net Fund Balance', "County Treasurer's Balance"],
         'Total Resources Available': ['Total Resources Available (Lines 13 to 18)', 'Total Resources Available', 'Total Revenues']}
def by_labels(t):  # county-software and county-made versions: label, then four or five numbers; the last is Adopted
    val = {}; t = t.replace('\u2019', "'")
    for lab, _ in LAB:
        for al in ALIAS.get(lab, [lab]):
            m = re.search(re.escape(al) + r'(?: \([^)]*\))?((?: \(?-?[\d,]+(?:\.\d\d)?\)?(?: \$)?){4,5})', t)
            if m:
                tk = m.group(1).split()
                vals = [w for i, w in enumerate(tk) if w != '$' and ('$' not in tk or (i + 1 < len(tk) and tk[i + 1] == '$'))]
                val[lab] = num(vals[-1]); break
    return val
ok = lambda v: len(v) == len(LAB) and abs(sum(x for k, x in v.items() if k != 'Total Resources Available') - v['Total Resources Available']) <= 2
out = {}; bad = []
for line in open(sys.argv[1]):
    g, url = line.split()
    try: doc = pymupdf.open(os.path.join(sys.argv[2], g + '.pdf'))
    except Exception as e: bad.append(f'{g}: {e}'); continue
    pg = next((i for i, p in enumerate(doc) if re.search('summary of all funds', p.get_text(), re.I) and 'Intergovernmental' in p.get_text()), None)
    if pg is None:
        bad.append(f'{g}: ' + ('scanned (no text)' if sum(len(p.get_text()) for p in doc) < 2000 else 'no summary page with text')); continue
    t = ' '.join(doc[pg].get_text().split())
    val = next((v for v in (by_coords(doc[pg]), by_tokens(t), by_labels(t)) if ok(v)), None)
    if not val: bad.append(f'{g}: summary page could not be read so that it adds up'); continue
    src = [{'name': nm, 'amount': val[lab]} for lab, nm in LAB if nm and val[lab]]
    out[g] = {'total': sum(s['amount'] for s in src), 'url': f'{url}#page={pg + 1}', 'sources': src}
print(len(out), file=sys.stderr)
for b in bad: print(' ', b, file=sys.stderr)
json.dump({'fy': 2026, 'counties': out}, open(sys.argv[3], 'w'), indent=0)
