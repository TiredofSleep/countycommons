// Research: when a business gets sales tax back, the state takes the local
// share out of the county's or city's next payment. Clark County's case, every
// Arkansas county's rebates from the state's own monthly reports, and how each
// state protects (or doesn't protect) local budgets. Facts only, with sources.
// Data: config/clawback-states.json, data/research/ar-county-rebates.json
// (built by pipeline/ar-rebates.js from DFA's Local Distribution by NAICS CSVs).
const fs = require('fs');
const path = require('path');
const { esc } = require('../lib/corpus');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { return null; } };
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mon = (ym) => MON[Number(String(ym).slice(5, 7)) - 1] + ' ' + String(ym).slice(0, 4);
const $ = (n) => '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
const PETITION = 'https://clarkar.countycommons.us/petitions/stop-surprise-sales-tax-clawbacks-from-c-524da5';
const SHARED = 'https://countycommons.us/us/petitions/shared/state-tax-refund-notice';

function page(nv) {
  const S = read('config/clawback-states.json') || { states: {} };
  const R = read('data/research/ar-county-rebates.json');
  const td = 'border-bottom:1px solid var(--rule);padding:6px;vertical-align:top';
  const cell = (t) => t ? esc(t) : '<span class="soft">None found</span>';

  const clark = R && R.counties.find(c => c.code === '1000');
  const clarkBox = `<div class="issue" style="display:block;border-left:3px solid var(--dead)"><b>Clark County, Arkansas (2026)</b>
<p style="margin:4px 0 0">In July 2026 the county judge told the Quorum Court that the state wanted about $1.3 million back for a sales tax rebate a business had claimed, and that the county didn’t know which business. The state’s own monthly report for June 2026 shows a <b>$1,347,753</b> rebate taken from the county’s sales tax, listed under an industry with fewer than 3 businesses in the county, so the report doesn’t name the industry. The same month the state put <b>$1,261,000</b> back to spread the cost, and has taken <b>$75,000 a month</b> since July. The county gave no raises for 2027.${clark ? ` In 2025, before this, rebates took ${$(clark.y2025.reb)} of the county’s sales tax.` : ''}</p>
<p class="src" style="margin:4px 0 0"><a href="https://d3n25fo6bf9892.cloudfront.net/dfa/localtaxes/ARP/Out/LOCNAC/LocalDistributionByNAICS.1000.20260630.csv" rel="noopener">DFA, Clark County, June 2026 (CSV)</a> · <a href="https://arkadelphian.com/2026/07/14/1-3m-owed-to-state-nothing-to-fret-over-county-judge-tells-justices/" rel="noopener">Southern Standard, July 14, 2026</a> · <a href="https://clarkar.countycommons.us/now">Clark County: what’s happening now</a></p></div>`;

  let arTable = '<p>Not gathered yet — not hidden.</p>';
  if (R) {
    const rows = R.counties.filter(c => c.months).map(c => ({ ...c, share: c.y2025.gross ? -c.y2025.reb / c.y2025.gross : 0 })).sort((a, b) => b.share - a.share);
    const tot = rows.reduce((a, c) => (a.r += c.y2025.reb, a.g += c.y2025.gross, a), { r: 0, g: 0 });
    const big = [...rows.filter(c => c.bigLine && c.bigLine.reb <= -250000).map(c => ({ c, kind: 'rebate', amt: c.bigLine.reb, ym: c.bigLine.ym, naics: c.bigLine.naics })),
      ...rows.filter(c => c.bigAudit && c.bigAudit.aud <= -250000).map(c => ({ c, kind: 'audit change', amt: c.bigAudit.aud, ym: c.bigAudit.ym, naics: c.bigAudit.naics }))].sort((a, b) => a.amt - b.amt);
    const inst = rows.filter(c => c.installments && c.installments.length);
    const plan = (c) => {
      const ups = c.installments.filter(a => a[1] > 0), downs = c.installments.filter(a => a[1] < 0);
      const count = {}; for (const a of downs) count[a[1]] = (count[a[1]] || 0) + 1;
      const mode = Number(Object.keys(count).sort((x, y) => count[y] - count[x])[0]);
      const other = downs.filter(a => a[1] !== mode);
      return [ups.length ? 'put back ' + ups.map(a => `${$(a[1])} (${mon(a[0])})`).join(' and ') : '',
        downs.length ? `took ${$(mode)} a month in ${count[mode]} of the months shown` : '',
        other.length ? 'also took ' + other.map(a => `${$(a[1])} (${mon(a[0])})`).join(' and ') : ''].filter(Boolean).join('; ');
    };
    arTable = `<p>Every month the state publishes, for each county, the sales tax its businesses sent in, the rebates paid back out of it, and audit changes, by industry. We added up the county sales tax reports for ${esc(R.period)}. In 2025, rebates took <b>${$(tot.r)}</b> out of <b>${$(tot.g)}</b> in county sales and use tax, about ${(100 * -tot.r / tot.g).toFixed(1)}%. City taxes aren’t counted here.</p>
${big.length ? `<h3>The biggest single take-backs (one industry, one month, $250,000 or more)</h3><ul style="padding-left:20px">${big.map(b => `<li><b>${esc(b.c.name)}</b>: ${$(b.amt)} ${b.kind} in ${mon(b.ym)}, under “${esc(b.naics)}”</li>`).join('')}</ul><p class="src" style="max-width:none">“NAICS with less than 3 businesses” means the state groups the industry with others so no single business can be picked out.</p>` : ''}
${inst.length ? `<h3>Where the state spread a take-back out</h3><p class="src" style="max-width:none">The reports show a payment plan as an “other adjustment” that puts money back, then the same amount taken each month.</p><ul style="padding-left:20px">${inst.map(c => `<li><b>${esc(c.name)}</b>: ${esc(plan(c))}</li>`).join('')}</ul>` : ''}
<h3>Every county, 2025</h3>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>County</th><th class="num">Sales and use tax before rebates</th><th class="num">Rebates</th><th class="num">Share</th></tr></thead><tbody>
${rows.map(c => `<tr><td>${esc(c.name)}</td><td class="num">${$(c.y2025.gross)}</td><td class="num">${$(c.y2025.reb)}</td><td class="num">${(100 * c.share).toFixed(1)}%</td></tr>`).join('')}</tbody></table></div>
<p class="src" style="max-width:none">Source: <a href="https://dfa-localtaxes.ark.org/" rel="noopener">Arkansas DFA, Local Distribution by NAICS</a>, one report per county per month. ${R.missing ? esc(R.missing) : ''}</p>`;
  }

  const order = Object.entries(S.states).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const stateTable = `<div style="overflow-x:auto;max-width:100%"><table style="border-collapse:collapse;width:100%;font-size:14.5px"><thead><tr><th style="${td};text-align:left">State</th><th style="${td};text-align:left">Warning first</th><th style="${td};text-align:left">Spread out</th><th style="${td};text-align:left">State shares the cost</th><th style="${td};text-align:left">Local officials can see who</th><th style="${td};text-align:left">Limit taken at the register</th></tr></thead><tbody>
${order.map(([k, s]) => `<tr id="${esc(k.toLowerCase())}"><td style="${td}"><b>${esc(s.name)}</b><br><span class="src">${(s.src || []).map(x => `<a href="${esc(x.url)}" rel="noopener">${esc(x.label)}</a>`).join('<br>')}</span></td><td style="${td}">${cell(s.notice)}</td><td style="${td}">${cell(s.spread)}</td><td style="${td}">${cell(s.share)}</td><td style="${td}">${cell(s.access)}</td><td style="${td}">${cell(s.cap)}</td></tr>`).join('')}
</tbody></table></div>
<p class="src" style="max-width:none">${esc((S.none || {}).text || '')} “None found” means we looked in the state’s law and didn’t find it, not that it can’t exist in practice.</p>`;

  const body = `<header class="page"><div class="eyebrow">County Commons · research</div>
<h1>When a business gets its sales tax back, your county pays</h1>
<div class="src" style="font-size:16px;max-width:64ch">When a state refunds sales tax to a business, or pays a rebate, the local share usually comes out of the county’s or city’s next monthly payment. Some states warn local governments first, spread big ones out, or let local officials see who claimed it. Many don’t. Here is one county’s case, every Arkansas county’s numbers, and how the states compare.</div></header>
<section><h2>The case that started this</h2>${clarkBox}</section>
<section><h2>Arkansas, county by county</h2>${arTable}</section>
<section><h2>How the states compare</h2>${stateTable}</section>
<section><p>The $2,500 limit is one of many ways Arkansas law lowers sales tax. <a href="/us/research/arkansas-sales-tax-breaks">Every Arkansas sales tax break, and who can use it →</a></p></section>
<section><h2>Want it changed?</h2><p>Opinions live in petitions, with a name on them. <a href="${PETITION}">A petition to Arkansas lawmakers</a> asks for a warning first, 12 months to repay, a state share of the cost, and the $2,500 limit taken when big buyers pay instead of claimed back later. <a href="${SHARED}">The same ask is open in every state where it applies</a>, each written for that state’s own law: it asks only for the protections that state doesn’t have yet. New Mexico has no copy because it already does nearly all of it.</p></section>
<section><p class="src" style="max-width:none">Researched December 2026 from state laws and the Arkansas Department of Finance and Administration’s monthly reports. Some law copies are current only to early 2024. Know a state rule we missed? <a href="/us/feedback?kind=add&amp;from=%2Fus%2Fresearch%2Fsales-tax-clawbacks">Tell us</a>.</p></section>`;
  return nv.page({ title: 'When a business gets its sales tax back, your county pays · County Commons', description: 'How sales tax refunds and rebates come out of county and city budgets: Clark County’s $1.35 million rebate, every Arkansas county’s rebates from state reports, and how each state protects local budgets.', canonical: 'https://countycommons.us/us/research/sales-tax-clawbacks', body });
}

module.exports = { page };
