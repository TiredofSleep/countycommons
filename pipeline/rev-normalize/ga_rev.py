# GA DCA RLGF per-county workbook (latest filed year: 2025 if posted, else the year state-finance used).
# Part I taxes, licenses and fees (Page 1), Part II intergovernmental by giver, Part III service charges and
# other revenue, Part IV utility/enterprise charges (Page 2). Checked against the form's own part totals.
import sys, os, re, glob, json, xlrd
dl = sys.argv[1]; out = {}; bad = []
URL = dict(l.split() for l in open(os.path.join(dl, 'urls.txt')) if l.strip())
def num(v):
    return float(v) if isinstance(v, (int, float)) else 0.0
def clean(s):
    s = re.sub(r'\s*\((Attach List[^)]*|[^()]*\bOnly|Req\. SB-134)\)', '', str(s))
    s = re.sub(r'\s*-\s*Municipalities Only$', '', s.strip()).replace(' - Attach List', '').replace('   ', ' ')
    return re.sub(r'\s*-\s*$', '', re.sub(r'\s+', ' ', s).strip())
files = {}
for f in glob.glob(os.path.join(dl, '*.xls')):
    g, y = os.path.basename(f)[:-4].split('_'); files.setdefault(g, []).append((int(y), f))
for g, lst in sorted(files.items()):
    for y, f in sorted(lst, reverse=True):
        try: wb = xlrd.open_workbook(f)
        except Exception as e: bad.append(f'{g} {y}: {e}'); continue
        p1, p2 = wb.sheet_by_name('Page 1'), wb.sheet_by_name('Page 2')
        name = p1.row_values(11)[2]
        fyin = str(p1.row_values(16)[5]).split('.')[0]
        if fyin != str(y): bad.append(f'{g} {name}: file says {fyin}, name says {y}'); continue
        src = []; t1 = t2 = t3 = t4 = None
        for i in range(21, min(p1.nrows, 95)):
            r = p1.row_values(i); lab = str(r[0]).strip()
            if lab.startswith('TOTAL PART I'): t1 = num(r[5]); break
            if lab.startswith('Total') or lab.startswith('Section') or not str(r[2]).strip(): continue
            if num(r[5]): src.append({'name': clean(lab), 'amount': num(r[5])})
        part = None
        for i in range(p2.nrows):
            r = p2.row_values(i); lab = str(r[0]).strip()
            if 'Part II --' in lab: part = 2; continue
            if 'Part III --' in lab: part = 3; continue
            if 'Part IV --' in lab: part = 4; continue
            if lab == 'Total Part II': t2 = sum(num(r[c]) for c in (7, 8, 9)); continue
            if lab == 'Total Part III': t3 = num(r[9]); continue
            if lab.startswith('Public Utility and Enterprise Revenue Totals'): t4 = num(r[7]); break
            if not lab or lab.startswith('Total') or lab.startswith('Section') or lab.startswith('TOTAL') or lab.startswith('*') or lab.startswith('PURPOSE') or lab.startswith('Consult'): continue
            if part == 2:
                for c, who in ((7, 'State'), (8, 'Local governments'), (9, 'Federal')):
                    if num(r[c]): src.append({'name': f'{who}: {clean(lab)}', 'amount': num(r[c])})
            elif part == 3 and num(r[9]): src.append({'name': clean(lab), 'amount': num(r[9])})
            elif part == 4 and num(r[7]): src.append({'name': clean(lab), 'amount': num(r[7])})
        tot = sum(s['amount'] for s in src)
        if None in (t1, t2, t3, t4): bad.append(f'{g} {name} {y}: totals not found'); continue
        if abs(tot - (t1 + t2 + t3 + t4)) > 2: bad.append(f'{g} {name} {y}: {tot} vs {t1 + t2 + t3 + t4}'); continue
        if not tot: bad.append(f'{g} {name} {y}: empty'); continue
        u = os.path.basename(f)
        out[g] = {'name': name, 'fy': y, 'total': tot, 'sources': src, 'url': re.sub(r'_\d{4}_RLGF_', f'_{y}_RLGF_', URL[g])}
        break
print(len(out), bad, file=sys.stderr)
from collections import Counter; print(Counter(v['fy'] for v in out.values()), file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
