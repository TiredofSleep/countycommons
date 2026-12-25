// Places with no county government of their own, and places where one
// city-and-county government runs everything (config/no-county.json), with the
// cities and towns that govern inside them (data/national/towns.json, built by
// pipeline/towns.js).
const fs = require('fs');
const path = require('path');
const { esc } = require('./corpus');
const ROOT = path.join(__dirname, '..', '..');
const cache = {};
function read(rel) {
  const p = path.join(ROOT, rel); let m;
  try { m = fs.statSync(p).mtimeMs; } catch (e) { return {}; }
  if (!cache[rel] || cache[rel].m !== m) { try { cache[rel] = { m, d: JSON.parse(fs.readFileSync(p, 'utf8')) }; } catch (e) { return (cache[rel] || {}).d || {}; } }
  return cache[rel].d;
}
const cfg = () => read('config/no-county.json');

const none = (c) => (cfg().none || {})[c.geoid] || null;
const merged = (c) => (cfg().merged || {})[c.geoid] || null;
const gap = (c) => (cfg().gap || {})[c.geoid] || null;
// A small county government (jail, courthouse, deed records) that doesn’t make most local decisions.
const limited = (c) => (cfg().limited || []).includes(c.geoid) || (cfg().limited_states || []).includes(c.st);
const towns = (c) => (read('data/national/towns.json').counties || {})[c.geoid] || [];
const noneCount = () => Object.keys(cfg().none || {}).length;

// The body a petition goes to, where the usual state table doesn't fit.
function body(c) {
  const m = merged(c); if (m) return m.body || `the governing body of the ${m.name}`;
  const b = (cfg().bodies || {})[c.geoid]; if (b) return b;
  const s = (cfg().state_bodies || {})[c.st]; return s ? s.replace('{county}', c.name) : null;
}

const big = (x) => x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + ' billion' : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + ' million' : '$' + Math.round(x).toLocaleString('en-US');
const srcs = (list) => list.map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join('; ');
const kinds = (list) => { const n = (k) => list.filter(t => t.kind === k).length; const p = (x, one, many) => x ? `${x} ${x === 1 ? one : many}` : ''; const a = [p(n('city'), 'city', 'cities'), p(n('town'), 'town', 'towns'), p(n('borough'), 'borough', 'boroughs')].filter(Boolean); return a.length > 2 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join(' and '); };

// Near the top of the page: say it plainly, and who does the work instead.
function notice(c) {
  const m = merged(c);
  if (m) return `<section id="who-governs"><div class="issue" style="display:block;border-left:3px solid var(--accent)"><b>One government does the work of both city and county here: the ${esc(m.name)}${m.shared ? `, ${esc(m.shared)}` : ''}.</b> <span class="src">On this page, “county government” means that government.</span></div></section>`;
  const sm = (cfg().small_states || {})[c.st];
  const dt = sm && (sm.dates || {})[c.geoid], next = dt && dt.until >= new Date().toISOString().slice(0, 10) ? `<div class="issue" style="display:block;border-left:3px solid var(--accent)"><b>${esc(dt.text)}</b> <a href="${esc(dt.url)}" rel="noopener">${esc(dt.label)}</a></div>` : '';
  if (sm) return `<section id="who-governs">
<h2>${esc(sm.title.replace('{county}', c.name))}</h2>${next}
${sm.paras.map(p => `<p>${esc(p)}</p>`).join('\n')}
<p class="src" style="max-width:none">Sources: ${srcs(sm.src)}.</p>
</section>`;
  const n = none(c); if (!n) return '';
  const t = towns(c);
  return `<section id="who-governs">
<h2>${esc(c.name)} has no county government</h2>
<p>${esc(n.ended)} ${esc(n.who)}</p>
${t.length ? `<p><b>${esc(kinds(t))} govern${t.length === 1 ? 's' : ''} here.</b> <a href="#towns">See each one: its people, its money and its website ↓</a></p>` : ''}
<p class="src" style="max-width:none">Sources: ${srcs(n.src)}.</p>
</section>`;
}

function townList(c) {
  const t = towns(c); if (!t.length) return '';
  const T = read('data/national/towns.json');
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const est = t.some(x => x.est);
  const { score } = require('../views/town');
  const marks = new Map(t.map(x => [x, score(c, x)])), checked = t.filter(x => marks.get(x));
  const row = (x) => `<tr><td><a href="${base}/town/${esc(x.slug)}"><b>${esc(x.name)}</b></a> <span class="soft" style="font-size:12.5px">${esc(x.kind)}</span>${x.web ? ` · <a href="${esc(x.web)}" rel="noopener" style="font-size:12.5px">its website</a>` : ''}${x.walk ? `<br><a href="${esc(x.walk)}" style="font-size:12.5px">Walk its budget line by line →</a>` : ''}<br><a href="${base}/write?kind=petition&amp;to=city&amp;town=${encodeURIComponent(x.name)}" style="font-size:12.5px" aria-label="Start a petition to ${esc(x.name)}">Start a petition →</a></td><td class="num">${x.pop === null || x.pop === undefined ? '–' : x.pop.toLocaleString('en-US')}</td><td class="num">${x.spend ? big(x.spend) + (x.est ? '*' : '') : '–'}</td><td class="num">${x.spend !== undefined ? (x.debt ? big(x.debt) + (x.est ? '*' : '') : 'none') : '–'}</td>${checked.length ? `<td class="num">${marks.get(x) ? `${marks.get(x).yes} of 30${marks.get(x).done < 30 ? `<br><span class="soft" style="font-size:12px">${30 - marks.get(x).done} not checked</span>` : ''}` : '<span class="soft">not yet</span>'}</td>` : ''}</tr>`;
  const noweb = t.filter(x => !x.web).length;
  return `
<section id="towns">
<h2>The governments of ${esc(c.name)} <span class="sub">— ${esc(kinds(t))}, biggest first</span></h2>
<p>These are the governments that tax, spend and vote here. Open a name to see where its money comes from and goes, and what it puts online.${noweb ? ` We don’t have a working website for ${noweb === t.length ? 'any of them' : noweb} yet.` : ''}</p>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>Government</th><th class="num">People, ${T.pop_year}</th><th class="num">Spent, ${T.money_year}</th><th class="num">Owed, ${T.money_year}</th>${checked.length ? '<th class="num">Meter boxes met</th>' : ''}</tr></thead><tbody>${t.map(row).join('')}</tbody></table></div>
${meterTable(c, checked, t.length)}
<p class="src" style="max-width:none">Spending includes schools, utilities and hospitals where the city or town runs them, so compare with care.${est ? ' * The Census Bureau estimated most of these figures because the government didn’t report them.' : ''}${t.some(x => x.kind === 'borough') ? ' People in a borough are also counted in the town around it.' : ''} Sources: ${srcs(T.sources)}.</p>
</section>`;
}

// How the checked cities and towns compare, question by question. Only answered
// boxes count; a box we haven't checked never counts against anyone.
function meterTable(c, checked, all) {
  if (checked.length < 2) return '';
  const { get } = require('../views/town'), { ITEMS, LEVELS } = require('./transparency');
  const got = checked.map(t => get(c, t).items);
  const tally = ITEMS.map(([k, label, , lv]) => { const n = { yes: 0, partly: 0, no: 0 }; for (const g of got) if (g[k] && n[g[k].v] !== undefined) n[g[k].v]++; return { label, lv, ...n, blank: got.length - n.yes - n.partly - n.no }; });
  const cell = (x) => `<td class="num">${x || '<span class="soft">0</span>'}</td>`;
  return `<details id="compare-towns"><summary>How the ${checked.length}${checked.length < all ? ` checked so far` : ''} compare, question by question</summary>
<p>Each row says how many of them meet that box. “Not checked” never counts against anyone.</p>
<div style="overflow-x:auto;max-width:100%"><table class="plain"><thead><tr><th>What’s online</th><th class="num">Yes</th><th class="num">Partly</th><th class="num">No</th><th class="num">Not checked</th></tr></thead><tbody>${LEVELS.map(([lv, name]) => `<tr><td colspan="5" style="padding-top:10px"><b>${esc(name)}</b></td></tr>${tally.filter(x => x.lv === lv).map(x => `<tr><td>${esc(x.label)}</td>${cell(x.yes)}${cell(x.partly)}${cell(x.no)}${cell(x.blank)}</tr>`).join('')}`).join('')}</tbody></table></div>
<p class="src" style="max-width:none">Open a name in the list above to see each answer with its link. <a href="/us/transparency">How the meter works</a>.</p></details>`;
}

module.exports = { none, limited, merged, gap, towns, body, notice, townList, noneCount, kinds };
