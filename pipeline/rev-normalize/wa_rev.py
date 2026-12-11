# WA SAO FIT snapshot 34: schedule 1, fsSectionId 20 (Revenues), all funds except internal service (fundTypeId 5), by BARS account.
import json, glob, os, sys, collections, re
dl = sys.argv[1]
d = json.load(open(os.path.join(dl, 'detail.json'), encoding='utf8'))
A = {a['id']: a for a in d['accountDescriptors']}
G = {g['mcag']: g['legalName'] for g in d['governments']}
out = {}
for y in (2024, 2025):
    for f in glob.glob(os.path.join(dl, f's1_*_{y}.json')):
        m = os.path.basename(f).split('_')[1]
        t = collections.Counter()
        for x in json.load(open(f, encoding='utf8')).get('value', []):
            if x['fsSectionId'] != 20 or x['fundTypeId'] == 5 or not x['amount']: continue
            a = A[x['barsAccountId']]
            t[(a['logicalAccount'], a['name'].replace('\ufffd', '’').strip())] += x['amount']
        if not t: continue
        out[G[m]] = {'name': G[m], 'fy': y, 'total': sum(t.values()), 'url': f'https://portal.sao.wa.gov/FIT/explore/government/{m}/finances',
                     'sources': [{'name': k[1], 'amount': v} for k, v in t.items()]}
print(len(out), [k for k, v in out.items() if v['fy'] == 2024], file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
