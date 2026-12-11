// Build data/national/extra-weak.json: transparency-meter answers from state
// agencies that post documents for every county in a state ("weak-meter" states).
//
// Usage:
//   node pipeline/state-extra-weak.js [--cache <dir>]
//     --cache <dir>  keep downloaded pages and PDFs here (default: OS temp folder).
//                    Re-runs read from the cache, so they are fast and make no new requests.
//   Needs pdftotext (poppler) on the PATH, or set PDFTOTEXT to its full path.
//
// Output: { generated, sources: { key: { agency, title, as_of, source_page } },
//           counties: { geoid: { <item>: { v, note, url } } } }
//
// Items and sources:
//   audit     MO State Auditor (SearchAudits JSON), CO Office of the State Auditor (Local Government
//             Portal), LA Legislative Auditor (static report index), OR Secretary of State (municipal
//             audit search), UT State Auditor (Transparent Utah report search JSON), WV State Auditor
//             (Chief Inspector audit search), NM State Auditor (audit report search JSON), OK State
//             Auditor & Inspector (report search).
//             Only for counties NOT in data/national/audits-fac.json (federal audits cover the rest),
//             only fiscal 2023 or later, and only an audit seen in the source's own list for that county.
//   posted,   OK State Auditor & Inspector (county "Estimate of Needs" budget filings, fiscal 2027 =
//   current   July 2026 to June 2027) and UT (2026 approved budgets on Transparent Utah).
//   pensions  Oregon PERS per-employer actuarial valuations (Dec 31, 2025) and the Nebraska Auditor of
//             Public Accounts audit of the County Employees Retirement Plan GASB 68 schedules (CY2025).
//             Skips counties already in data/national/debt-pensions.json.
//
// Every run rebuilds the whole file from the cache plus any new downloads.
// If a site blocks a request (403, 429, bot check), the script stops that source and says so;
// it never retries another way.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'extra-weak.json');
const COUNTIES = require(path.join(ROOT, 'data', 'national', 'counties.json')).counties;
const FAC = require(path.join(ROOT, 'data', 'national', 'audits-fac.json')).counties;
const DEBT_PENSIONS = (() => {
  try { return require(path.join(ROOT, 'data', 'national', 'debt-pensions.json')).counties || {}; } catch { return {}; }
})();

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const CACHE = opt('--cache') || path.join(os.tmpdir(), 'extra-weak-cache');
fs.mkdirSync(CACHE, { recursive: true });
const PDFTOTEXT = process.env.PDFTOTEXT || 'pdftotext';
const TODAY = new Date().toISOString().slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ---------- fetching (cached, plain requests, stop on any block) ----------

// Cache file for a key: the cleaned key, plus a short hash when it is long (so long URLs never collide).
const cacheFile = (key, ext = '') => {
  const s = key.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '_');
  const name = s.length <= 180 ? s : s.slice(0, 120) + '_' + require('crypto').createHash('sha1').update(key).digest('hex').slice(0, 12);
  return path.join(CACHE, name + ext);
};

class Blocked extends Error {}

function checkBlock(r, url, head) {
  if (r.status === 403 || r.status === 429) throw new Blocked(`blocked (${r.status}) at ${url}`);
  if (head && /_Incapsula_Resource|cf-chl|challenge-platform|captcha/i.test(head)) throw new Blocked(`bot check at ${url}`);
}

async function get(url, { json = false, key = url, method = 'GET', body = null, headers = {} } = {}) {
  const f = cacheFile(key + (body ? '?' + body : ''));
  if (fs.existsSync(f)) { const s = fs.readFileSync(f, 'utf8'); return json ? JSON.parse(s) : s; }
  const r = await fetch(url, { method, body, headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } : headers });
  const s = await r.text();
  checkBlock(r, url, s.slice(0, 3000));
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  fs.writeFileSync(f, s);
  await sleep(300);
  return json ? JSON.parse(s) : s;
}

async function getBuf(url, key = url) {
  const f = cacheFile(key, '.bin');
  if (fs.existsSync(f)) return fs.readFileSync(f);
  const r = await fetch(url);
  const b = Buffer.from(await r.arrayBuffer());
  checkBlock(r, url, /pdf|zip|octet/.test(r.headers.get('content-type') || '') ? '' : b.subarray(0, 3000).toString('latin1'));
  if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
  fs.writeFileSync(f, b);
  await sleep(300);
  return b;
}

// Does a document link answer (first bytes only)? Cached per URL.
async function reachable(url) {
  const f = cacheFile(url, '.ok');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8') === '1';
  const r = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
  await r.arrayBuffer();
  const ok = r.status === 200 || r.status === 206;
  fs.writeFileSync(f, ok ? '1' : '0');
  await sleep(200);
  return ok;
}

// Text of a PDF (optionally only the first pages), via pdftotext. Cached.
function pdfText(buf, key, { last = 0, raw = false } = {}) {
  const f = cacheFile(key, `.${last}${raw ? 'r' : ''}.txt`);
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const tmp = path.join(os.tmpdir(), `extra-weak-${process.pid}.pdf`);
  fs.writeFileSync(tmp, buf);
  const a = [];
  if (last) a.push('-l', String(last));
  if (raw) a.push('-raw');
  let s = '';
  try { s = execFileSync(PDFTOTEXT, [...a, tmp, '-'], { maxBuffer: 1 << 28, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { s = e.stdout || ''; }
  fs.unlinkSync(tmp);
  fs.writeFileSync(f, s);
  return s;
}

// Minimal zip reader (stdlib only): { name: () => Buffer } for each file in the archive.
function unzip(buf) {
  const zlib = require('zlib');
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    files[name] = () => {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      const data = buf.subarray(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(data) : data;
    };
    p += 46 + nl + xl + cl;
  }
  return files;
}

const unent = (s) => String(s).replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');

// ---------- counties ----------

// Loose name match: "St Clair" = "St. Clair County", "DEKALB" = "DeKalb County", "Dona Ana" = "Doña Ana County".
const normName = (s) => String(s).toLowerCase().replace(/Ã±|ñ/g, 'n').replace(/\bsaint\b/g, 'st').replace(/\b(county|parish)\b/g, '').replace(/[^a-z]/g, '');
function countiesOf(st) { return COUNTIES.filter((c) => c.st === st); }
function finder(st) {
  const m = new Map();
  for (const c of countiesOf(st)) m.set(normName(c.name), c);
  return (name) => m.get(normName(name)) || null;
}
const short = (c) => c.name.replace(/Ã±/g, 'ñ').replace(/ (County|Parish)$/, '');
const display = (c) => c.name.replace(/Ã±/g, 'ñ');
const needsAudit = (c) => !FAC[c.geoid];
const needsPensions = (c) => !(DEBT_PENSIONS[c.geoid] && DEBT_PENSIONS[c.geoid].pensions);

// ---------- output ----------

const out = { generated: TODAY, sources: {}, counties: {} };
const counts = {};
function put(src, c, item, v, note, url) {
  if (!/^https:\/\//.test(url)) throw new Error(`url must be https: ${url}`);
  (out.counties[c.geoid] ||= {})[item] = { v, note, url };
  const k = `${item} ${c.st}`;
  counts[k] = (counts[k] || 0) + 1;
}
const skipped = [];
const skip = (c, item, why) => skipped.push(`${c.st} ${display(c)} ${item}: ${why}`);

// "the year ending December 31, 2025" from a month name + day + year.
const yearEnding = (m, d, y) => `the year ending ${String(m)[0].toUpperCase() + String(m).slice(1).toLowerCase()} ${+d}, ${y}`;

// ---------- MO: State Auditor ----------

async function mo() {
  const list = 'https://auditor.mo.gov/AuditReport/SearchAudits?SearchAuditTitle=County&SearchYearStart=2023&SearchYearEnd=2026';
  out.sources.mo_sao = { agency: 'Missouri State Auditor', title: 'County audit reports (statutory county audits and county financial statement audits)', as_of: TODAY, source_page: 'https://auditor.mo.gov/AuditReport/Reports' };
  const rows = (await get(list, { json: true })).data;
  for (const c of countiesOf('MO').filter(needsAudit)) {
    const name = c.name.toLowerCase();
    const mine = rows.filter((r) => { const t = r.title.trim().toLowerCase(); return t === name || t === name + ' financial statements'; });
    if (!mine.length) { skip(c, 'audit', 'no county audit in the 2023-2026 list'); continue; }
    const found = [];
    for (const r of mine) {
      const num = r.rpt_number.trim();
      const url = `https://auditor.mo.gov/AuditReport/ViewReport?report=${num}`;
      const txt = pdfText(await getBuf(url), url).replace(/\s+/g, ' ');
      let m = txt.match(/scope of (?:our|the) audit included, but was not necessarily limited to, the years? ended (\w+) (\d+), (\d{4})/i)
        || txt.match(/for the years? ended (December) (31), (\d{4})/i);
      if (!m) { skip(c, 'audit', `no period found in report ${num}`); continue; }
      found.push({ r, url, fy: +m[3], m, fs: /financial statements/i.test(r.title) });
    }
    found.sort((a, b) => b.fy - a.fy || b.r.release_datetime.localeCompare(a.r.release_datetime));
    const best = found[0];
    if (!best || best.fy < 2023) { if (best) skip(c, 'audit', `latest audit is fiscal ${best.fy}`); continue; }
    const kind = best.fs ? 'financial statement audit' : 'audit of the county';
    put('mo_sao', c, 'audit', 'yes',
      `The Missouri State Auditor posts the ${best.fs ? 'county’s ' + kind : kind} for ${yearEnding(best.m[1], best.m[2], best.m[3])}.`,
      best.url);
  }
}

// ---------- CO: Office of the State Auditor, Local Government Portal ----------

async function co() {
  const base = 'https://apps.leg.co.gov/osa/lg';
  out.sources.co_osa = { agency: 'Colorado Office of the State Auditor', title: 'Local Government Portal: audit submissions', as_of: TODAY, source_page: base + '/submissions/search' };
  for (const c of countiesOf('CO').filter(needsAudit)) {
    const q = await get(`${base}/local_govs?q%5Bname_cont%5D=${encodeURIComponent('County of ' + short(c))}`);
    const id = [...q.matchAll(/local_govs\/(\d+)">County of ([^<]+)</g)].find((m) => normName(m[2]) === normName(short(c)));
    if (!id) { skip(c, 'audit', 'county not found in the portal'); continue; }
    const s = await get(`${base}/submissions/search?q%5Blocal_gov_id_eq%5D=${id[1]}&q%5Bsub_type_eq%5D=2`);
    const subs = [...s.matchAll(/submissions\/(\d+)">(\d{4}) Audit Submission for County of [^<]+<\/a>/g)].map((m) => ({ id: m[1], year: +m[2] })).sort((a, b) => b.year - a.year);
    let done = false;
    for (const sub of subs) {
      if (sub.year < 2023) break;
      const page = await get(`${base}/submissions/${sub.id}`);
      if (!/Submission Status\s*<\/[^>]+>\s*<[^>]+>\s*Processed/i.test(page) && !/Processed Files/.test(page)) continue;
      if (!/href="https:\/\/[^"]*published_audits\/[^"]*\.pdf"/i.test(page)) continue;
      put('co_osa', c, 'audit', 'yes',
        `The Colorado Office of the State Auditor posts the county’s audit for ${yearEnding('December', 31, sub.year)}.`,
        `${base}/submissions/${sub.id}`);
      done = true;
      break;
    }
    if (!done) skip(c, 'audit', 'no processed audit for 2023 or later');
  }
}

// ---------- LA: Legislative Auditor ----------

async function la() {
  const index = 'https://app.lla.state.la.us/Publicreports.nsf/vwGoogleIndex';
  out.sources.la_lla = { agency: 'Louisiana Legislative Auditor', title: 'Audit report index (all public reports)', as_of: TODAY, source_page: 'https://www.lla.la.gov/reports' };
  const s = await get(index);
  const rows = [...s.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => x[1]))
    .filter((r) => r.length >= 7)
    .map((r) => ({ num: r[0].replace(/<[^>]*>/g, '').trim(), name: unent(r[2].replace(/<[^>]*>/g, '').trim()), href: (r[4].match(/href="([^"]+)"/i) || [])[1], date: r[6].replace(/<[^>]*>/g, '').trim() }));
  // The parish governing body, by its name in the index.
  const special = { 'East Baton Rouge': /^East Baton Rouge Parish Metropolitan Council$/i, Lafayette: /^Lafayette Consolidated Government$/i, Orleans: /^City of New Orleans$/i, Terrebonne: /^Terrebonne Parish Consolidated Government$/i };
  for (const c of countiesOf('LA').filter(needsAudit)) {
    const p = short(c);
    const esc = p.replace(/[.]/g, '\\.');
    const re = special[p] || new RegExp(`^${esc} Parish (Police Jury|Council|Government|Consolidated Government)$`, 'i');
    // Financial audits carry report numbers 72YYxxxx (YY = fiscal year).
    const mine = rows.filter((r) => re.test(r.name.replace(/ - Report Reissue$/i, '')) && /^72\d{6}$/.test(r.num) && r.href)
      .sort((a, b) => b.num.slice(2, 4) - a.num.slice(2, 4) || new Date(b.date) - new Date(a.date));
    if (!mine.length) { skip(c, 'audit', 'no governing-body audit in the index (July 2024 on)'); continue; }
    const r = mine[0];
    const url = r.href.replace(/^http:/i, 'https:');
    const txt = pdfText(await getBuf(url), url, { last: 8 }).replace(/\s+/g, ' ');
    const m = txt.match(/(?:for|as of and for) the (?:fiscal )?years? ended (\w+) (\d+), (\d{4})/i)
      || txt.match(/annual (?:comprehensive )?financial report (?:for the year ended )?(\w+) (\d+), (\d{4})/i);
    if (!m) { skip(c, 'audit', `no period found in ${r.num}`); continue; }
    if (+m[3] < 2023) { skip(c, 'audit', `latest is fiscal ${m[3]}`); continue; }
    put('la_lla', c, 'audit', 'yes',
      `The Louisiana Legislative Auditor posts the audit of the ${r.name.replace(/ - Report Reissue$/i, '')} for ${yearEnding(m[1], m[2], m[3])}.`,
      url);
  }
}

// ---------- OR: Secretary of State, municipal audits ----------

async function or() {
  const base = 'https://secure.sos.state.or.us/muni';
  out.sources.or_sos = { agency: 'Oregon Secretary of State, Audits Division', title: 'Local government (municipal) audit report search: counties', as_of: TODAY, source_page: base + '/public.do' };
  // The search form numbers the 36 counties 01..36 in alphabetical order (Baker = 01).
  const alpha = countiesOf('OR').map((c) => c.geoid).sort((a, b) => a.localeCompare(b));
  for (const c of countiesOf('OR').filter(needsAudit)) {
    const code = String(alpha.indexOf(c.geoid) + 1).padStart(2, '0');
    let done = false;
    for (const fy of [2026, 2025, 2024, 2023]) {
      const page = await get(base + '/search.do', { method: 'POST', body: `fiscalYear=${fy}&county=${code}&type=02&name=&nameCriteriaGroup=contains&search=Search` });
      const m = page.match(/value='Audit report for the fiscal year (\d{4})'\s+onclick="this\.form\.doc_rsn\.value='(\d+)'"/);
      if (!m) continue;
      const who = (page.match(/<strong>([A-Z .]+ CO)<\/strong>/) || [])[1] || '';
      if (normName(who.replace(/ CO$/, '')) !== normName(short(c))) { skip(c, 'audit', `search returned ${who || 'no county'}`); break; }
      put('or_sos', c, 'audit', 'yes',
        `The Oregon Secretary of State posts the county’s audit for ${yearEnding('June', 30, m[1])}.`,
        `${base}/report.do?doc_rsn=${m[2]}`);
      done = true;
      break;
    }
    if (!done) skip(c, 'audit', 'no audit report filed for 2023-2026');
  }
}

// ---------- UT: State Auditor filings on Transparent Utah ----------

async function utRows() {
  const base = 'https://tu-query-handler-prod-778714388561.us-west3.run.app/?function=searchReports&parameter=';
  const rows = [];
  for (let page = 1; page <= 40; page++) {
    const p = { keyword: '', entity_ids: [], government_types: ['County'], report_types: [], years: [2023, 2024, 2025, 2026], sort_by: '', sort_dir: '', page, page_size: 50 };
    const d = await get(base + encodeURIComponent(JSON.stringify(p)), { json: true });
    const r = d.results || [];
    rows.push(...r);
    if (!r.length || rows.length >= (d.total_count || 0)) break;
  }
  return rows;
}

async function ut() {
  out.sources.ut_osa = { agency: 'Utah Office of the State Auditor', title: 'Local government filings on Transparent Utah (financial reports and approved budgets)', as_of: TODAY, source_page: 'https://transparent.utah.gov/search-reports' };
  const rows = await utRows();
  const find = finder('UT');
  const by = new Map();
  for (const r of rows) {
    const c = find(r.entity_name);
    if (!c || r.entity_government_type !== 'County') continue;
    if (!by.has(c.geoid)) by.set(c.geoid, []);
    by.get(c.geoid).push(r);
  }
  for (const c of countiesOf('UT')) {
    const mine = by.get(c.geoid) || [];
    // audit
    if (needsAudit(c)) {
      const fr = mine.filter((r) => r.report_type_standardized === 'Financial Report' && r.report_year >= 2023).sort((a, b) => b.report_year - a.report_year);
      let done = false;
      for (const r of fr) {
        if (!(await reachable(r.public_url))) continue;
        put('ut_osa', c, 'audit', 'yes',
          `The Utah State Auditor’s office posts the county’s audited financial report for ${yearEnding('December', 31, r.report_year)} on Transparent Utah.`,
          r.public_url);
        done = true;
        break;
      }
      if (!done) skip(c, 'audit', 'no financial report that opens');
    }
    // posted + current: approved 2026 budget (Utah counties use the calendar year)
    const b = mine.filter((r) => r.report_type_standardized === 'Approved Budget' && r.report_year === 2026);
    let bud = null;
    for (const r of b) if (await reachable(r.public_url)) { bud = r; break; }
    if (!bud) { skip(c, 'posted', 'no 2026 approved budget that opens'); continue; }
    put('ut_osa', c, 'posted', 'yes', 'The county’s approved 2026 budget is posted on Transparent Utah, the state site run by the Utah State Auditor’s office.', bud.public_url);
    put('ut_osa', c, 'current', 'yes', 'The approved budget for 2026, the year now under way, is posted on Transparent Utah by the Utah State Auditor’s office.', bud.public_url);
  }
}

// ---------- WV: State Auditor, Chief Inspector Division ----------

function aspFields(page) {
  const f = {};
  for (const m of page.matchAll(/<input[^>]*>/g)) {
    const t = m[0];
    if (/type="(submit|button|image|checkbox|radio)"/i.test(t)) continue;
    const n = t.match(/name="([^"]*)"/); const v = t.match(/value="([^"]*)"/);
    if (n) f[unent(n[1])] = v ? unent(v[1]) : '';
  }
  for (const m of page.matchAll(/<select[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const s = m[2].match(/<option[^>]*selected="selected"[^>]*value="([^"]*)"/) || m[2].match(/<option[^>]*value="([^"]*)"[^>]*selected/);
    f[unent(m[1])] = s ? s[1] : '';
  }
  return f;
}

async function wvSearch(code) {
  const key = `wvsao-results-${code}`;
  const f = cacheFile(key);
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const base = 'https://www.wvsao.gov/ChiefInspector/Default';
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const take = (r) => { for (const sc of r.headers.getSetCookie ? r.headers.getSetCookie() : []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i).trim()] = kv.slice(i + 1); } };
  const go = async (url, body) => {
    let r = await fetch(url, { method: body ? 'POST' : 'GET', body, redirect: 'manual', headers: { Cookie: cookie(), ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) } });
    take(r);
    while (r.status >= 300 && r.status < 400) {
      const next = new URL(r.headers.get('location'), url).toString();
      r = await fetch(next, { redirect: 'manual', headers: { Cookie: cookie() } });
      take(r);
    }
    const s = await r.text();
    checkBlock(r, url, s.slice(0, 3000));
    if (!r.ok) throw new Error(`HTTP ${r.status} at ${url}`);
    await sleep(500);
    return s;
  };
  const first = await go(base);
  const fields = aspFields(first);
  const P = 'ctl00$UltraWideContent$';
  Object.assign(fields, { [P + 'ddlEntityType']: '2', [P + 'ddlCounties']: code, [P + 'btnSearch']: 'Search' });
  await go(base, new URLSearchParams(fields).toString());
  const res = await go(new URL('pdfauditResults.aspx', base).toString());
  fs.writeFileSync(f, res);
  return res;
}

async function wv() {
  const page = 'https://www.wvsao.gov/ChiefInspector/Default';
  out.sources.wv_sao = { agency: 'West Virginia State Auditor’s Office, Chief Inspector Division', title: 'Audit report search: county commissions', as_of: TODAY, source_page: page };
  const form = await get(page);
  const sel = (form.match(/name="ctl00\$UltraWideContent\$ddlCounties"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  const codes = new Map([...sel.matchAll(/<option value="(\d{2})">([^<]+)<\/option>/g)].map((m) => [normName(m[2]), m[1]]));
  for (const c of countiesOf('WV').filter(needsAudit)) {
    const code = codes.get(normName(short(c)));
    if (!code) { skip(c, 'audit', 'county code not found'); continue; }
    const s = await wvSearch(code);
    const rows = s.split('<section class="mb-4"').slice(1).map((x) => {
      const g = (k) => { const m = x.match(new RegExp(k + ' - </span>\\s*<span>([^<]*)</span>')); return m ? unent(m[1]).trim() : ''; };
      return { name: g('Report Name'), type: g('Report Type'), county: g('County'), fyEnd: +g('FY End'), end: g('End Date') };
    }).filter((r) => r.name.toUpperCase() === `${short(c).toUpperCase()} COUNTY COMMISSION` && r.fyEnd >= 2023);
    const audits = rows.filter((r) => /^(Single Audit|Financial and Compliance Audit|Financial Audit)$/i.test(r.type));
    const exams = rows.filter((r) => /^Compliance Examination$/i.test(r.type));
    const pick = (a) => a.sort((x, y) => new Date(y.end) - new Date(x.end))[0];
    const r = pick(audits) || pick(exams);
    if (!r) { skip(c, 'audit', 'no county commission audit for fiscal 2023 or later'); continue; }
    const [mm, dd, yy] = r.end.split('/').map(Number);
    const what = /single/i.test(r.type) ? 'single audit' : /financial/i.test(r.type) ? 'financial and compliance audit' : 'compliance examination (a state review)';
    const exam = !/audit/i.test(r.type);
    put('wv_sao', c, 'audit', exam ? 'partly' : 'yes',
      `The West Virginia State Auditor lists the county commission’s ${what} for ${yearEnding(MONTHS[mm - 1], dd, yy)}. Search for the county on the audit report page to open it.` + (exam ? ' A compliance examination is a narrower state review, not a full financial audit.' : ''),
      page);
  }
}

// ---------- NM: Office of the State Auditor ----------

async function nm() {
  const api = 'https://4re1892e77.execute-api.us-west-2.amazonaws.com/prod/GetAuditReportList';
  out.sources.nm_osa = { agency: 'New Mexico Office of the State Auditor', title: 'OSA Connect audit report search', as_of: TODAY, source_page: 'https://osaconnect.osa.nm.gov/auditReportSearch.html' };
  // One list of every audit with "County" in the name ("Bernalillo County", "County of Harding").
  const list = await get(`${api}?searchTerm=County&financialStatementOpinion=&opinionForMajorFederalPrograms=&fyInit=2023&fyEnd=2026&summary=1`, { json: true });
  for (const c of countiesOf('NM').filter(needsAudit)) {
    const term = short(c).replace(/ñ/g, 'n');
    const mine = list.filter((r) => r.type === 'n' && normName(r.Name.replace(/^County of /i, '')) === normName(term)
      && /^Financial Audit/i.test(r.ReportType) && !/^AUP/i.test(r.financialStatementOpinion || '') && r.FiscalYear >= 2023)
      .sort((a, b) => b.FiscalYear - a.FiscalYear);
    if (!mine.length) { skip(c, 'audit', 'no released financial audit for fiscal 2023 or later'); continue; }
    const r = mine[0];
    put('nm_osa', c, 'audit', 'yes',
      `The New Mexico State Auditor posts the county’s audit for ${yearEnding('June', 30, r.FiscalYear)}.`,
      `https://osaconnect.osa.nm.gov/auditReportSearchDetail.html?id=${r.FirmWorkFlowID}`);
  }
}

// ---------- OK: State Auditor & Inspector ----------

async function ok() {
  const base = 'https://www.sai.ok.gov';
  out.sources.ok_sai = { agency: 'Oklahoma State Auditor & Inspector', title: 'Audit report search: county audits and county budget filings (estimate of needs)', as_of: TODAY, source_page: base + '/audit-reports/' };
  // County ids come from the search form's county list.
  const form = await get(`${base}/audit-reports/?action=search&counties=1&rpp=200`);
  const sel = (form.match(/id="county-select"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  const ids = new Map([...sel.matchAll(/<option value='(\d+)'[^>]*>([^<]+)<\/option>/g)].map((m) => [normName(m[2]), m[1]]));
  for (const c of countiesOf('OK')) {
    const id = ids.get(normName(short(c)));
    if (!id) { skip(c, 'posted', 'county not in the search form'); continue; }
    const s = await get(`${base}/audit-reports/?action=search&counties=${id}&rpp=200`);
    const rows = [...s.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>([^<]*)<\/td><td align="center">(\d{4})<\/td>/g)]
      .map((m) => ({ href: unent(m[1]), text: unent(m[2] + m[3]).replace(/&[a-z]+;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim(), year: +m[4] }));
    // The name the site uses for this county ("LeFlore" for Le Flore), checked against our county.
    const tally = {};
    for (const r of rows) { const m = r.text.match(/\(([A-Za-z .]+) County\)$/); if (m) tally[m[1]] = (tally[m[1]] || 0) + 1; }
    const n = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
    if (!n || normName(n) !== normName(short(c))) { skip(c, 'posted', `county listing did not match (${n})`); continue; }
    const link = (h) => base + encodeURI(h.replace(/^https?:\/\/[^/]+/, '')).replace(/%25/g, '%');
    // budget: the county's own estimate of needs (adopted first, then plain, then amended)
    const rank = (t) => (/^Adopted /.test(t) ? 0 : /^Estimate/.test(t) ? 1 : 2);
    const bud = rows.map((r) => ({ ...r, rest: r.text.startsWith(n + ' County ') ? r.text.slice(n.length + 8) : null }))
      .filter((r) => r.rest && new RegExp(`^(Adopted |Amended )?Estimate of Needs( Amended)? \\(${n} County\\)$`).test(r.rest))
      .sort((a, b) => b.year - a.year || rank(a.rest) - rank(b.rest));
    if (bud.length) {
      const b = bud[0];
      const fy = `fiscal year ${b.year}, which runs July ${b.year - 1} to June ${b.year}`;
      put('ok_sai', c, 'posted', 'yes', `The Oklahoma State Auditor and Inspector posts the county’s budget (its estimate of needs) for ${fy}. The file is a scanned copy.`, link(b.href));
      if (b.year >= 2027) put('ok_sai', c, 'current', 'yes', `The budget for the year now under way (fiscal year ${b.year}, July ${b.year - 1} to June ${b.year}) is posted by the Oklahoma State Auditor and Inspector.`, link(b.href));
      else skip(c, 'current', `latest budget filing is fiscal ${b.year}`);
    } else skip(c, 'posted', 'no county estimate of needs listed');
    // audit
    if (needsAudit(c)) {
      const aud = rows.filter((r) => r.text.startsWith(n + ' County ') && /^(Financial Report( with (ACE Engagement|Single Audit))?|Financial Audit|Financial Statements)$/.test(r.text.slice(n.length + 8)) && r.year >= 2023)
        .sort((a, b) => b.year - a.year);
      if (aud.length) {
        const a = aud[0];
        put('ok_sai', c, 'audit', 'yes', `The Oklahoma State Auditor and Inspector posts the county’s audit for ${yearEnding('June', 30, a.year)}.`, link(a.href));
      } else skip(c, 'audit', 'no county audit for fiscal 2023 or later');
    }
  }
}

// ---------- NE: Auditor of Public Accounts, County Employees Retirement Plan GASB 68 schedules ----------

async function ne() {
  const url = 'https://auditors.nebraska.gov/APA_Reports/2026/SA852-09182026-January_1_2025_through_December_31_2025_County_Employees_Retirement_Plan_Employer_GASB_68_Schedules_Audit_Report.pdf';
  out.sources.ne_apa = { agency: 'Nebraska Auditor of Public Accounts', title: 'County Employees Retirement Plan (Cash Balance Benefit): Employer GASB 68 Schedules Audit Report, calendar year 2025 (report SA852, September 18, 2026)', as_of: '2025-12-31', source_page: 'https://www.nebraska.gov/auditor/reports/index.cgi' };
  const txt = pdfText(await getBuf(url), url, { raw: true });
  if (!/more than 100% funded at December 31, 2025/.test(txt.replace(/\s+/g, ' '))) throw new Error('NE: funding sentence not found; check the report');
  const find = finder('NE');
  const alloc = new Map(), amounts = new Map();
  for (const line of txt.split(/\r?\n/)) {
    let m = line.match(/^\d{4} - (.+? County) ([\d,]+) ([\d.]+)%$/);
    if (m) { const c = find(m[1]); if (c) alloc.set(c.geoid, { paid: +m[2].replace(/,/g, ''), share: +m[3] }); continue; }
    m = line.match(/^\d{4} - (.+? County) (\(?[\d,]+\)?) /);
    if (m) { const c = find(m[1]); if (c) { const v = +m[2].replace(/[(),]/g, ''); amounts.set(c.geoid, /\(/.test(m[2]) ? -v : v); } }
  }
  for (const c of countiesOf('NE')) {
    if (!needsPensions(c)) continue;
    const a = alloc.get(c.geoid), npl = amounts.get(c.geoid);
    if (!a || npl == null) { skip(c, 'pensions', 'not in the state county plan schedules (runs its own plan)'); continue; }
    const pos = npl < 0
      ? `${display(c)}’s share was a net pension asset of ${money(-npl)}, because the plan held more than it owed (it was more than 100% funded)`
      : `${display(c)}’s share of what the plan owes beyond its assets was ${money(npl)}`;
    put('ne_apa', c, 'pensions', 'partly',
      `The Nebraska Auditor of Public Accounts audited each county’s share of the state County Employees Retirement Plan, which 91 of the 93 counties share. At December 31, 2025, ${pos}. The county paid ${money(a.paid)} into the plan in 2025.`,
      url);
  }
}

// ---------- OR: PERS per-employer actuarial valuations (December 31, 2025) ----------

async function orpers() {
  const page = 'https://www.oregon.gov/pers/Pages/Financials/Actuarial-Valuations.aspx';
  const dir = 'https://www.oregon.gov/pers/Documents/Financials/Actuarial/2026/';
  out.sources.or_pers = { agency: 'Oregon Public Employees Retirement System (PERS)', title: 'Employer actuarial valuation reports as of December 31, 2025 (rates effective July 1, 2027), prepared by Milliman for PERS', as_of: '2025-12-31', source_page: page };
  const find = finder('OR');
  const seen = new Set();
  for (const z of ['SLGRP-ER-1000-2244.zip', 'SLGRP-ER-2245-2659.zip', 'SLGRP-ER-2660-2999.zip', 'Independents.zip']) {
    const files = unzip(await getBuf(dir + z));
    for (const name of Object.keys(files)) {
      const m = path.basename(name).match(/^ER (\d{4}) (SLGRP|IND) ([A-Za-z .]+ County)\.pdf$/);
      if (!m) continue;
      const c = find(m[3]);
      if (!c || seen.has(c.geoid)) continue;
      seen.add(c.geoid);
      if (!needsPensions(c)) continue;
      const t = pdfText(files[name](), `orpers-${m[1]}`, { raw: true }).replace(/\s+/g, ' ');
      const net = t.match(/Net unfunded pension actuarial accrued liability (\(?\$?[\d,]+\)?) /);
      if (!net) { skip(c, 'pensions', `no net unfunded liability line in ER ${m[1]}`); continue; }
      const v = +net[1].replace(/[($),]/g, '') * (/\(/.test(net[1]) ? -1 : 1);
      const owes = v >= 0 ? `an unfunded pension liability of ${money(v)}` : `a pension surplus of ${money(-v)}`;
      if (m[2] === 'IND') {
        const f = t.match(/employer's funded status \(excluding side accounts\) as of December 31, 2025 is (\d+)%/);
        if (!f) { skip(c, 'pensions', `no funded status in ER ${m[1]}`); continue; }
        put('or_pers', c, 'pensions', 'yes',
          `Oregon PERS’s actuarial valuation shows ${display(c)}’s own pension plan was ${f[1]}% funded at December 31, 2025, not counting its side accounts. Its net share was ${owes}.`,
          page);
      } else {
        const f = t.match(/Pool's funded status excluding side accounts as of December 31, 2025 is (\d+)%/);
        put('or_pers', c, 'pensions', 'partly',
          `Oregon PERS’s actuarial valuation gives ${display(c)} a share of ${owes} at December 31, 2025. The county is in a pool shared by many state and local employers${f ? `, which was ${f[1]}% funded` : ''}. The report does not give the county’s own funded ratio.`,
          page);
      }
    }
  }
  for (const c of countiesOf('OR')) if (!seen.has(c.geoid)) skip(c, 'pensions', 'no county valuation in the PERS employer files');
}

// ---------- run ----------

(async () => {
  const sources = { mo, co, la, or, ut, wv, nm, ok, ne, orpers };
  const failed = [];
  for (const [k, fn] of Object.entries(sources)) {
    try { await fn(); console.error(`${k}: done`); } catch (e) { failed.push(`${k}: ${e.message}`); console.error(`${k}: FAILED ${e.message}`); }
  }
  // stable order
  const sorted = {};
  for (const g of Object.keys(out.counties).sort()) {
    sorted[g] = {};
    for (const it of Object.keys(out.counties[g]).sort()) sorted[g][it] = out.counties[g][it];
  }
  out.counties = sorted;
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log(`wrote ${path.relative(ROOT, OUT)}: ${Object.keys(out.counties).length} counties`);
  for (const k of Object.keys(counts).sort()) console.log(`  ${k}: ${counts[k]}`);
  if (skipped.length) { console.log(`skipped (${skipped.length}):`); for (const s of skipped) console.log('  ' + s); }
  if (failed.length) { console.log('FAILED sources:'); for (const f of failed) console.log('  ' + f); process.exitCode = 1; }
})();
