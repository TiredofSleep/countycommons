# IN Gateway budget downloads (gateway.ifionline.org/public/download.aspx, Budget Data, County, <year>):
# Form 4B "Net amount to be raised" (adopted) = the property tax levy, plus Form 2 "Estimate of Miscellaneous
# Revenue" adopted amounts by revenue code (= Form 4B line 8b), every fund. Transfers in, interfund loans,
# tax anticipation warrants, sales of capital assets and benefit plan contributions left out.
# Args: form2.txt form4b.txt state-finance.json out.json
import sys, json, csv, collections
FY = 2026
SKIP = {'R903', 'R905', 'R907', 'R910', 'R911', 'R912'}
NAME = {'R109': 'Alcoholic beverage excise tax distribution', 'R112': 'Financial institution tax distribution', 'R114': 'Motor vehicle and aircraft excise tax distribution'}
num = lambda x: float(x or 0)
f2 = list(csv.DictReader(open(sys.argv[1], encoding='latin-1'), delimiter='|'))
f4 = list(csv.DictReader(open(sys.argv[2], encoding='latin-1'), delimiter='|'))
SF = json.load(open(sys.argv[3], encoding='utf-8'))
urls = {}
for g, r in SF['counties'].items():
    if r.get('st') == 'IN': urls[g] = r.get('url')
src = collections.defaultdict(collections.Counter); names = {}
for r in f4:
    if r['unit_type'] != '1': continue
    src[r['cnty_description']]['Property tax levy'] += num(r['Net amount to be raised_adopted'])
for r in f2:
    if r['unit_type'] != '1' or r['item_ref_code'] in SKIP: continue
    code = r['item_ref_code']; nm = NAME.get(code) or names.setdefault(code, r['item_description'].strip())
    nm = nm[0].upper() + nm[1:].lower().replace('(lit)', '(LIT)').replace('abc ', 'ABC ').replace('(cvet)', '(CVET)').replace('federal, state, and local', 'federal, state and local')
    src[r['cnty_description']][nm] += num(r['adopted_amount'])
NAT = json.load(open(sys.argv[3].replace('state-finance.json', 'counties.json'), encoding='utf-8'))
key = lambda s: ''.join(ch for ch in s.lower().replace('county', '').replace('st. ', 'saint ') if ch.isalpha())
geo = {key(c['name']): c['geoid'] for c in NAT['counties'] if c['st'] == 'IN'}
out = {}
for cn, c in src.items():
    s = [{'name': k, 'amount': v} for k, v in c.items() if v]
    g = geo.get(key(cn))
    out[g or cn] = {'name': cn + ' County', 'total': sum(x['amount'] for x in s), 'sources': s, 'url': urls.get(g)}
print(len(out), [k for k in out if not k.isdigit()], file=sys.stderr)
json.dump({'fy': FY, 'counties': out}, open(sys.argv[4], 'w'), indent=0)
