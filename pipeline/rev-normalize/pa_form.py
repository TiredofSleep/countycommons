import re, sys, urllib.parse, html
s = open(sys.argv[1], encoding='utf8').read()
f = {html.unescape(m.group(1)): html.unescape(m.group(2)) for m in re.finditer(r'<input type="hidden" name="([^"]+)"[^>]*value="([^"]*)"', s)}
f['ctl00$ContentPlaceHolder1$ddreporting_year'] = sys.argv[2]
f['ctl00$ContentPlaceHolder1$btnDisplay'] = 'Display Report'
open(sys.argv[3], 'w').write(urllib.parse.urlencode(f))
