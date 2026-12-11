# Gateway download: postback to pick the data set, then download a file.
import sys, re, html, urllib.request, urllib.parse, http.cookiejar
ds, f, ut, yr, out = sys.argv[1:6]
cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
U = 'https://gateway.ifionline.org/public/download.aspx'
hidden = lambda t: dict((m.group(1), html.unescape(m.group(2))) for m in re.finditer(r'<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"', t))
t = op.open(U).read().decode('utf-8', 'replace')
base = {'ctl00$ContentPlaceHolder1$RadComboBox1': ds, 'ctl00$ContentPlaceHolder1$DropDownListUnitType': ut, 'ctl00$ContentPlaceHolder1$DropDownListYear': yr}
form = hidden(t); form.update(base); form.update({'__EVENTTARGET': 'ctl00$ContentPlaceHolder1$RadComboBox1', '__EVENTARGUMENT': ''})
t = op.open(U, urllib.parse.urlencode(form).encode()).read().decode('utf-8', 'replace')
form = hidden(t); form.update(base); form.update({'ctl00$ContentPlaceHolder1$RadComboBox2': f, 'ctl00$ContentPlaceHolder1$button_download1': 'Download'})
form.pop('__EVENTTARGET', None)
r = op.open(U, urllib.parse.urlencode(form).encode())
print(r.status, r.headers.get('Content-Type'), r.headers.get('Content-Disposition'))
open(out, 'wb').write(r.read())
