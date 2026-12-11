import json, sys, re, collections
d = json.load(open(sys.argv[1], encoding='utf8'))
if len(sys.argv) > 3: d += json.load(open(sys.argv[3], encoding='utf8'))  # San Francisco, from the City - Revenues dataset
skip = lambda c: 'Enterprise' in c or 'Internal Service' in c or 'Conduit' in c
by = collections.defaultdict(collections.Counter); allf = collections.Counter()
for r in d:
    v = float(r.get('values', r.get('value')) or 0)
    allf[r['entity_name']] += v
    if skip(r['category']) or not v: continue
    nm = re.sub(r'_(General|Special Revenue|Debt Service|Capital Projects|Permanent|General Revenues|Functional Revenues)( Fund)?$', '', r['line_description']).strip()
    nm = re.sub(r'\s*\(Specify\)', '', nm)
    cat = r['category']
    if cat.startswith('Intergovernmental') and cat.endswith('State') and not re.search(r'state', nm, re.I): nm = 'State aid: ' + nm
    elif cat.startswith('Intergovernmental') and cat.endswith('Federal') and not re.search(r'federal', nm, re.I): nm = 'Federal aid: ' + nm
    elif cat.startswith('Intergovernmental') and cat.endswith('Other'): nm = 'Other governments: ' + nm
    elif cat == 'Property Taxes' and not re.search(r'property tax', nm, re.I): nm = 'Property tax: ' + nm
    by[r['entity_name']][nm] += v
out = {}
for e, t in by.items():
    out[e] = {'name': e, 'total': sum(t.values()), 'sources': [{'name': k, 'amount': v} for k, v in t.items()]}
print(len(out), file=sys.stderr)
for e in ('San Francisco',): 
    print(e, out[e]['total'], allf[e], sorted(out[e]['sources'], key=lambda s: -s['amount'])[:8], file=sys.stderr)
json.dump({'fy': 2025, 'counties': out}, open(sys.argv[2], 'w'))
