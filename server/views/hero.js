// The front door's short film: six scenes, about 42 seconds, that walk one
// real county (Clark County, Arkansas — the deepest-built example) from its
// budget total to a transparency box turning green. Pure CSS animation: no
// video file, no script, fast on old phones. A CSS-only pause button meets
// WCAG 2.2.2, and anyone with reduced motion set sees a still storyboard.
// Numbers are read live from the data; scenes 4 and 5 show how the loop
// works and are marked "example" because no request has been answered yet.
const { esc } = require('../lib/corpus');

const $ = (n) => '$' + Math.round(n).toLocaleString('en-US');
const SCENE = 7; // seconds per scene
const N = 6;     // scenes

function example() {
  let total = 0, funds = [], sheriff = null, doc = 'the adopted budget ordinance';
  try {
    const b = require('../../data/corpus/budget-2026.json');
    total = b.meta.grand_total;
    funds = b.nodes.filter(x => !x.parent).sort((a, b) => b.amount - a.amount).slice(0, 5);
    sheriff = b.nodes.find(x => x.id === 'gf-sheriff');
    const d = (require('../../data/corpus/documents.json').documents || []).find(x => x.id === b.meta.document);
    if (d) doc = d.title.replace(/\s+—.*$/, '');
  } catch (e) { /* the film still plays with the meter scenes */ }
  let cells = [], n = { yes: 0, partly: 0, no: 0 };
  try {
    const nv = require('./national'); const T = require('../lib/transparency');
    const c = nv.countyRec('ar', 'clark'); const it = T.get(c).items;
    cells = T.ITEMS.map(([k, label]) => ({ k, label, v: it[k] ? it[k].v : null }));
    for (const x of cells) if (n[x.v] !== undefined) n[x.v]++;
  } catch (e) { /* none */ }
  return { total, funds, sheriff, doc, cells, n };
}

function heroFilm() {
  const x = example();
  const max = x.funds.length ? x.funds[0].amount : 1;
  const D = (i, extra = 0) => `animation-delay:${(i * SCENE + extra).toFixed(2)}s`;
  const COL = { yes: 'var(--sourced)', partly: 'var(--partial)', no: 'var(--dead)' };
  const cell = (c, j) => `<i class="cc-cell" style="${c.v ? `background:${COL[c.v]};${c.v === 'no' ? 'opacity:.35' : c.v === 'partly' ? 'opacity:.65' : ''}` : 'border:1px dashed var(--rule)'};${D(2, 0.4 + j * 0.07)}" title="${esc(c.label)}"></i>`;
  const scenes = [
    // 1. What we agree on.
    ['Four things most of us agree on, whatever our politics.',
      `<div class="cc-win"><ul class="cc-steps cc-checks"><li style="${D(0, 0.4)}"><b>Clean water:</b> every test result and violation online</li><li style="${D(0, 1.1)}"><b>Every county dollar</b> posted online, every month</li><li style="${D(0, 1.8)}"><b>Grants</b> shown start to finish</li><li style="${D(0, 2.5)}"><b>The facts</b> before any data center vote</li></ul>
       <p class="cc-small" style="${D(0, 3.4)}">Four petitions to your own county’s officials.</p></div>`],
    // 2. Sign all four in a minute.
    ['Sign all four for your county. It takes a minute.',
      `<div class="cc-win"><div class="cc-row"><span>Your name</span><b>Maria Gonzalez</b></div>
       <div class="cc-row" style="margin-top:6px"><span>Your town</span><b>Arkadelphia</b></div>
       <div class="cc-row cc-hl" style="margin-top:6px;${D(1, 1.2)}"><span>☑ Show my name on the petition</span></div>
       <div class="cc-doc" style="margin-top:8px;${D(1, 2.2)}"><b>Sign all four →</b></div>
       <div class="cc-ok" style="${D(1, 3.2)}">✓ You’re signer #48</div></div>`],
    // 3. See your name, watch the names add up.
    ['See your name on it, and watch the names add up.',
      `<div class="cc-win"><b style="font-size:13px">Signed by</b><ul class="cc-steps cc-names"><li style="${D(2, 0.4)}">Maria G., Arkadelphia</li><li style="${D(2, 1.1)}">James T., Gurdon</li><li style="${D(2, 1.8)}">Ana R., Amity</li><li style="${D(2, 2.5)}">Lee W., Arkadelphia</li></ul>
       <div class="cc-goal"><b style="${D(2, 0.6)}"></b></div><span class="cc-small">48 signed · next milestone 50 · example names</span></div>`],
    // 4. Print the count, hand it in.
    ['Print the count any time. Hand it in.',
      `<div class="cc-win"><div class="cc-doc"><span>PETITION · Clark County, Arkansas · as of today</span><br><b>Post every water system’s test results online</b><br><span>48 residents have signed · Reference CC-AR-05019-WATER</span></div>
       <div class="cc-arrow" style="${D(3, 1.4)}">↓ print it, sign the cover letter</div>
       <div class="cc-row" style="${D(3, 2.2)}"><span>Hand it to the Quorum Court</span><b>date-stamped ✓</b></div>
       <p class="cc-small" style="${D(3, 3.2)}">Every copy carries the same reference, so officials file them together. Print it again as more people sign.</p></div>`],
    // 5. Write your own.
    ['Something else to change? Write your own.',
      `<div class="cc-win"><ul class="cc-steps cc-chips"><li style="${D(4, 0.3)}">Letter</li><li style="${D(4, 0.8)}">Public comment</li><li style="${D(4, 1.3)}">Draft resolution</li><li style="${D(4, 1.8)}">Records request</li><li style="${D(4, 2.3)}">Petition</li></ul>
       <p class="cc-small" style="${D(4, 3)}">Print it, save it, email it, or post it so neighbors can sign on. Step-by-step instructions for how change happens.</p></div>`],
    // 6. Every county.
    ['Every county in the United States. Start with yours.',
      `<div class="cc-win" style="text-align:center"><div class="cc-big">3,144</div><div class="cc-small" style="margin-bottom:10px">counties · petitions, paperwork, budgets and records</div><div class="cc-search">Your county… <b>↓</b></div></div>`]
  ];
  const css = `<style>
.cc-film{border:1.5px solid var(--ink);background:var(--card);padding:16px 16px 10px;margin:16px 0 6px}
.cc-scene h3{font-family:var(--sans);text-transform:none;letter-spacing:0;font-size:clamp(19px,4vw,25px);line-height:1.25;margin:0 0 12px;font-weight:600;color:var(--ink)}
.cc-win{border:1px solid var(--rule);background:var(--paper);padding:12px;font-size:14px}
.cc-bar{display:grid;grid-template-columns:minmax(90px,30%) 1fr auto;gap:8px;align-items:center;margin:5px 0}
.cc-bar span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cc-bar b{display:block;height:14px;background:var(--accent);transform-origin:left}.cc-bar em{font-style:normal;font-family:var(--mono);font-size:12.5px}
.cc-row{display:flex;justify-content:space-between;gap:10px;padding:6px 8px;border:1px solid var(--rule);background:var(--card)}.cc-row b{font-family:var(--mono)}
.cc-hl{outline:2px solid var(--accent)}
.cc-arrow{font-family:var(--mono);font-size:12.5px;color:var(--accent);margin:6px 8px}
.cc-doc{border:1.5px solid var(--accent);background:var(--card);padding:8px 10px}.cc-doc span{font-size:12.5px;color:var(--ink-soft)}
.cc-ok{margin-top:8px;color:var(--sourced);font-weight:600}
.cc-meter{display:grid;grid-template-columns:repeat(15,1fr);gap:3px;max-width:420px}
.cc-cell{display:block;height:16px;min-width:12px}
.cc-key{margin:10px 0 2px}.cc-small{font-size:12.5px;color:var(--ink-soft);margin:2px 0 0}
.cc-goal{height:10px;border:1px solid var(--ink);margin:8px 0 2px;max-width:280px}.cc-goal b{display:block;height:100%;width:72%;background:var(--accent)}
.cc-steps{margin:0;padding-left:20px;line-height:1.7}.cc-checks{list-style:none;padding:0}.cc-checks li::before{content:"✓ ";color:var(--sourced);font-weight:700}.cc-names{list-style:none;padding:0;margin:4px 0 8px}.cc-chips{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:6px}.cc-chips li{border:1.5px solid var(--ink);background:var(--card);padding:4px 10px;font-weight:600}
.cc-flip{display:inline-flex;gap:6px;align-items:center}.cc-flip .cc-cell{width:28px}
.cc-big{font-family:var(--mono);font-size:44px;font-weight:700;line-height:1}
.cc-search{display:inline-block;border:1.5px solid var(--ink);background:var(--card);padding:8px 14px;color:var(--ink-soft)}
.cc-scene{margin:0 0 18px}.cc-ctl,.cc-prog,.cc-pause{display:none}
@media (prefers-reduced-motion:no-preference){
 .cc-stage{position:relative;min-height:330px}
 .cc-scene{position:absolute;inset:0;margin:0;opacity:0;animation:ccScene ${N * SCENE}s infinite}
 .cc-scene .cc-bar b{animation:ccGrow ${N * SCENE}s infinite both}
 .cc-hl,.cc-arrow,.cc-doc,.cc-ok,.cc-cell,.cc-key,.cc-small,.cc-steps li,.cc-green{animation:ccPop ${N * SCENE}s infinite both}
 .cc-goal b{animation:ccFill ${N * SCENE}s infinite both}
 .cc-green{position:relative;margin-left:-34px}
 .cc-ctl{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:8px}
 .cc-prog{display:block;flex:1;height:3px;background:var(--rule)}.cc-prog b{display:block;height:100%;background:var(--ink);transform-origin:left;animation:ccProg ${N * SCENE}s linear infinite}
 .cc-pause{display:block;position:absolute;opacity:0;width:1px;height:1px}
 .cc-pbtn{font-family:var(--mono);font-size:13px;font-weight:600;border:1.5px solid var(--ink);padding:4px 10px;cursor:pointer;background:var(--card);color:var(--ink)}
 .cc-pause:focus-visible~.cc-film .cc-pbtn{outline:3px solid var(--accent);outline-offset:2px}
 .cc-pause:checked~.cc-film .cc-p1,.cc-pause:not(:checked)~.cc-film .cc-p2{display:none}
 .cc-pause:checked~.cc-film *{animation-play-state:paused!important}
}
@media (max-width:520px){.cc-stage{min-height:400px!important}.cc-meter{grid-template-columns:repeat(10,1fr)}}
@keyframes ccScene{0%{opacity:0;transform:translateY(6px)}1.6%{opacity:1;transform:none}15.2%{opacity:1}16.4%{opacity:0}100%{opacity:0}}
@keyframes ccGrow{0%{transform:scaleX(0)}5%{transform:scaleX(1)}100%{transform:scaleX(1)}}
@keyframes ccPop{0%{opacity:0}1%{opacity:1}100%{opacity:1}}
@keyframes ccFill{0%{width:0}8%{width:72%}100%{width:72%}}
@keyframes ccProg{0%{transform:scaleX(0)}100%{transform:scaleX(1)}}
</style>`;
  return `${css}
<input type="checkbox" id="cc-pause" class="cc-pause" aria-label="Pause the short film">
<p class="src" style="margin:20px 0 0;max-width:none">How it works, in 40 seconds (example names and numbers):</p>
<div class="cc-film" aria-label="How County Commons works, in six steps">
<div class="cc-stage">
${scenes.map(([h, vis], i) => `<div class="cc-scene" style="animation-delay:${i * SCENE}s"><div class="eyebrow" style="margin:0 0 4px">${i + 1} of ${N}</div><h3>${h}</h3><div aria-hidden="true">${vis}</div></div>`).join('\n')}
</div>
<div class="cc-ctl"><span class="cc-prog" aria-hidden="true"><b></b></span><label for="cc-pause" class="cc-pbtn"><span class="cc-p1">❚❚ Pause</span><span class="cc-p2">▶ Play</span></label></div>
</div>`;
}

// Three ways in: research, make a change, help build. Network-wide links only.
function doCards() {
  const door = (href, h, p, links) => `<div class="cc-door"><a href="${href}" class="cc-dh">${h} →</a><p>${p}</p><p class="cc-dl">${links.map(([u, t]) => `<a href="${u}">${t}</a>`).join(' · ')}</p></div>`;
  return `<style>.cc-doors{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin:14px 0 0}.cc-door{border:2px solid var(--ink);background:var(--card);padding:14px 16px}.cc-dh{display:block;font-size:20px;font-weight:700;color:var(--ink);text-decoration:none;margin-bottom:4px}.cc-door p{margin:0 0 6px;font-size:14.5px;line-height:1.4;color:var(--ink-soft)}.cc-door .cc-dl{font-size:14px;margin:0}</style>
<div class="cc-doors" role="navigation" aria-label="Three ways in">
${door('/us/research', 'Look things up', 'Budgets, audits, water, the jail and more for any county, every number linked to its source.', [['/us/tour', 'Tour'], ['/us/transparency', 'The standard'], ['/us/research#compare', 'Compare']])}
${door('/us/act', 'Make a change', 'Sign a petition to your own county’s officials, or ask it to publish what’s missing.', [['/us/how', 'Step by step'], ['/us/common-ground', 'Common ground'], ['/us/term-limits', 'Term limits'], ['/us/petitions', 'Petitions']])}
${door('/us/build', 'Help build it', 'Correct a fact, send a document, suggest an idea, or bring a full site to your county.', [['/us/feedback?kind=correction&amp;from=/', 'Correct'], ['/us/feedback?kind=document&amp;from=/', 'Send a document'], ['/us/building', 'What’s new']])}
</div>`;
}

module.exports = { heroFilm, doCards };

// Common ground, on the front door: the asks people of every party can sign.
function commonStrip() {
  let total = 0, names = [];
  try { const P = require('../priorities'); const T = require('../lib/common').THEMES; names = T.map(t => t.name); for (const t of T) total += P.campaignRollup(t.camp).total; } catch (e) { /* none */ }
  return `<div style="border:2px solid var(--ink);background:var(--card);padding:14px 16px;margin:24px 0 0">
  <div class="eyebrow" style="margin:0 0 4px">Common ground</div>
  <h2 style="margin:0 0 6px;font-size:22px;line-height:1.2">What we can agree on, county by county</h2>
  <p style="margin:0 0 8px;font-size:15.5px">${names.map(n => `<b>${esc(n)}</b>`).join(' · ')}. Four petitions people of every party can sign, each counted in your own county and delivered to your own officials. ${total ? `<b>${total.toLocaleString('en-US')}</b> signatures so far.` : ''}</p>
  <a href="/us/common-ground" style="display:inline-block;font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);text-decoration:none">Add your voice →</a>
</div>`;
}
module.exports.commonStrip = commonStrip;

// The first thing to do: pick your county and sign all four common ground asks.
function signBox() {
  const nv = require('./national');
  const f = 'font-size:16px;padding:10px;box-sizing:border-box;border:1.5px solid var(--ink);background:var(--card);color:var(--ink)';
  return `<form method="get" action="/us/go" style="border:2.5px solid var(--ink);background:var(--card);padding:16px 18px;margin:16px 0 0">
<input type="hidden" name="to" value="cg">
<div style="font-size:21px;font-weight:700;margin:0 0 4px">Sign all four for your county</div>
<p style="margin:0 0 10px;font-size:15px;color:var(--ink-soft)">Clean water · every county dollar online · grants shown start to finish · the facts before any data center vote. Counted in your county, delivered to your own officials.</p>
<div style="display:flex;gap:8px;flex-wrap:wrap">
<select name="st" required aria-label="State" style="${f}"><option value="">Your state…</option>${nv.stateList().map(s => `<option value="${esc(s.st.toLowerCase())}">${esc(s.name)}</option>`).join('')}</select>
<input name="county" required maxlength="60" placeholder="Your county, like “Pulaski”" aria-label="County" style="${f};flex:1;min-width:170px">
<button type="submit" style="font-family:var(--mono);font-size:16px;font-weight:600;padding:10px 20px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Go →</button>
</div></form>`;
}
module.exports.signBox = signBox;
