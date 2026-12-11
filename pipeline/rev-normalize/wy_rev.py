# WY Department of Audit Local Government Dashboard (xlsx linked from audit.wyo.gov/public-funds/reports),
# sheet "County Raw Data": Data Type 'Total Revenues', Year = fy, summed by Detail Description
# ("County Portion" dropped); the sums match the dashboard's own Total Revenues (County Calculations sheet).
import sys, json, re, collections, openpyxl
FY = 2025
UP = {'pilt': 'PILT', 'blm': 'BLM', 'fema': 'FEMA', 'us ': 'US ', 'c30': 'C30', 'c89': 'C89', 'wyoming': 'Wyoming', 'bankhead jones': 'Bankhead-Jones', 'taylor grazing act': 'Taylor Grazing Act', "veteran's": "veterans'", 'indian': 'Indian'}
def nice(d, sub):
    d = re.sub(r'\s*(County Portion|\(County\))\s*$', '', d.strip(), flags=re.I).strip()
    s = d.lower()
    for k, v in UP.items(): s = re.sub(r'\b' + re.escape(k.strip()) + r'\b', v.strip(), s)
    s = s.replace('severence', 'severance').replace('taxes - capital facility - 1% option', 'capital facilities tax (1% option)').replace('taxes - county option 1% - general revenue', 'county 1% general sales tax (option)')
    s = s.replace(' - ', ': ')
    if sub.startswith('REVENUES FROM THE STATE') and not re.match(r'state', s): s = 'state: ' + s
    if sub.startswith('REVENUES FROM LOCAL') and not s.startswith(('other local', 'all other local')): s = 'local governments: ' + s
    s = s.replace('state: all other amounts per definition of C30', 'state: other amounts (form line C30)').replace('state: all other amounts per definition of C89', 'state: other amounts (form line C89)')
    return s[0].upper() + s[1:]
wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
by = collections.defaultdict(lambda: collections.Counter())
for r in wb['County Raw Data'].iter_rows(min_row=2, values_only=True):
    if r[1] != 'Total Revenues' or r[3] != FY or not r[4]: continue
    by[r[0]][nice(r[5], r[2])] += r[4]
out = {}; bad = []
for name, c in sorted(by.items()):
    tot = sum(c.values())
    src = [{'name': k, 'amount': v} for k, v in c.items() if v]
    out[name] = {'name': name, 'total': tot, 'sources': src}
print(len(out), bad, file=sys.stderr)
json.dump({'fy': FY, 'counties': out}, open(sys.argv[2], 'w'), indent=0)
