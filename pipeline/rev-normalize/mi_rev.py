import json, glob, sys, collections
NM = {1:'Tax reverted property',2:'Payments in lieu of taxes',3:'Swamp land and forest reserve taxes',4:'Commercial facilities tax',5:'Trailer tax',6:'Hotel tax (transient guest lodging)',7:'Industrial facilities tax',8:'Income tax',9:'Property tax',11:'Special assessments',13:'Business licenses and permits',14:'Other licenses and permits',
 16:'Federal grants for general government',17:'Federal grants for public safety',18:'Federal grants for sanitation',19:'Federal grants for health and hospitals',20:'Federal grants for welfare',21:'Federal grants for culture and recreation',22:'Federal grants for housing and community development',23:'Other federal grants',
 25:'State revenue sharing',26:'State grants for public safety',27:'State road money (Act 51)',28:'Other state road grants',29:'State grants for sanitation',30:'State grants for health',31:'State grants for welfare',32:'State grants for culture and recreation',33:'Other state grants',
 35:'Local governments, for general government',36:'Local governments, for public safety',37:'Local governments, for roads',38:'Local governments, for sanitation',39:'Local governments, for health and hospitals',40:'Local governments, for welfare',41:'Local governments, for culture and recreation',42:'Local governments, for housing and community development',43:'Local governments, for utilities',44:'Local governments, for transit',45:'Other payments from local governments',
 47:'Charges for services',48:'Parking fees',49:'Sales, use and admission fees',50:'Statutory fees',52:'Fines, penalties and forfeits',54:'Interest and dividends',55:'Rents and royalties',56:'Other interest and rents',58:'Reimbursements',59:'Sale of capital assets',60:'Public and private contributions',61:'Refunds and rebates',62:'Other revenue'}
def load(pat):
    by = collections.defaultdict(dict)
    for g in sorted(glob.glob(pat)):
        for f in json.load(open(g)).get('features', []):
            a = f['attributes']; r = int(a['FIELD_NAME'].split('R')[1].split('C')[0])
            by[a['LU_NAME']][r] = float(a['FIELD_DATA'] or 0)
    return by
y25, y24 = load('rev_[0-9]*.json'), load('rev24_*.json')
out = {}; bad = []
for fy, by in ((2024, y24), (2025, y25)):
    for name, d in by.items():
        src = [{'name': NM[r], 'amount': v} for r, v in d.items() if r in NM and v]
        tot = sum(s['amount'] for s in src)
        chk = sum(d.get(t, 0) for t in (10, 12, 15, 24, 34, 46, 51, 53, 57, 63))
        if abs(tot - chk) > 2: bad.append(f'{fy} {name} {tot} vs {chk}'); continue
        out[name] = {'name': name, 'fy': fy, 'total': tot, 'sources': src}
print(len(y25), len(y24), len(out), bad, file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[1], 'w'))
