# VA APA Comparative Report FY2025: Exhibits B, B1, B2 -> normalized revenue JSON
import sys, json, openpyxl, re
wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
def rows(sheet):
    out = {}  # fips -> {header: value}
    hdr = None; kind = None
    for row in wb[sheet].iter_rows(values_only=True):
        r = list(row)
        if 'No.' in r:
            i0 = r.index('No.')
            hdr = [re.sub(r'\s+', ' ', str(h or '')).strip() for h in r]
            loc = [h for h in hdr if h.startswith('Locality')][0]
            kind = 'city' if 'City' in loc else 'county' if 'County' in loc else 'town'
            continue
        if not hdr or kind == 'town': continue
        fi = hdr.index('FIPS Code')
        if r[fi] is None or not re.match(r'^\d{3}$', str(r[fi]).strip()): continue
        d = {}
        for h, v in zip(hdr, r):
            if h and h not in d: d[h] = v
        name = [v for h, v in zip(hdr, r) if h.startswith('Locality')][0]
        d['_name'] = f"{name} {'city' if kind=='city' else 'County'}"
        out['51' + str(r[fi]).strip()] = d
    return out
B, B1, B2, A = rows('Exhibit B'), rows('Exhibit B1'), rows('Exhibit B2'), rows('Exhibit A')
BMAP = [('Real Property', 'Real estate tax'), ('Public Service Corporations', 'Utility company property tax'), ('Personal Property - General', 'Personal property tax'),
        ('Personal Property - Mobile Home', 'Mobile home tax'), ('Machinery and Tools', 'Machinery and tools tax'), ("Merchants' Capital", 'Merchants’ capital tax'),
        ('Penalties', 'Property tax penalties'), ('Permits, Privilege Fees, and Regulatory Licenses', 'Permits, fees and licenses'),
        ('Fines and Forfeitures', 'Fines and forfeitures'), ('Charges for Services', 'Charges for services'), ('Rental and Sale of Property', 'Rent and sale of property'), ('Miscellaneous', 'Other local revenue')]
B2MAP = [('Local Sales and Use Taxes', 'Local sales tax'), ('Consumer Utility Taxes', 'Consumer utility tax'), ('Business License Taxes', 'Business license tax'), ('Franchise License Taxes', 'Franchise license tax'),
         ('Motor Vehicle License Taxes', 'Motor vehicle license tax'), ('Bank Stock Taxes', 'Bank stock tax'), ('Recordation and Will Taxes', 'Recordation and will taxes'), ('Tobacco Taxes', 'Tobacco tax'),
         ('Admission Taxes', 'Admission tax'), ('Hotel and Motel Room Taxes', 'Hotel tax'), ('Restaurant Food Taxes', 'Meals tax'), ('Coal, Oil, and Gas Taxes', 'Coal, oil and gas tax'), ('Other Local Taxes', 'Other local taxes')]
counties = {}
for g, b in B.items():
    b2 = B2.get(g, {}); b1h = wb  # noqa
    src = []
    # Exhibit B has two "Interest" columns (property-tax interest, then interest earnings): take by position
    hdrs = [h for h in b.keys()]
    for h, nm in BMAP: src.append({'name': nm, 'amount': b.get(h) or 0})
    for h, nm in B2MAP: src.append({'name': nm, 'amount': b2.get(h) or 0})
    counties[g] = {'name': b['_name'], 'src': src}
# B's duplicate "Interest" headers and B1's duplicate PILOT headers: reread by position
def posrows(sheet):
    out = {}; hdr = None; kind = None
    for row in wb[sheet].iter_rows(values_only=True):
        r = list(row)
        if 'No.' in r:
            hdr = [re.sub(r'\s+', ' ', str(h or '')).strip() for h in r]
            kind = 'town' if any('Town' in h for h in hdr) else 'x'; continue
        if not hdr or kind == 'town': continue
        fi = hdr.index('FIPS Code')
        if r[fi] is None or not re.match(r'^\d{3}$', str(r[fi]).strip()): continue
        out['51' + str(r[fi]).strip()] = (hdr, r)
    return out
for g, (hdr, r) in posrows('Exhibit B').items():
    if g not in counties: continue
    ix = [i for i, h in enumerate(hdr) if h == 'Interest']
    counties[g]['src'].append({'name': 'Property tax interest', 'amount': r[ix[0]] or 0})
    counties[g]['src'].append({'name': 'Interest earnings', 'amount': r[ix[1]] or 0})
for g, (hdr, r) in posrows('Exhibit B1').items():
    if g not in counties: continue
    p = [i for i, h in enumerate(hdr) if h == 'Payments in Lieu of Taxes']
    col = lambda h: r[hdr.index(h)] or 0
    counties[g]['src'] += [{'name': 'State payments in lieu of taxes', 'amount': r[p[0]] or 0}, {'name': 'State aid, general', 'amount': col('Non- Categorical State Aid')},
        {'name': 'State shared expenses', 'amount': col('Shared Expenses (Categorical)')}, {'name': 'State aid for set purposes', 'amount': col('Categorical State Aid')},
        {'name': 'Federal payments in lieu of taxes', 'amount': r[p[1]] or 0}, {'name': 'Federal aid, general', 'amount': col('Non- Categorical Federal Aid')}, {'name': 'Federal grants for set purposes', 'amount': col('Categorical Federal Aid')}]
out = {'fy': 2025, 'counties': {}}
bad = []
for g, c in counties.items():
    tot = sum(s['amount'] for s in c['src'])
    b = B.get(g, {}); b1 = B1.get(g, {})
    ta = (b.get('Total Local Revenue') or 0) + (b1.get('Total from the Commonwealth') or 0) + (b1.get('Total from the Federal Government') or 0)
    if not tot: bad.append(g + ' no revenue'); continue
    if abs(tot - ta) > 2: bad.append(f'{g} {c["name"]} sum {tot} vs B+B1 totals {ta}'); continue
    out['counties'][g] = {'name': c['name'], 'total': tot, 'sources': [s for s in c['src'] if s['amount']]}
print(len(out['counties']), 'ok;', bad, file=sys.stderr)
json.dump(out, open(sys.argv[2], 'w'))
