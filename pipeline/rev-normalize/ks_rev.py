# KS Department of Administration certified county budgets (admin.ks.gov/browse/files/<id>/download, PDF):
# every budgeted fund page, "Proposed Budget Year" column: each receipt line between "Receipts:" and
# "Total Receipts" (checked against Total Receipts), plus the fund's "Amount of <yyyy> Ad Valorem Tax".
# Transfers from other funds left out; special districts' and townships' own budgets (pages marked only "Special District" or "Township", or funds named for a township or district number) left out. Non-budgeted funds have no budget-year column and are not counted.
# Args: urls.txt dir out.json
DISP = {}
import sys, json, re, os, collections, pymupdf
NUM = re.compile(r'^\(?-?[\d,]+\)?$')
def num(s):
    neg = s.startswith('(') or s.startswith('-'); v = float(s.strip('()-').replace(',', '') or 0); return -v if neg else v
TRANSFER = re.compile(r'transfer|^from\b|^close\b|^trans\b|^tsf\b', re.I)
def rows_of(words):
    rows = []
    for w in sorted(words, key=lambda w: (w[1], w[0])):
        if rows and abs(rows[-1][0] - w[1]) <= 3: rows[-1][1].append(w)
        else: rows.append([w[1], [w]])
    return [(y, sorted(ws, key=lambda w: w[0])) for y, ws in rows]
def parse(f):
    doc = pymupdf.open(f)
    funds = collections.OrderedDict(); bad = []
    last = None; seen = collections.Counter()
    for pi, p in enumerate(doc):
        W = [w[:5] for w in p.get_text('words')]
        top = ' '.join(w[4] for w in W if w[1] < 60 and w[0] > 380)
        tw = top.split()
        if ('District' in tw and 'County' not in tw) or 'Township' in tw: continue  # special districts' and townships' own budgets
        R = rows_of(W)
        heads = []
        for i, (y, ws) in enumerate(R):
            t = [w[4] for w in ws]
            if 'Actual' in t and 'Estimate' in t and 'Year' in t and i > 0 and 'Proposed' in [w[4] for w in R[i - 1][1]]:
                a = next(w for w in ws if w[4] == 'Actual'); e = next(w for w in ws if w[4] == 'Estimate'); yr = [w for w in ws if w[4] == 'Year'][-1]
                prop = next(w for w in R[i - 1][1] if w[4] == 'Proposed')
                name = ' '.join(w[4] for w in ws if w[2] < a[0] - 20).strip()
                span = lambda lo, hi: [w for w in ws if lo <= w[0] < hi]
                g0, g1, g2 = span(a[0], e[0]), span(e[0], yr[0]), span(yr[0], 1e9)
                cen = [(g[0][0] + g[-1][2]) / 2 + 8 for g in (g0, g1, g2)]
                heads.append((y, name, cen, a[0]))
        for hi, (hy, name, cen, left) in enumerate(heads):
            end = heads[hi + 1][0] - 30 if hi + 1 < len(heads) else 1e9
            block = [(y, ws) for y, ws in R if hy < y < end]
            if re.search(r'township|fire district|district no', name, re.I): continue
            if name != last: seen[name] += 1; last = name
            A = funds.setdefault(f'{name}#{seen[name]}', {'adv': None, 'blocks': []})
            F = None
            def bval(ws):
                v = [w for w in ws if NUM.match(w[4]) and w[0] > left - 40]
                v = [w for w in v if min(range(3), key=lambda k: abs((w[0] + w[2]) / 2 - cen[k])) == 2]
                return num(v[-1][4]) if v else None
            inrec = False
            for y, ws in block:
                lab = ' '.join(w[4] for w in ws if w[2] < left - 20 and not NUM.match(w[4])).strip()
                if lab.startswith('Receipts:'):
                    inrec = True; F = {'lines': collections.OrderedDict(), 'total': None, 'page': pi + 1}; A['blocks'].append(F); continue
                if lab.startswith('Total Receipts') and F is not None:
                    F['total'] = bval(ws) or 0.0; inrec = False; continue
                if inrec and lab:
                    v = bval(ws)
                    if v: F['lines'][lab] = F['lines'].get(lab, 0) + v
                if 'Ad Valorem Tax' in ' '.join(w[4] for w in ws) and any(w[4] == 'Amount' for w in ws):
                    v = bval(ws)
                    if v is None:  # number set a few points lower
                        near = [w for yy, wss in block if 0 < yy - y <= 8 for w in wss]
                        v = bval(near)
                    if v is not None: A['adv'] = v
    return funds
out = {}; bad = []
for line in open(sys.argv[1]):
    g, url = line.split()
    f = os.path.join(sys.argv[2], g + '.bin')
    if not os.path.exists(f) or open(f, 'rb').read(4) != b'%PDF': bad.append(f'{g}: not a PDF'); continue
    d0 = pymupdf.open(f)
    if sum(len(p.get_images()) for p in d0) >= 0.8 * len(d0) or sum(len(p.get_text()) for p in d0) < 5000:
        bad.append(f'{g}: scanned pages (no text, or machine-read text), skipped'); continue
    try: funds = parse(f)
    except Exception as e: bad.append(f'{g}: {e}'); continue
    src = collections.OrderedDict(); probs = []; nf = 0
    for name, A in funds.items():
      blocks = [F for F in A['blocks'] if F['total'] is not None]
      if not blocks: continue
      nf += 1
      for F in blocks:
        s = sum(F['lines'].values())
        if abs(s - F['total']) > 2: probs.append(f'{name} p{F["page"]} {s} vs {F["total"]} {dict(F["lines"])}')
        for lab, v in F['lines'].items():
            if TRANSFER.search(lab) or re.match(r'ad valorem tax$', lab, re.I): continue
            k = re.sub(r'\s+', ' ', lab.lower()).strip(' :'); DISP.setdefault(k, re.sub(r'\s+', ' ', lab).strip(' :'))
            src[k] = src.get(k, 0) + v
      if A['adv']: src['ad valorem tax'] = src.get('ad valorem tax', 0) + A['adv']
    if not src.get('ad valorem tax'): probs.append('no ad valorem tax found')
    if probs or not nf: bad.append(f'{g}: {nf} funds; ' + '; '.join(probs[:3])); continue
    nice = lambda k: 'Property tax (ad valorem)' if k == 'ad valorem tax' else (DISP.get(k, k)[0].upper() + DISP.get(k, k)[1:]).replace('16/20 m ', '16/20M ').replace('16/20m ', '16/20M ')
    out[g] = {'total': sum(src.values()), 'url': url, 'sources': [{'name': nice(k), 'amount': v} for k, v in src.items() if v]}
print(len(out), file=sys.stderr)
for b in bad: print(' ', b, file=sys.stderr)
json.dump({'fy': 2026, 'counties': out}, open(sys.argv[3], 'w'), indent=0)
