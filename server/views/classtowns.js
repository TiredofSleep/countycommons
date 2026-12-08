// Towns without a government: places a state official, court or legislature
// dissolved or suspended, or that lost every officer, and what they left
// behind (config/class-towns.json, plus Hartman from county-notes). Facts only.
const fs = require('fs');
const path = require('path');
const { esc } = require('../lib/corpus');

function page(nv) {
  let D = { cases: [], laws: [] };
  try { D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'class-towns.json'), 'utf8')); } catch (e) { /* none */ }
  const N = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config', 'county-notes.json'), 'utf8'));
  const countyLink = (fips) => { const c = fips && nv.countyByGeoid(fips); return c ? `<a href="${esc(c.path)}">${esc(c.name)}</a>` : ''; };
  const h = N['08099'];
  const hart = h ? `<div class="issue" style="display:block;border-left:3px solid var(--dead)"><b>Hartman, Colorado (2026)</b> <span class="soft">· checked against the original documents</span><p style="margin:4px 0 0">${esc(h.paras[0])} ${esc(h.paras[3])}</p><p class="src" style="margin:4px 0 0"><a href="/us/co/prowers#from-the-record">The full Prowers County write-up, with page citations →</a></p></div>` : '';
  const card = (c) => `<div class="issue" style="display:block"><b>${esc(c.place)}, ${esc(c.state)}</b> <span class="soft">· ${esc(String(c.date || '').slice(0, 60))} · ${c.confidence === 'verified' ? 'confirmed from official sources' : 'partly confirmed'}</span>${c.county_fips && countyLink(c.county_fips) ? ` <span class="soft">· ${countyLink(c.county_fips)}</span>` : ''}
<p style="margin:4px 0 0"><b>How:</b> ${esc(c.mechanism)}</p><p style="margin:4px 0 0"><b>Left behind:</b> ${esc(c.left_behind)}</p><p style="margin:4px 0 0"><b>Now:</b> ${esc(c.status_now)}</p>
<p class="src" style="margin:4px 0 0">${(c.sources || []).map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(' · ')}</p></div>`;
  const body = `<header class="page"><div class="eyebrow">County Commons · research</div>
<h1>When a town stops working: what happens to its debts and its water</h1>
<div class="src" style="font-size:16px;max-width:64ch">Some towns lose their government: every officer resigns, no one can hold an election, or the state steps in. Some states let an official, a court or the legislature end the town. What the town owed, the water system people still drink from, and the state’s orders don’t disappear. Each state decides where they go. These are the cases we’ve found since 2010, with sources. Facts only; no private residents or staff are named.</div></header>
<section><h2>The case that started this</h2>${hart}</section>
${D.colorado ? `<section><h2>Colorado’s whole abandonment docket</h2><p class="src" style="max-width:none">${esc(D.colorado.note)} <a href="${esc(D.colorado.index.url)}" rel="noopener">${esc(D.colorado.index.label)}</a>.</p>
<table style="border-collapse:collapse;width:100%;font-size:15px"><tbody>${D.colorado.cases.map(x => `<tr><td style="border-bottom:1px solid var(--rule);padding:6px;vertical-align:top;white-space:nowrap">${esc(x.date)}</td><td style="border-bottom:1px solid var(--rule);padding:6px;vertical-align:top"><b>${countyLink(x.county_fips) ? esc(x.place.split(',')[0]) + ', ' + countyLink(x.county_fips) : esc(x.place)}</b><br>${esc(x.outcome)} <a class="soft" href="${esc(x.url)}" rel="noopener">(${esc(x.label)})</a></td></tr>`).join('')}</tbody></table></section>` : ''}
<section><h2>Other towns</h2>${D.cases.map(card).join('')}</section>
<section><h2>The laws, state by state</h2><p class="src" style="max-width:none">Where the obligations land differs. In Colorado, a town’s debts survive and the county collects for them, but the county isn’t liable for the water system’s debts. In North Carolina, the state commission can hand a dissolved town’s assets and debts to another government. In Kentucky, a 2022 law pays a dissolved city’s debts proportionally from what it has left, extinguishes the rest, and says the county is never liable.</p>
<ul style="padding-left:20px;line-height:1.5">${D.laws.map(l => `<li style="margin:0 0 8px"><b>${esc(nv.stateName(l.state))}:</b> ${esc(l.law)}. ${esc(l.what_it_does)} <a class="soft" href="${esc(l.url)}" rel="noopener">(source)</a></li>`).join('')}</ul></section>
<section><p class="src" style="max-width:none">Researched ${esc(D.checked || '')}. Partly confirmed cases rest partly on news reports or summaries; we list what’s open rather than guess. Know a town that belongs here, or a fact that’s changed? <a href="/us/feedback?kind=add&amp;from=%2Fus%2Fresearch%2Ftowns-without-government">Tell us →</a></p></section>`;
  return nv.page({ title: 'When a town stops working: debts, water systems and dissolved towns · County Commons', description: 'Towns dissolved or left without a government by state action since 2010, and what happened to their debts, water systems and state orders, with sources.', canonical: 'https://countycommons.us/us/research/towns-without-government', body });
}

module.exports = { page };
