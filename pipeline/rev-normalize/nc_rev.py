# NC Treasurer LOGOS "County and Municipal AFIRs for Selected Year" (County AFIR, Excel): detailed revenue lines,
# transfers in and Misc. Revenues (borrowing, asset sales, other financing) left out. Latest year each county filed.
import sys, json, re, openpyxl
REV = ('Tax Revenues', 'Federal Intergov. Revenues', 'State Intergovernmental Revenues', 'Intergovernmental Revenues', 'Local Intergov. Revenues', 'Sales & Service', 'Utility Revenues', 'All Other')
TAX = [('County wide', 'Property tax'), ('Special tax', 'Special district taxes'), ('"School', 'School district property tax'), ('Occupancy', 'Occupancy (hotel) tax'), ('Prepared Food', 'Prepared food tax'),
       ('Amusements', 'Amusement taxes'), ('Gross Short', 'Short-term rental tax'), ('Sales Tax', 'Sales tax'), ('Transportation taxes', 'Vehicle tax'), ('Deed Stamp', 'Deed stamp excise tax'), ('Real Property Transfer', 'Real property transfer tax'), ('All other Tax', 'Other taxes')]
FN = [('Streets and Highways - Powell', 'roads (Powell Bill)'), ('All Other Streets', 'roads'), ('Airports', 'airports'), ('All Other Mass Transit', 'transit'), ('Education', 'school buildings'), ('Health', 'health'),
      ('Mental Health', 'mental health'), ('Hospitals', 'hospitals'), ('Human Services', 'social services'), ('Natural resources', 'the environment'), ('Public Safety-Clerk', 'court costs'), ('Unauthorized', 'unauthorized substance tax'),
      ('All other Public Safety', 'public safety'), ('911', '911 service'), ('Economical', 'housing and community development'), ('Water Supply', 'water'), ('Sewerage', 'sewer'), ('Electric', 'electric power'), ('Gas Supply', 'gas'),
      ('Other Restricted', 'other set purposes'), ('Other Unrestricted', 'general support'), ('Cultural', 'culture and recreation')]
SS = [('Airport', 'Airport fees'), ('Hospital', 'Hospital charges'), ('Housing', 'Housing rents'), ('Highways', 'Road and bridge tolls'), ('Environmental', 'Environmental fees'), ('Parking', 'Parking fees'), ('Library', 'Library fees'),
      ('Park and Rec', 'Park and recreation fees'), ('Cultural', 'Cultural fees'), ('Solid Waste', 'Trash and landfill fees'), ('Mass Transit', 'Transit fares'), ('Ambulance', 'Ambulance charges'), ('Health fees', 'Health fees'),
      ('Social Services', 'Social services fees'), ('Mental Health', 'Mental health fees'), ('Public Safety', 'Public safety fees'), ('Inspection', 'Inspection fees'), ('Rents', 'Rents'), ('Royalties', 'Royalties'), ('Other sales', 'Other fees and sales')]
UT = [('Water', 'Water charges'), ('Sewer', 'Sewer charges'), ('Electric', 'Electric charges'), ('Gas', 'Gas charges'), ('Storm', 'Storm water fees')]
AO = [('Special Assessments', 'Special assessments'), ('Interest earnings-Bond', 'Interest on bond proceeds'), ('Interest Earnings on 911', 'Interest on 911 funds'), ('All other interest', 'Interest earnings'), ('1 cent', 'Bottle tax'),
      ('ABC Mix', 'ABC mixed drink surcharge'), ('ABC Profit', 'ABC store profits'), ('Building permits', 'Building permits'), ('Privilege', 'Privilege licenses'), ('other licenses', 'Other licenses'), ('other permits', 'Other permits'),
      ('Private Contributions', 'Private gifts and donations'), ('All other revenues', 'Other revenue')]
PRE = {'Federal Intergov. Revenues': 'Federal aid for ', 'State Intergovernmental Revenues': 'State aid for ', 'Local Intergov. Revenues': 'Local government payments for '}
def label(grp, desc):
    desc = desc.strip()
    if grp == 'Intergovernmental Revenues': return 'Medicaid payments' + (' for ambulance and rescue' if 'ambulance' in desc else '')
    table = TAX if grp == 'Tax Revenues' else FN if grp in PRE else SS if grp == 'Sales & Service' else UT if grp == 'Utility Revenues' else AO
    for k, v in table:
        if desc.startswith(k): return PRE.get(grp, '') + v
    raise SystemExit(f'no label for {grp} / {desc}')
out = {}
for f, fy in ((sys.argv[1], 2024), (sys.argv[2], 2025)):
    rows = list(openpyxl.load_workbook(f, read_only=True, data_only=True).worksheets[0].iter_rows(values_only=True))
    names = rows[8]
    summ = {r[3]: r for r in rows[:40] if len(r) > 3 and r[2] == 'Revenues by Source'}
    for j in range(8, len(names)):
        if not names[j]: continue
        src = {}
        for r in rows:
            if len(r) > j and r[1] in REV and isinstance(r[j], (int, float)) and r[j]:
                nm = label(r[1], str(r[3])); src[nm] = src.get(nm, 0) + r[j]
        tot = sum(src.values())
        if not tot: continue
        st = (summ['Total'][j] or 0) - (summ['Debt Proceeds'][j] or 0)
        out[names[j]] = {'name': names[j], 'fy': fy, 'total': tot, 'sources': [{'name': k, 'amount': v} for k, v in src.items()], '_summary': st}
off = sorted(((abs(v['total'] - v['_summary']) / v['total'], k) for k, v in out.items()), reverse=True)[:6]
print(len(out), sum(1 for v in out.values() if v['fy'] == 2024), 'largest gaps vs summary (total - debt proceeds):', [(k, round(x, 3)) for x, k in off], file=sys.stderr)
for v in out.values(): v.pop('_summary')
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[3], 'w'))
