# IA Department of Management, Iowa Data Hub "County Actual Revenues By Type By Fiscal Year" (dataset 936;
# the page's Download -> CSV gives /api/dataset-download?path=datasets/936/rows.csv, a zip): fiscal_year = fy,
# net current property taxes through miscellaneous; checked against subtotal_revenues. Borrowing,
# transfers in and asset sales left out.
import sys, json, csv, io, zipfile
FY = int(sys.argv[3]) if len(sys.argv) > 3 else 2025
COLS = [('net_current_property_taxes', 'Property taxes (after credits and uncollected taxes)'), ('delinquent_property_tax', 'Delinquent property taxes'),
        ('penalties_interest_costs', 'Tax penalties and interest'), ('other_county_taxes_tif_tax', 'Other county taxes, including tax increment financing'),
        ('intergovernmental', 'State and federal money and other governments (intergovernmental)'), ('licenses_permits', 'Licenses and permits'),
        ('charges_for_service', 'Charges for services'), ('use_of_money_property', 'Interest and rents (use of money and property)'), ('miscellaneous', 'Miscellaneous')]
z = zipfile.ZipFile(sys.argv[1]); rows = list(csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), encoding='utf-8-sig')))
out = {}; bad = []
for r in rows:
    if int(r['fiscal_year']) != FY: continue
    g = r['county_fips_code'].zfill(5)
    src = [{'name': n, 'amount': float(r[c] or 0)} for c, n in COLS if float(r[c] or 0)]
    tot = sum(s['amount'] for s in src)
    if abs(tot - float(r['subtotal_revenues'] or 0)) > 2: bad.append(f"{r['county_name']}: {tot} vs {r['subtotal_revenues']}"); continue
    out[g] = {'name': r['county_name'].title(), 'total': tot, 'sources': src}
print(len(out), bad, file=sys.stderr)
json.dump({'fy': FY, 'counties': out}, open(sys.argv[2], 'w'), indent=0)
