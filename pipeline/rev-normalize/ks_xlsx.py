# KS certified budgets filed as the state's Excel budget form (same layout as the PDFs): every sheet whose
# top-right says "County", "Year for <yyyy>" column: receipt lines between "Receipts:" and "Total Receipts"
# (checked against Total Receipts) plus the Certificate sheet's total "Amount of <yyyy> Ad Valorem Tax"; transfers and fund closures left out.
# Args: urls.txt dir out.json (merges into an existing out.json from ks_rev.py)
DISP = {}
import sys, json, re, os, shutil, tempfile, openpyxl
TRANSFER = re.compile(r'transfer|^from\b|^close|^closure|^trans\b|^tsf\b', re.I)
D = json.load(open(sys.argv[3])) if os.path.exists(sys.argv[3]) else {'fy': 2026, 'counties': {}}
bad = []; n = 0
for line in open(sys.argv[1]):
    g, url = line.split()
    f = os.path.join(sys.argv[2], g + ('.xlsx' if os.path.exists(os.path.join(sys.argv[2], g + '.xlsx')) else '.bin'))
    if open(f, 'rb').read(2) != b'PK': continue
    tmp = os.path.join(tempfile.gettempdir(), f'ks_{g}.xlsx'); shutil.copy(f, tmp)
    wb = openpyxl.load_workbook(tmp, read_only=True, data_only=True)
    src = {}; probs = []; nf = 0
    for ws in wb.worksheets:
        rows = list(ws.iter_rows(min_row=1, max_row=3000, values_only=True))
        if len(rows) < 6: continue
        top = ' '.join(str(c) for r in rows[:3] for c in r if c)
        if 'County' not in top or 'Special District' in top: continue
        his = [i for i, r in enumerate(rows) if any(isinstance(c, str) and re.match(r'Year for \d{4}', c.strip()) for c in r)]
        for bi, hi in enumerate(his):
            end = his[bi + 1] - 4 if bi + 1 < len(his) else len(rows)
            bc = next(j for j, c in enumerate(rows[hi]) if isinstance(c, str) and re.match(r'Year for \d{4}', c.strip()))
            lc = next((j for j, c in enumerate(rows[hi]) if c and j < bc and not str(c).startswith(('Actual', 'Estimate'))), 0)
            fund = str(rows[hi][lc]).strip()
            if re.search(r'township|fire district|district no', fund, re.I): continue
            inrec = False; lines = {}; tot = None; adv = None
            for r in rows[hi + 1:end]:
                lab = str(r[lc]).strip() if lc < len(r) and r[lc] is not None else ''
                v = r[bc] if bc < len(r) else None
                v = v if isinstance(v, (int, float)) else None
                if lab.startswith('Receipts'): inrec = True; continue
                if lab.startswith('Total Receipts'):
                    if tot is None: tot = v or 0
                    inrec = False; continue
                if inrec and lab and v: lines[lab] = lines.get(lab, 0) + v
                rowtxt = ' '.join(str(c) for c in r if isinstance(c, str))
                if re.search(r'Amount\s+of\s+\d{4}\s+Ad\s+Valorem\s+Tax', rowtxt):
                    nums = [c for c in r if isinstance(c, (int, float))]
                    if nums: adv = nums[-1]
            if tot is None: continue
            nf += 1
            if abs(sum(lines.values()) - tot) > 2: probs.append(f'{ws.title}/{fund}: {sum(lines.values())} vs {tot}')
            for lab, v in lines.items():
                if TRANSFER.search(lab) or re.match(r'ad valorem tax$', lab, re.I): continue
                k = re.sub(r'\s+', ' ', lab.lower()).strip(' :'); DISP.setdefault(k, re.sub(r'\s+', ' ', lab).strip(' :')); src[k] = src.get(k, 0) + v
            if adv: src['ad valorem tax'] = src.get('ad valorem tax', 0) + adv
    cert = next((w for w in wb.worksheets if w.title.strip() in ('Certificate', 'Cert')), None)
    ctot = None
    if cert is not None:
        crows = list(cert.iter_rows(min_row=1, max_row=200, values_only=True)); col = None
        for r in crows:
            for j, c in enumerate(r):
                if isinstance(c, str) and re.search(r'Amount\s+of\s+\d{4}\s+Ad\s+Valorem', c) and len(c) < 60: col = j
            if col is not None and r and isinstance(r[0], str) and r[0].strip().startswith('Total') and col < len(r) and isinstance(r[col], (int, float)): ctot = r[col]; break
    if not ctot: probs.append('no certificate ad valorem total')
    else: src['ad valorem tax'] = ctot  # the certificate's total levy for county funds
    wb.close(); os.remove(tmp)
    if probs or not nf: bad.append(f'{g}: {nf} funds; ' + '; '.join(probs[:3])); continue
    nice = lambda k: 'Property tax (ad valorem)' if k == 'ad valorem tax' else (DISP.get(k, k)[0].upper() + DISP.get(k, k)[1:]).replace('16/20 m ', '16/20M ').replace('16/20m ', '16/20M ')
    D['counties'][g] = {'total': sum(src.values()), 'url': url, 'sources': [{'name': nice(k), 'amount': v} for k, v in src.items() if v]}; n += 1
print(n, bad, file=sys.stderr)
json.dump(D, open(sys.argv[3], 'w'), indent=0)
