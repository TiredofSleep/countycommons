// Install a state's report of where every county's money came from: each tax,
// fee and grant, as the state agency publishes it. One state per run, built
// from the state's own download (the same reports pipeline/state-finance.js
// reads for spending; most carry revenue by source too).
//
// Usage: node pipeline/state-revenue.js <ST> <normalized.json>
//   normalized.json: { fy, counties: { "<geoid or county name>": { name, total,
//     fy?, url?, sources: [{ name, amount }] } } }
//   Keys that aren't a 5-digit geoid are matched to the state's counties by name.
// → data/national/state-revenue.json:
//   states[ST]   = { agency, title, fy, source_page, detail: 'account'|'category', scope, built }
//   counties[g]  = { st, fy, total, top: [{ name, amount }] (up to 5), n, url }
// server/lib/transparency.js reads it to fill the meter's "Where money comes
// from" item. Re-running replaces that state only.
//
// detail: 'account' = the state lists individual taxes, fees and grants (its
// chart-of-accounts lines, or form lines that name each tax and each grant
// program or purpose); 'category' = some sources only in broad groups such as
// "state aid" or "charges for services" (gap says which, in a full sentence).
//
// How each state's normalized file was made (normalizers live outside the repo;
// downloads are untrusted, so parse them with python -I):
//   VA  APA Comparative Report xlsx (see state-finance.json download_url): Exhibit B
//       (property taxes, fees), B2 (each other local tax), B1 (state and federal aid
//       in four groups each). Checked against B + B1 printed totals.
//   MN  OSA cored_<yy>_data.xlsx, sheet "Governmental Funds": every revenue column
//       between PropertyTaxes and All Other Revenue (not totals or levy figures);
//       checked against Total Revenues.
//   WI  DOR CMREB<yyyy>.xlsx, sheet "Counties": General Property Taxes … Other
//       Revenues (16 groups); checked against Subtotal-General Revenues.
//   TN  Comptroller TAG export "R2007-2025 All Revenues.xlsx": AuditYear = fy,
//       FundPrefix PRI + SCH, summed by LineDescription, line 48998 (total) left out.
//       Davidson, Hamilton, Knox and Shelby have totals only (CPA-audited) and are skipped.
//   MI  Treasury F-65 on data.michigan.gov (ArcGIS layer FY<yyyy>_F65_County): Category 'Revenue',
//       Group_ 'Total', rows T1R1–T1R63 that aren't totals (R64–66 borrowing and transfers left out);
//       checked against the form's section totals. FY2024 layer for counties not yet in FY2025.
//       Mason County's lines don't match its own totals in either year, so it's skipped.
//   CA  SCO ByTheNumbers "County - Revenues" (emxv-k8xv), fiscal_year = fy: every category except
//       enterprise, internal service and conduit financing funds, summed by line (fund suffix dropped).
//       San Francisco from "City - Revenues" (rrtv-rsj9).
//   FL  EDR cntyfiscal/<county>countyrevenues.xlsx (Duval: munifiscal/jacksonvillerevenues.xlsx), latest
//       year sheet with data: General through Enterprise columns, every account except Other Sources (38x);
//       checked against the group subtotals.
//   NY  OSC level3zip/county_all_years.zip, <yyyy>_County.csv: ACCOUNT_CODE_SECTION REVENUE, all funds,
//       summed by ACCOUNT_CODE_NARRATIVE; Other Sources and Proceeds of Debt left out. 2024 for counties
//       not yet in 2025.
//   WA  SAO FIT API: Snapshots(<id>)/detail (BARS names) + schedule1s per county MCAG and year,
//       fsSectionId 20 (Revenues), internal service funds (fundTypeId 5) left out.
//   IL  Comptroller warehouse GETAFR ... &AFRDesiredData=Revenues per county code 001–102: the first
//       five fund columns (general, special revenue, capital, debt, enterprise); lettered lines used
//       where they add to their total line; checked against line 240t. Prior year where the latest is blank.
//   NC  LOGOS Report/GenerateReport resourceCode=AFIRAll, County AFIR, Excel (bytes come base64 in JSON):
//       the detailed revenue lines (Tax, Federal/State/Local Intergov., Medicaid, Sales & Service, Utility,
//       All Other); Transfers In and Misc. Revenues (borrowing, asset sales, donated capital) left out.
//   GA  DCA RLGF workbook per county (URLs as in state-finance.json, _2025_ where posted; the year printed
//       on Page 1 must match): Page 1 Part I, Page 2 Parts II (by giver), III and IV; checked against
//       the form's part totals.
//   PA  DCED munstats StatewideCountyAfr: post the report form for the year, follow the redirect to
//       ReportToPdf.aspx?...&type=excel; governmental funds revenue columns, checked against Total Revenues.
//   IN  Gateway download.aspx, Budget Data, County, 2026 (rev-normalize/in_dl2.py posts the form): Form 4B
//       "Net amount to be raised" (the levy) + Form 2 adopted amounts by revenue code (= Form 4B line 8b);
//       transfers in, interfund loans, tax anticipation warrants, asset sales and benefit contributions left out.
//       (The AFR "Detailed Receipts" file mixes in tax money the county collects for other units.)
//   IA  Iowa Data Hub dataset 936, County Actual Revenues By Type (Download -> CSV, a zip): net current
//       property taxes through miscellaneous; checked against subtotal_revenues.
//   KS  Municipal Services certified budgets (URLs as in state-finance.json): fund pages, "Proposed Budget Year"
//       column, receipt lines checked against Total Receipts, plus each fund's ad valorem tax (Excel filings:
//       the Certificate sheet's total). Scanned PDFs (most counties) skipped.
//   NE  APA Budgets_Filed PDFs (URLs as in state-finance.json): "Summary of All Funds", Adopted column.
//   MD  DLS Local Government Finances FY2024 PDF, Table II county pages, "Total Operations" column; debt
//       proceeds and county contributions left out; checked against Total Revenues.
//   WY  Department of Audit Local Government Dashboard xlsx (linked from the reports page), sheet
//       "County Raw Data", Total Revenues rows for the year, summed by Detail Description.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'national', 'state-revenue.json');

const STATES = {
  VA: {
    agency: 'Virginia Auditor of Public Accounts',
    title: (fy) => `Comparative Report of Local Government Revenues and Expenditures, fiscal ${fy}`,
    source_page: 'https://www.apa.virginia.gov/local-government/reports/comparative-reports/24854',
    detail: 'category',
    scope: 'general government funds, including the school division',
    gap: 'It lists each local tax, but shows fees and state and federal aid only in broad groups.'
  },
  MN: {
    agency: 'Minnesota Office of the State Auditor',
    title: (fy) => `${fy} Minnesota County Finances Report, raw data`,
    source_page: 'https://www.osa.state.mn.us/reports-data-analysis/reports/all-county-reports/',
    url: 'https://www.osa.state.mn.us/media/1f0jgkqh/cored_24_data.xlsx',
    detail: 'account',
    scope: 'governmental funds'
  },
  WI: {
    agency: 'Wisconsin Department of Revenue',
    title: (fy) => `County and Municipal Revenues and Expenditures, ${fy}`,
    source_page: 'https://www.revenue.wi.gov/Pages/Report/county-municipal-revenues-expenditures.aspx',
    url: 'https://www.revenue.wi.gov/SLFReportscotvc/CMREB2024.xlsx',
    detail: 'category',
    scope: 'governmental funds',
    gap: 'It shows 16 broad groups, such as “other taxes” and “other state aid,” not each tax, fee and grant.'
  },
  TN: {
    agency: 'Tennessee Comptroller of the Treasury',
    title: (fy) => `TAG data exports, county revenues, fiscal ${fy}`,
    source_page: 'https://comptroller.tn.gov/office-functions/la/e-services/tag-tableau/tag-exports.html',
    url: 'https://comptroller.tn.gov/content/dam/cot/la/documents/tag-exports/R2007-2025%20All%20Revenues.xlsx',
    detail: 'account',
    scope: 'governmental funds, including the school department'
  },
  MI: {
    agency: 'Michigan Department of Treasury',
    title: (fy) => `F-65 annual local unit fiscal report, counties, ${fy}`,
    source_page: 'https://data.michigan.gov/datasets/a49f42f4a5f34e9eba7cd09c042d3e7a_0/about',
    url: 'https://services3.arcgis.com/dxRQUfTDNtfqZ301/arcgis/rest/services/FY2025_F65_County/FeatureServer/0',
    detail: 'account',
    scope: 'all funds, not transfers or borrowing'
  },
  CA: {
    agency: 'California State Controller’s Office',
    title: (fy) => `Counties Financial Transactions Report, county revenues, fiscal ${fy}`,
    source_page: 'https://bythenumbers.sco.ca.gov/Finance-Application/County-Revenues/emxv-k8xv',
    detail: 'account',
    scope: 'governmental funds (not county-run businesses or internal service funds)'
  },
  FL: {
    agency: 'Florida Office of Economic and Demographic Research',
    title: (fy) => `county revenues by account, from Annual Financial Reports, fiscal ${fy}`,
    source_page: 'https://www.edr.state.fl.us/Content/local-government/data/revenues-expenditures/cntyfiscal.cfm',
    detail: 'account',
    scope: 'governmental funds and services run as businesses, not transfers or borrowing'
  },
  NY: {
    agency: 'New York State Comptroller',
    title: (fy) => `Financial Data for Local Governments, counties, ${fy}`,
    source_page: 'https://wwe1.osc.state.ny.us/localgov/findata/financial-data-for-local-governments.cfm',
    detail: 'account',
    scope: 'all funds, not transfers or borrowing'
  },
  WA: {
    agency: 'Washington State Auditor’s Office',
    title: (fy) => `annual report data in the Financial Intelligence Tool, ${fy}`,
    source_page: 'https://portal.sao.wa.gov/FIT/',
    detail: 'account',
    scope: 'all funds except internal service funds'
  },
  IL: {
    agency: 'Illinois Comptroller',
    title: (fy) => `Annual Financial Report (Local Government Warehouse), revenues, fiscal ${fy}`,
    source_page: 'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-warehouse',
    detail: 'account',
    scope: 'general, special revenue, building project, debt and business funds'
  },
  NC: {
    agency: 'North Carolina Department of State Treasurer',
    title: (fy) => `Annual Financial Information Report (AFIR), county data, fiscal ${fy}`,
    source_page: 'https://logos.nctreasurer.gov/Reporting/Report/External?applicationCode=AFIR',
    detail: 'account',
    scope: 'all funds, not transfers, borrowing or donated capital'
  },
  GA: {
    agency: 'Georgia Department of Community Affairs',
    title: (fy) => `Report of Local Government Finances, fiscal ${fy}`,
    source_page: 'https://apps.dca.ga.gov/RLGF/Default.aspx',
    detail: 'account',
    scope: 'all funds, including utility systems'
  },
  PA: {
    agency: 'Pennsylvania Department of Community and Economic Development',
    title: (fy) => `County Annual Financial Report, statewide, ${fy}`,
    source_page: 'https://apps.dced.pa.gov/munstats-public/ReportInformation2.aspx?report=StatewideCountyAfr',
    detail: 'category',
    scope: 'governmental funds',
    gap: 'It lists each local tax, but shows state aid, federal aid and fees as one amount each.'
  },
  MD: {
    agency: 'Maryland Department of Legislative Services',
    title: (fy) => `Local Government Finances, fiscal ${fy}`,
    source_page: 'https://dls.maryland.gov/pubs/prod/InterGovMatters/LocFinTaxRte/Local_Government_Finances_FY_2024.pdf',
    url: 'https://dls.maryland.gov/pubs/prod/InterGovMatters/LocFinTaxRte/Local_Government_Finances_FY_2024.pdf',
    detail: 'category',
    scope: 'county government operations, building projects and utilities, not borrowing',
    gap: 'It shows property and income taxes, but puts all other local taxes (such as recordation and transfer taxes) in one amount, and state and federal grants in one amount each.'
  },
  IN: {
    agency: 'Indiana Gateway for Government Units (Department of Local Government Finance)',
    title: (fy) => `Budget Forms 2 and 4B, budgeted revenue, ${fy}`,
    source_page: 'https://gateway.ifionline.org/public/download.aspx',
    detail: 'account',
    scope: 'all budgeted county funds, as adopted (before state review); not transfers, loans between funds or asset sales'
  },
  IA: {
    agency: 'Iowa Department of Management',
    title: (fy) => `County Actual Revenues by Type, fiscal ${fy}`,
    source_page: 'https://data.iowa.gov/catalog/dataset/936',
    detail: 'category',
    scope: 'all funds, not transfers, borrowing or asset sales',
    gap: 'It shows property taxes, but puts all other county taxes (including tax increment financing) in one amount, and all state and federal money in one “intergovernmental” amount.'
  },
  KS: {
    agency: 'Kansas Department of Administration (Municipal Services)',
    title: (fy) => `certified county budget, budgeted revenue, ${fy}`,
    source_page: 'https://admin.ks.gov/offices/accounts-reports/local-government/municipal-services/municipal-budgets/categories/bfeaa8fa525249c985c315971368972d',
    detail: 'category',
    scope: 'all budgeted county funds (not special districts or townships), not transfers between funds',
    gap: 'It names each tax, but each county writes its own other lines, and many show state or federal money as one amount.'
  },
  NE: {
    agency: 'Nebraska Auditor of Public Accounts',
    title: (fy) => `county budget filing, budgeted revenue, fiscal ${fy - 1}–${String(fy).slice(2)}`,
    source_page: 'https://www.nebraska.gov/auditor/reports/index.cgi?budget=1',
    detail: 'category',
    scope: 'all funds, as adopted; not cash on hand or transfers between funds',
    gap: 'It shows only four groups: property taxes, and federal, state and local “intergovernmental” money. It does not name each tax, fee or grant.'
  },
  WY: {
    agency: 'Wyoming Department of Audit',
    title: (fy) => `Local Government Dashboard, county revenues, fiscal ${fy}`,
    source_page: 'https://audit.wyo.gov/public-funds/reports',
    detail: 'account',
    scope: 'all county funds, not separate boards (library, fair, airport, hospital)'
  }
};

const [st, file] = process.argv.slice(2);
const S = STATES[st];
if (!S || !file) { console.error('Usage: node pipeline/state-revenue.js <' + Object.keys(STATES).join('|') + '> <normalized.json>'); process.exit(1); }
if (!/^https:\/\//.test(S.source_page)) { console.error('no https source page'); process.exit(1); }
const NAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'national', 'counties.json'), 'utf8'));
const geo = {}, byName = {};
const key = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(county|parish|borough|city and borough|municipality)\b/g, '').replace(/\bst\.? /g, 'saint ').replace(/\bste\.? /g, 'sainte ').replace(/[^a-z]/g, '');
for (const c of NAT.counties) { geo[c.geoid] = c; if (c.st === st) { const k = key(c.name); byName[k] = byName[k] ? 'dup' : c.geoid; } }
const D = JSON.parse(fs.readFileSync(file, 'utf8'));

let out = { states: {}, counties: {} };
try { out = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* first run */ }
for (const [g, r] of Object.entries(out.counties)) if (r.st === st) delete out.counties[g];
out.states[st] = { agency: S.agency, title: S.title(Number(D.fy)), fy: Number(D.fy), source_page: S.source_page, url: S.url, detail: S.detail, gap: S.gap, scope: S.scope, built: new Date().toISOString().slice(0, 10) };

const skipped = [];
let n = 0;
for (const [k, r] of Object.entries(D.counties)) {
  const g = /^\d{5}$/.test(k) ? k : byName[key(r.name || k)];
  if (!g || g === 'dup' || !geo[g] || geo[g].st !== st) { skipped.push(`${k}: not matched to a ${st} county`); continue; }
  const src = (r.sources || []).filter(s => s.amount > 0).sort((a, b) => b.amount - a.amount);
  const sum = (r.sources || []).reduce((s, x) => s + x.amount, 0);
  if (Math.abs(sum - r.total) > 2) { skipped.push(`${g} ${r.name}: sources add to ${sum}, not ${r.total}`); continue; }
  if (!src.length || r.total <= 0) { skipped.push(`${g} ${r.name}: no revenue reported`); continue; }
  const fy = r.fy && Number(r.fy) !== Number(D.fy) ? Number(r.fy) : undefined;
  out.counties[g] = { st, fy, total: Math.round(r.total), top: src.slice(0, 5).map(s => ({ name: s.name, amount: Math.round(s.amount) })), n: src.length, url: /^https:\/\//.test(r.url || '') ? r.url : (S.url || S.source_page) };
  n++;
}
out.built = new Date().toISOString().slice(0, 10);
fs.writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log(`${st}: ${n} counties installed (${Object.keys(out.counties).length} in ${path.relative(ROOT, OUT)})`);
for (const s of skipped) console.log('  skipped ' + s);
