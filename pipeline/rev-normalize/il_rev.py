# IL Comptroller Local Government Warehouse AFR, Revenues: general, special revenue, capital, debt and enterprise columns.
import re, html, glob, os, sys, json
FUNDS = 5  # first five amount columns: General, Special Revenue, Capital Project, Debt Service, Enterprise
PRE = {'215': 'State aid for ', '225': 'Federal aid for ', '234': 'Charges for '}
out = {}; bad = []
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*_20[0-9][0-9].html')), key=lambda x: (x[-13:-10], x[-9:-5])):
    s = open(f, encoding='utf8', errors='replace').read()
    t = re.sub(r'<script.*?</script>|<style.*?</style>', '', s, flags=re.S)
    t = re.sub(r'<tr[^>]*>', '\n', t); t = re.sub(r'<t[dh][^>]*>', ' | ', t); t = re.sub(r'<[^>]+>', '', t); t = html.unescape(t)
    L = [re.sub(r'\s+', ' ', l).strip() for l in t.split('\n')]; L = [l for l in L if l and l != '|']
    name = L[L.index('Process Search Results') + 1]
    yr = re.search(r'Currently Viewing (\d{4})', '\n'.join(L)).group(1)
    rows = {}; i = 0
    while i < len(L):
        m = re.match(r'^\| (\d{3}[a-z]) \| (.+)$', L[i])
        if m and m.group(1) != '240t' and i + 1 < len(L) and L[i + 1].startswith('| ') and re.match(r'^\| [-\d,()]', L[i + 1]):
            nums = [float(x.replace(',', '').replace('(', '-').replace(')', '') or 0) for x in L[i + 1].strip('| ').split(' | ')]
            rows[m.group(1)] = (m.group(2).strip(), sum(nums[:FUNDS])); i += 2; continue
        if m and m.group(1) == '240t':
            nums = [float(L[i + k].strip('| ').replace(',', '') or 0) for k in range(1, 9)]
            rows['240t'] = ('Total', sum(nums[:FUNDS]))
        i += 1
    src = []
    for code, (nm, v) in rows.items():
        if code == '240t' or not v: continue
        base, kind = code[:3], code[3]
        subs = [c for c in rows if c[:3] == base and c[3] != 't']
        if base == '203' or base in PRE:
            ssum = sum(rows[c][1] for c in subs)
            if kind == 't' and subs and abs(ssum - v) <= 2: continue   # use the parts
            if kind != 't' and abs(ssum - rows.get(base + 't', ('', 0))[1]) > 2: continue  # parts don't add up: use the total
            nm = re.sub(r'\s*\(Explain\)', '', nm, flags=re.I)
            if kind != 't': nm = (PRE.get(base, '') + nm.lower()) if base in PRE else nm
        elif kind != 't': continue
        nm = re.sub(r'\s*\(Explain\)', '', nm)
        if base in PRE and kind != 't' and nm.endswith('other'): nm = {'215': 'Other state aid', '225': 'Other federal aid', '234': 'Other charges for services'}[base]
        src.append({'name': nm, 'amount': v})
    tot = sum(x['amount'] for x in src); chk = rows.get('240t', ('', None))[1]
    if chk is None or abs(tot - chk) > 2: bad.append(f'{name} {yr}: {tot} vs {chk}'); continue
    if not tot: bad.append(f'{name} {yr}: none'); continue
    code = os.path.basename(f)[:3]
    out[name] = {'name': name, 'fy': int(yr), 'total': tot, 'sources': src,
                 'url': f'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-warehouse/processsearchresults/?DisplayMode=GETAFR&Code={code}/000/00&CFY={yr}&Menu=Yes&PrintIt=No&AFRDesiredData=Revenues'}
print(len(out), bad, file=sys.stderr)
from collections import Counter; print(Counter(v['fy'] for v in out.values()), file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
