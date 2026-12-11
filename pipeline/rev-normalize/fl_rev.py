# FL EDR {county}countyrevenues.xlsx: latest year sheet, governmental + enterprise funds, Other Sources (38x) left out.
import sys, json, glob, os, re, openpyxl
out = {}; bad = []
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*revenues.xlsx'))):
    wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
    done = False
    for sh in ('2025', '2024'):
        if sh not in wb.sheetnames: continue
        rows = list(wb[sh].iter_rows(values_only=True))
        title = str(rows[0][0] or '')
        name = re.sub(r'\s+Government Revenues.*$', '', title).strip()
        if 'jacksonville' in f: name = 'Duval County'  # consolidated City of Jacksonville
        grp = None; src = []; gsum = 0
        for r in rows[4:]:
            if r[0] is not None and r[1] is None:
                grp = str(r[0]).strip()
                if grp.startswith('Total') or grp.startswith('Compiled'): break
                if grp != 'Other Sources': gsum += sum(float(x or 0) for x in r[3:9])
                continue
            if grp is None or grp == 'Other Sources' or r[1] is None: continue
            v = sum(float(x or 0) for x in r[3:9])
            if v: src.append({'name': str(r[2]).strip(), 'amount': v, 'code': str(r[1])})
        tot = sum(s['amount'] for s in src)
        if not tot: continue
        if abs(tot - gsum) > 2: bad.append(f'{name} {sh}: {tot} vs {gsum}'); break
        out[name] = {'name': name, 'fy': int(sh), 'total': tot, 'sources': src,
                     'url': 'https://www.edr.state.fl.us/Content/local-government/data/revenues-expenditures/' + ('munifiscal/' if 'jacksonville' in f else 'cntyfiscal/') + os.path.basename(f)}
        done = True; break
    if not done and not any(os.path.basename(f) in b for b in bad): bad.append(os.path.basename(f) + ' no data')
print(len(out), bad, file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
