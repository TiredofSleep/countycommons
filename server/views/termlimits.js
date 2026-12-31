// The national ask: term limits for Congress. One form, two petitions:
//  1. to the signer's U.S. Representative and Senators: propose a term-limits
//     amendment (Article V's first route), and
//  2. to the signer's state legislature: apply for a convention limited to
//     congressional term limits (Article V's second route) — skipped where the
//     legislature has already applied.
// The petitions are the founder's opinion, attributed. Everything around them
// is fact with a source (config/term-limits.json). Signers are counted by the
// county they give, so every state and county sees its own count.
const fs = require('fs');
const path = require('path');
const { esc } = require('../lib/corpus');
const F = path.join(__dirname, '..', '..', 'config', 'term-limits.json');

let C = { m: 0, d: null };
function cfg() {
  try { const m = fs.statSync(F).mtimeMs; if (m !== C.m) C = { m, d: JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch (e) { return null; }
  return C.d;
}
const num = (n) => Number(n || 0).toLocaleString('en-US');
const fact = (k) => (cfg().facts || []).find(f => f.key === k) || null;
const src = (f) => f && f.url ? ` <a class="soft" href="${esc(f.url)}" rel="noopener" style="font-size:13px">(${esc(f.label)})</a>${f.also ? ` <a class="soft" href="${esc(f.also.url)}" rel="noopener" style="font-size:13px">(${esc(f.also.label)})</a>` : ''}` : '';
const say = (k) => { const f = fact(k); return f ? `${esc(f.text)}${src(f)}` : ''; };

const NAT_ID = 'congress-term-limits';
const stId = (st) => 'term-limits-convention-' + String(st).toLowerCase();
const stateOf = (site) => { const m = /^\/us\/([a-z]{2})\//.exec(String(site || '')); return m ? m[1].toUpperCase() : null; };

// Has this state's legislature already applied for a term-limits convention?
const applied = (st) => { if ((cfg().no_legislature || []).includes(String(st).toUpperCase())) return { year: 'n/a', measure: 'no state legislature', none: true }; const s = (cfg().states || {})[String(st).toUpperCase()]; return s && s.term_limits_app && !s.rescinded ? s.term_limits_app : null; };

// The two petitions, created on the first signature (never by a page view).
function ensureNational() {
  const P = require('../priorities'); const k = cfg().congress;
  if (!P.get(NAT_ID)) P.bulkPropose([{ id: NAT_ID, tenant: 'us', level: 'national', state: null, by: k.by, campaign: 'term-limits-congress', to: k.to, title: k.title, why: k.why, goal: k.goal, src: k.src }]);
  return P.get(NAT_ID);
}
function ensureState(st, stateName) {
  const P = require('../priorities'); const k = cfg().state; const id = stId(st);
  const fill = (t) => String(t).replace(/\{state\}/g, stateName);
  if (!P.get(id)) P.bulkPropose([{ id, tenant: 'us', level: 'state', state: stateName, by: k.by, campaign: 'term-limits-convention', to: fill(k.to), title: fill(k.title), why: fill(k.why), goal: k.goal, src: k.src }]);
  return P.get(id);
}

// Every signature on the national petition, by state (from the county they gave).
function byState() {
  const P = require('../priorities'); const p = P.get(NAT_ID); const out = {};
  for (const s of Object.values((p && p.supporters) || {})) { const st = stateOf(s.site); if (st) out[st] = (out[st] || 0) + 1; }
  return out;
}
function stateCount(st) { const p = require('../priorities').get(stId(st)); return p ? Object.keys(p.supporters || {}).length : 0; }

const btn = 'font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;display:inline-block;background:var(--card)';
const link = 'https://countycommons.us/us/term-limits';

// The landing page. o: { signed, rank, st, error, mine }
function page(nv, o) {
  o = o || {};
  const k = cfg(); const P = require('../priorities'); const M = require('../lib/milestone');
  const nat = P.getPublic(NAT_ID); const n = nat ? nat.support : 0;
  const by = byState(); const states = Object.keys(by).length;
  const N = nv.stateList();
  const f = 'font-size:16px;padding:8px;width:100%;box-sizing:border-box';
  const err = { name: 'Please add your name — like signing a paper petition.', town: 'Please add your town.', junk: 'That didn’t look like a real signature.', county: 'We couldn’t find that county. Check the state and the spelling, like “Pulaski”.' }[o.error] || '';
  const sName = o.st ? nv.stateName(o.st) : '';
  const done = o.st && applied(o.st);
  const fm = /^\/us\/([a-z]{2})\/([a-z0-9-]+)$/.exec(o.from || ''); const cName = fm ? nv.countyName(fm[1], fm[2]) : null;
  const county = cName ? cName.replace(/,.*$/, '') : '';
  const home = cName ? `<div style="border:2px solid var(--ink);background:var(--card);padding:12px 14px;margin:10px 0 0"><b style="font-size:18px">Now the part that changes things: ${esc(county)}</b>
<p style="margin:4px 0 8px">Congress is far away. Most of what you can actually change starts with your county: its budget, its jail, its records, and meetings you can walk into. Four asks most people in ${esc(county)} agree on take one more minute.</p>
<a href="${esc(o.from)}/common-ground" style="${btn};background:var(--ink);color:var(--paper);font-size:16px;padding:11px 18px">Sign the four asks for ${esc(county)} →</a> <a href="${esc(o.from)}" style="${btn}">See where ${esc(county)}’s money goes</a></div>` : '';
  const thanks = o.signed ? `<div id="thanks" class="issue" style="display:block;border-left:3px solid var(--sourced)"><b style="font-size:18px">✓ Thank you.${o.rank ? ` You’re signer #${num(o.rank)}.` : ''}</b>${require('./local').saidBox(o.local, county || 'your county')}${home}
<p class="src" style="max-width:none;margin:10px 0 0">You asked your members of Congress for a term-limits amendment${o.st ? (done && done.none ? `. ${esc(sName)} has no state legislature, so there’s no state ask` : done ? `. ${esc(sName)}’s legislature already applied for a term-limits convention (${esc(done.year)}${done.measure ? ', ' + esc(done.measure) : ''}), so your state ask is already done` : ` and the ${esc(sName)} Legislature for a convention application`) : ''}. The count only matters if it grows: send it to three people.</p>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link + '?via=fb')}" rel="noopener" style="${btn};background:var(--ink);color:var(--paper)">Share on Facebook</a><a href="sms:?&body=${encodeURIComponent('Term limits for Congress: most of us agree, and it takes a minute to sign. ' + link + '?via=text')}" style="${btn}">Text it</a><a href="/us/term-limits/post" style="${btn}">Get the image to post</a>${o.st ? `<a href="/us/term-limits/print?st=${esc(o.st.toLowerCase())}" style="${btn}">Print ${esc(sName)}’s count</a>` : ''}</div></div>` : '';
  const form = `<form id="sign" method="post" action="/us/term-limits/sign" style="display:grid;gap:8px;max-width:540px;border:2px solid var(--ink);background:var(--card);padding:14px 16px">
  <b style="font-size:19px">Sign for term limits</b>
  ${err ? `<p class="src" style="color:var(--dead);margin:0">${esc(err)}</p>` : ''}
  <label><b>Your name</b><input name="name" required maxlength="60" autocomplete="name" style="${f}"></label>
  <label><b>Your town</b><input name="town" required maxlength="60" autocomplete="address-level2" style="${f}"></label>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
  <label><b>State</b><select name="st" required style="${f}"><option value="">State…</option>${N.map(s => `<option value="${esc(s.st.toLowerCase())}"${o.st === s.st ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
  <label><b>County</b><input name="county" required maxlength="60" placeholder="Like “Pulaski”" style="${f}"></label></div>
  <label>Email <span class="soft">(optional — to hear when it’s delivered and answered)</span><input name="email" type="email" maxlength="120" style="${f}"></label>
  ${require('./local').fields(f + ';display:block', 'the county you typed above', false)}
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="state" value="1" checked style="margin-top:4px"> <span><b>Also ask my state legislature</b> to apply for a convention limited to congressional term limits. <span class="soft">(If your state already applied, you’re counted for Congress only.)</span></span></label>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="deliver" value="1" style="margin-top:4px"> <span>Put my name and town on the copies delivered to officials. <span class="soft">(Unchecked: counted by town only.)</span></span></label>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="show" value="1" style="margin-top:4px"> <span><b>Show my name on the petition</b>, as first name, last initial and town (like “Maria G., Arkadelphia”).</span></label>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
  <button type="submit" style="justify-self:start;font-family:var(--mono);font-size:16px;font-weight:600;padding:12px 22px;background:var(--ink);color:var(--paper);border:0">Sign</button>
  <p class="src" style="margin:0">Your email is never shown; your name only if you check the box.</p>
</form>`;
  // The table: every state, its count, where its legislature stands.
  const row = (s) => {
    const x = (k.states || {})[s.st] || {}; const a = applied(s.st);
    const status = a && a.none ? '<span class="soft">No state legislature</span>' : a ? `<b>Applied</b> for a term-limits convention, ${esc(a.year)}${a.url ? ` <a href="${esc(a.url)}" rel="noopener" class="soft">(${esc(a.measure || 'source')}${a.secondary ? ', secondary source' : ''})</a>` : ''}`
      : x.cos_app ? `Applied for a broader convention ${x.cos_app.no_term_limits ? '(its version leaves out term limits)' : 'that includes term limits'}, ${esc(x.cos_app.year)}${x.cos_app.url ? ` <a href="${esc(x.cos_app.url)}" rel="noopener" class="soft">(${esc(x.cos_app.measure || 'source')}${x.cos_app.secondary ? ', secondary source' : ''})</a>` : ''}`
      : '<span class="soft">No term-limits application found</span>';
    return `<tr><td><a href="/us/term-limits/print?st=${esc(s.st.toLowerCase())}">${esc(s.name)}</a></td><td style="text-align:right">${num(by[s.st] || 0)}</td><td style="font-size:13.5px">${status}${x.rescinded ? ` <span class="soft">(${esc(x.rescinded)})</span>` : ''}</td></tr>`;
  };
  const tlApps = N.filter(s => applied(s.st)).length;
  const body = `<style>.tl{margin:30px 0 0;padding-top:16px;border-top:2px solid var(--ink)}.tl h2{font-family:var(--sans);text-transform:none;letter-spacing:0;font-size:clamp(20px,3.8vw,25px);line-height:1.2;margin:2px 0 8px}.tl table{border-collapse:collapse;width:100%;font-size:15px}.tl td,.tl th{border-bottom:1px solid var(--rule);padding:5px 6px;text-align:left;vertical-align:top}.route{border:1.5px solid var(--ink);background:var(--card);padding:12px 14px;margin:10px 0}</style>
<header class="page"><div class="eyebrow">County Commons · one ask for the whole country</div>
<h1>Term limits for Congress</h1>
<div class="src" style="font-size:16px;max-width:64ch">${say('polling')} Changing it takes a constitutional amendment, and the Constitution gives two ways to propose one. This petition asks for both: your members of Congress, and your state legislature. After you sign, we’ll take you to the place where change is closest: your own county.</div>
${require('../lib/share').bar(link, 'Term limits for Congress: 87% of us agree. Sign once to ask your members of Congress and your state legislature:', { label: 'Share it', image: '/us/term-limits/post' })}
<div style="margin:12px 0 0">${M.block(n, k.congress.goal, `${states ? `Signers in ${num(states)} state${states === 1 ? '' : 's'}. ` : ''}Counted, not verified: one per browser.`)}</div>
</header>
${thanks}
${o.signed ? '' : form}
<section class="tl"><div class="eyebrow">Why it takes an amendment</div><h2>Arkansas tried it first</h2>
<p>${say('thornton')}</p></section>
<section class="tl"><div class="eyebrow">Two ways to propose an amendment</div><h2>Congress, or the states</h2>
<p>${say('article_v')}</p>
<div class="route"><b>1. Congress proposes it.</b><p style="margin:4px 0 0">${say('current_bills')}</p><p class="src" style="max-width:none;margin:4px 0 0">${say('house_vote_1995')}</p></div>
<div class="route"><b>2. The states ask for a convention.</b><p style="margin:4px 0 0">${say('states_so_far') || `${num(tlApps)} state legislatures have applied for a convention limited to congressional term limits; 34 are needed.`}</p><p class="src" style="max-width:none;margin:4px 0 0">${say('never_convention')} ${say('count_counting')}</p></div>
<p class="src" style="max-width:none">Either way, an amendment takes effect only when 38 states ratify it.</p></section>
<section class="tl"><div class="eyebrow">What’s debated</div><h2>What people disagree about</h2>
<ul style="margin:4px 0 0;padding-left:20px;line-height:1.55"><li>${say('debate_convention')}</li><li>${say('debate_effects')}</li></ul></section>
<section class="tl"><div class="eyebrow">The petitions</div><h2>What you’re signing</h2>
<div class="route"><b>${esc(k.congress.title)}</b><br><span class="soft">To: ${esc(k.congress.to)} · Reference ${esc(k.congress.ref)}</span><p style="margin:6px 0 0">${esc(k.congress.why)}</p></div>
<div class="route"><b>${esc(k.state.title.replace(/\{state\}/g, 'your state'))}</b><br><span class="soft">To: your state legislators · Reference CC-&lt;state&gt;-TERMLIMITS-CONV</span><p style="margin:6px 0 0">${esc(k.state.why.replace(/\{state\}/g, 'your state'))}</p></div>
<p class="src" style="max-width:none">Started by ${esc(k.congress.by)}. These petitions are the founder’s opinion; everything else on this page is fact with a source. County Commons doesn’t take sides on candidates or ballot measures.</p></section>
<section class="tl" id="states"><div class="eyebrow">Where the signatures are</div><h2>Every state: its count, and where its legislature stands</h2>
<p class="src" style="max-width:none">Pick your state to print its count for your members of Congress and your state legislators.</p>
<table><thead><tr><th>State</th><th style="text-align:right">Signed</th><th>State legislature</th></tr></thead><tbody>${N.map(row).join('')}</tbody></table>
<p class="src" style="max-width:none">Applications checked against ${(k.sources || []).map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(', ')}. ${(k.unverified || []).length ? 'Some states still being checked. ' : ''}<a href="/us/feedback?from=%2Fus%2Fterm-limits">Correct something →</a></p></section>
<section class="tl"><p><a href="/us/common-ground" style="font-weight:600">And in your own county: four things most of us agree on →</a></p></section>`;
  return nv.page({ title: 'Term limits for Congress: sign, and ask your state too · County Commons', description: 'One petition to your members of Congress for a term-limits amendment, and one to your state legislature for a convention limited to term limits. Counted state by state, with every fact sourced.', canonical: link, body });
}

// The count for one state, ready to print and hand in: for its members of
// Congress, and (unless it already applied) for its legislature.
function print(nv, st, qrSvg) {
  const k = cfg(); const P = require('../priorities'); const S = nv.stateName(st);
  const nat = P.get(NAT_ID); const all = nat ? Object.keys(nat.supporters || {}).length : 0;
  const mine = Object.values((nat && nat.supporters) || {}).filter(s => stateOf(s.site) === st);
  const stP = P.get(stId(st)); const stSigners = Object.values((stP && stP.supporters) || {});
  const shown = (list) => list.filter(x => x.show).sort((a, b) => String(b.at).localeCompare(String(a.at))).map(x => `${x.show}${x.town ? ', ' + x.town.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : ''}`);
  const a = applied(st); const sc = stateCount(st);
  const L = require('../lib/civiclaw').law(st);
  const legis = L && L.legislators ? L.legislators : { url: 'https://openstates.org/find_your_legislator/', label: 'Open States: find your state legislators' };
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const qr = qrSvg ? `<div style="width:1.1in;height:1.1in;flex:none">${qrSvg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>` : '';
  const foot = (ref) => `<div style="display:flex;gap:14px;align-items:center;border-top:1px solid #999;margin-top:12px;padding-top:10px;font-size:13px;line-height:1.4">${qr}<div><b>Reference: ${esc(ref)}</b><br>Scan or visit to see the live count, by state, and every source: countycommons.us/us/term-limits<br>Signatures are counted, not verified: one per browser. Started by ${esc(k.congress.by)}. County Commons is independent and not a government website.</div></div>`;
  const nameList = (names) => names.length ?`<p style="margin:10px 0 2px"><b>Signers in ${esc(S)} who chose to show their name</b></p><ul style="list-style:none;padding:0;margin:0;columns:2 220px;font-size:13px">${names.slice(0, 400).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const sheet = (ref, to, title, why, count, extra, names) => `<div class="sheet" style="margin:0 0 18px">
<p style="margin:0;font-size:13px;letter-spacing:.06em;text-transform:uppercase">Petition · ${esc(S)} · as of ${today}</p>
<h2>${esc(title)}</h2><p><b>To:</b> ${esc(to)}</p><p>${esc(why)}</p>
<p style="font-size:18px"><b>${num(count)}</b> resident${count === 1 ? '' : 's'} of ${esc(S)} ${count === 1 ? 'has' : 'have'} signed as of ${today}${extra ? `, and <b>${num(extra)}</b> across the country` : ''}.</p>${nameList(names)}${foot(ref)}</div>`;
  const css = `<style>.sheet{border:1px solid var(--rule);background:var(--card);padding:22px 26px;max-width:720px;font-size:15px;line-height:1.5}.sheet h2{font-size:22px;margin:4px 0 8px;text-transform:none;letter-spacing:0;font-family:var(--sans)}
@media print{body *{visibility:hidden}.sheets,.sheets *{visibility:visible}.sheets{position:absolute;left:0;top:0}.sheet{border:0;padding:0;max-width:none;background:#fff;color:#000;break-after:page}}</style>`;
  const fill = (t) => String(t).replace(/\{state\}/g, S);
  const body = `${css}
<header class="page"><div class="eyebrow">${esc(S)} · print the current count</div>
<h1>Term limits for Congress: ${esc(S)}’s count</h1>
<div class="src" style="font-size:15px">Print any time and hand it in; the count updates as people sign. Only names signers chose to show are printed. <a href="/us/term-limits">← Back to the petition</a></div>
<form method="get" action="/us/term-limits/print" style="margin:10px 0 0;display:flex;gap:8px;flex-wrap:wrap"><select name="st" aria-label="State" style="font-size:16px;padding:8px">${nv.stateList().map(s => `<option value="${esc(s.st.toLowerCase())}"${s.st === st ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select><button type="submit" style="${btn}">Show</button></form></header>
<section><div class="sheets">
${sheet(k.congress.ref, `${S}’s U.S. Representatives and U.S. Senators`, k.congress.title, k.congress.why, mine.length, all, shown(mine))}
${a ? '' : sheet(`CC-${st}-TERMLIMITS-CONV`, fill(k.state.to), fill(k.state.title), fill(k.state.why), sc, 0, shown(stSigners))}
</div>
<p><button type="button" data-print hidden style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Print ${a ? 'this sheet' : 'both sheets'}</button></p>
${a && a.none ? `<p class="src" style="max-width:none">${esc(S)} has no state legislature, so there’s no state sheet.</p>` : a ? `<p class="src" style="max-width:none">${esc(S)}’s legislature already applied for a term-limits convention (${esc(a.year)}${a.measure ? ', ' + esc(a.measure) : ''}), so there’s no state sheet.</p>` : ''}
<h2 style="margin-top:18px">How to deliver it</h2>
<ol style="line-height:1.6;margin:6px 0 0">
<li>Print it. Each petition prints on its own page.</li>
<li><b>Congress:</b> find your U.S. Representative (<a href="https://www.house.gov/representatives/find-your-representative" rel="noopener">house.gov</a>) and your two Senators (<a href="https://www.senate.gov/senators/senators-contact.htm" rel="noopener">senate.gov</a>). Mail it or hand it in at a local district office, or bring it to a town hall. Ask them to answer in writing whether they will co-sponsor a term-limits amendment.</li>
${a ? '' : `<li><b>Your state legislature:</b> find your state representative and senator (<a href="${esc(legis.url)}" rel="noopener">${esc(legis.label || 'find yours')}</a>). Give it to them in person, by mail, or at the capitol, and ask them to sponsor or support an application.</li>`}
<li>Ask for a date stamp when you hand it in, and keep a copy. Print it again any time; every copy carries the same reference number, so offices can file them together.</li>
<li><a href="/us/feedback?kind=add">Tell us you delivered it</a>, and we’ll note it for everyone to see.</li></ol>
<p class="src" style="max-width:none;margin-top:12px">Want to write it in your own words? <a href="/us/act#write">Write your own letter to Congress or your state legislature →</a></p></section>`;
  return nv.page({ title: `Print the count: term limits for Congress, ${S} · County Commons`, description: `How many residents of ${S} have signed for congressional term limits, ready to print for ${S}'s members of Congress and state legislators.`, canonical: `${link}/print?st=${st.toLowerCase()}`, body });
}

// A 1080×1350 image to post (pipeline/post-image.js turns it into a PNG).
function postPage(qrSvg) {
  const k = cfg(); const n = (require('../priorities').getPublic(NAT_ID) || {}).support || 0;
  const pf = fact('polling');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Term limits post</title><meta name="robots" content="noindex">
<style>*{box-sizing:border-box}html,body{margin:0;background:#F2F5EE}
.post{width:1080px;height:1350px;background:#F2F5EE;color:#1E2A32;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;display:flex;flex-direction:column;border:14px solid #1E2A32}
.top{background:#1E2A32;color:#F2F5EE;padding:48px 60px 42px}.eb{font-family:Consolas,ui-monospace,monospace;font-size:24px;letter-spacing:.12em;text-transform:uppercase;opacity:.85}
h1{font-size:104px;line-height:.98;margin:16px 0 14px;font-weight:700;letter-spacing:-.01em}.sub{font-size:31px;line-height:1.3;opacity:.92;margin:0}
.rows{padding:22px 60px 0;flex:1}.row{padding:18px 0;border-bottom:2px solid #C9D6C4}.row:last-child{border-bottom:0}
.k{font-family:Consolas,ui-monospace,monospace;font-size:22px;letter-spacing:.1em;text-transform:uppercase;color:#23557A;font-weight:700}.a{font-size:33px;line-height:1.25;font-weight:600;margin:6px 0 0}
.foot{display:flex;gap:30px;align-items:center;background:#FAFBF7;border-top:4px solid #1E2A32;padding:26px 60px;flex:none}.qr{width:210px;height:210px;flex:none}.qr svg{width:100%;height:100%}
.cta{font-size:40px;font-weight:700;line-height:1.1}.url{font-family:Consolas,ui-monospace,monospace;font-size:26px;margin:10px 0 8px;color:#23557A;font-weight:700}.fine{font-size:17px;line-height:1.35;color:#4A5B64}
@media screen and (max-width:1060px){body{zoom:.5}}@page{size:letter;margin:.3in}@media print{body{zoom:.68}.noprint{display:none}}.noprint{font-family:system-ui,sans-serif;font-size:22px;padding:14px 0}</style></head><body><div class="post">
<div class="top"><div class="eb">One ask for the whole country</div><h1>Term limits for Congress</h1><p class="sub">${pf ? esc(pf.short || pf.text) : 'Most Americans, in both parties, favor term limits for Congress.'}</p></div>
<div class="rows">
<div class="row"><div class="k">Ask Congress</div><div class="a">Propose a constitutional amendment that limits how long members of Congress can serve.</div></div>
<div class="row"><div class="k">Why an amendment</div><div class="a">Arkansas voters set term limits in 1992. In 1995 the Supreme Court ruled a state can’t, so it takes the Constitution.</div></div>
<div class="row"><div class="k">Ask your state</div><div class="a">If Congress won’t, 34 state legislatures can make it call a convention. Ask yours to apply, limited to term limits.</div></div>
<div class="row"><div class="k">See the count</div><div class="a">${n ? `${num(n)} signed so far. ` : ''}Counted state by state. Print your state’s count and hand it in.</div></div></div>
<div class="foot"><div class="qr">${qrSvg}</div><div><div class="cta">Sign both. It takes a minute.</div><div class="url">countycommons.us/us/term-limits</div><div class="fine">Petition started by ${esc(k.congress.by)}, an independent, nonpartisan public-records project. Not a government website. Your name is shown only if you choose.</div></div></div>
</div><p class="noprint">Print it as a flyer with your browser’s Print command, or save the image to post it. <a href="/us/term-limits">Sign →</a></p></body></html>`;
}

// A short band for the front door and county pages.
function band(abs) {
  if (!cfg()) return '';
  const n = (require('../priorities').getPublic(NAT_ID) || {}).support || 0;
  const pf = fact('polling');
  return `<p class="src" style="max-width:none;margin:10px 0 0">Also, one national ask: <a href="${abs || ''}/us/term-limits" style="font-weight:600">term limits for Congress →</a>${pf ? ` <span class="soft">${esc(pf.short.replace(/:.*$/, '.'))}</span>` : ''}${n ? ` <span class="soft">${num(n)} signed.</span>` : ''}</p>`;
}

module.exports = { cfg, page, print, postPage, band, ensureNational, ensureState, applied, NAT_ID, stId };
