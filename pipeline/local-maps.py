"""Build the files that let the server check, on its own, whether an address is
in a county (server/lib/localcheck.js). Nothing a signer types ever leaves the
server, because these public Census files sit next to it.

  data/local/zips.json              county code -> the ZIP codes that touch it
  data/local/streets/<county>.json.gz   street, ZIP, lowest and highest house number

Sources (public domain, U.S. Census Bureau):
  ZIPs     https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt
  Streets  https://www2.census.gov/geo/tiger/TIGER2025/ADDRFEAT/  (one zip per county)

Usage: python -I pipeline/local-maps.py <folder with zcta.txt and tl_*_addrfeat.zip>
"""
import gzip, json, os, re, struct, sys, zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'local')

def zips(src):
    out = {}
    with open(src, encoding='utf-8-sig') as f:
        head = f.readline().rstrip('\n').split('|')
        z, c = head.index('GEOID_ZCTA5_20'), head.index('GEOID_COUNTY_20')
        for line in f:
            r = line.rstrip('\n').split('|')
            if r[z] and r[c]: out.setdefault(r[c], set()).add(r[z])
    with open(os.path.join(ROOT, 'zips.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump({k: ' '.join(sorted(v)) for k, v in sorted(out.items())}, f, separators=(',', ':'))
    return len(out)

def rows(dbf):
    n, hs, rs = struct.unpack('<IHH', dbf[4:12]); fields = []; at = 1
    for i in range(32, hs - 1, 32):
        d = dbf[i:i + 32]
        if d[0] == 13: break
        fields.append((d[:11].split(b'\0')[0].decode(), at, d[16])); at += d[16]
    for i in range(n):
        r = dbf[hs + i * rs: hs + (i + 1) * rs]
        if r[:1] != b'*': yield {k: r[a:a + w].decode('utf-8', 'replace').strip() for k, a, w in fields}

num = lambda s: int(s) if re.fullmatch(r'\d{1,6}', s) else None

def streets(src):
    code = re.search(r'tl_\d{4}_(\d{5})_addrfeat', src).group(1); out = {}
    with zipfile.ZipFile(src) as z:
        dbf = z.read(next(x for x in z.namelist() if x.endswith('.dbf')))
    for r in rows(dbf):
        for a, b, p in (('LFROMHN', 'LTOHN', 'ZIPL'), ('RFROMHN', 'RTOHN', 'ZIPR')):
            lo, hi = num(r[a]), num(r[b])
            if not r['FULLNAME'] or lo is None or hi is None: continue
            k = (r['FULLNAME'], r[p]); lo, hi = min(lo, hi), max(lo, hi)
            if k in out: out[k] = (min(lo, out[k][0]), max(hi, out[k][1]))
            else: out[k] = (lo, hi)
    body = json.dumps([[n, z, *v] for (n, z), v in sorted(out.items())], ensure_ascii=False, separators=(',', ':')).encode()
    with open(os.path.join(ROOT, 'streets', code + '.json.gz'), 'wb') as f: f.write(gzip.compress(body, 9, mtime=0))
    return code, len(out)

if __name__ == '__main__':
    d = sys.argv[1]; os.makedirs(os.path.join(ROOT, 'streets'), exist_ok=True)
    if os.path.exists(os.path.join(d, 'zcta.txt')): print('counties with ZIPs:', zips(os.path.join(d, 'zcta.txt')))
    done = [streets(os.path.join(d, f)) for f in sorted(os.listdir(d)) if re.match(r'tl_\d{4}_\d{5}_addrfeat\.zip$', f)]
    print('counties with streets:', len(done), 'fewest', min(done, key=lambda x: x[1]), 'most', max(done, key=lambda x: x[1]))
