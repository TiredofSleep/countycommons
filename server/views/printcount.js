// "Print the current count": anyone can print a petition's results at any time
// and hand them in — the petition, who it's to, how many have signed as of
// today, from which towns, a reference number and a QR code to the live page.
// No names: signers' names appear only on the organizer's delivery copy, and
// only for those who asked. Also the trail every petition page shows: sign,
// share, print the count, deliver, tell us.
const { esc } = require('../lib/corpus');

const CSS = `<style>.sheet{border:1px solid var(--rule);background:var(--card);padding:22px 26px;max-width:720px;font-size:15px;line-height:1.5}.sheet h2{font-size:22px;margin:4px 0 8px;text-transform:none;letter-spacing:0;font-family:var(--sans)}.sheet table{border-collapse:collapse;width:100%}.sheet td{border-bottom:1px solid #ccc;padding:3px 6px}
@media print{body *{visibility:hidden}.sheet,.sheet *{visibility:visible}.sheet{position:absolute;left:0;top:0;border:0;padding:0;max-width:none;background:#fff;color:#000}}</style>`;
const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const btn = 'display:inline-block;font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;background:var(--card)';
const qrBox = (svg) => svg ? `<div style="width:1.1in;height:1.1in;flex:none">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>` : '';

const DELIVER = (to) => `<ol style="line-height:1.6;margin:6px 0 0">
<li>Print this page (it prints on one or two sheets).</li>
<li>Hand it to ${esc(to)}, or to the clerk for them: at a public meeting during public comment, or at the clerk’s office. Ask for it to be date-stamped, and keep a copy.</li>
<li>Print it again any time; the count updates. Every copy carries the same reference number, so officials can file them together.</li>
<li><a href="/us/feedback?kind=add">Tell us you delivered it</a>, and we’ll note it on the petition for everyone to see.</li></ol>`;

// One petition's count sheet. meta: { to, place, ref, link, qr, back }
function single(p, meta) {
  const LOC = require('./local');
  const towns = (p.towns || []).filter(([, n]) => n >= 3);
  const body = `${CSS}
<header class="page"><div class="eyebrow">${esc(meta.place)} · print the current count</div>
<h1>${esc(p.title)}</h1>
<div class="src" style="font-size:15px">Print this any time and hand it in. Use your browser’s Print command; only the sheet prints. Only names signers chose to show are printed. <a href="${esc(meta.back)}">← Back to the petition</a></div></header>
<section>
<div class="sheet">
<p style="margin:0;font-size:13px;letter-spacing:.06em;text-transform:uppercase">Petition · ${esc(meta.place)} · as of ${today()}</p>
<h2>${esc(p.title)}</h2>
<p><b>To:</b> ${esc(meta.to)}</p>
<p style="white-space:pre-line">${esc(p.why)}</p>
<p style="font-size:18px"><b>${p.support.toLocaleString('en-US')}</b> ${p.support === 1 ? 'person has' : 'people have'} signed as of ${today()}${p.goal ? ` (goal: ${p.goal.toLocaleString('en-US')})` : ''}.</p>
${LOC.printed(p)}
${towns.length ? `<table><tbody>${towns.map(([t, n]) => `<tr><td>${esc(t)}</td><td style="text-align:right">${n}</td></tr>`).join('')}</tbody></table><p style="font-size:12.5px;margin-top:4px">Towns with fewer than 3 signers are counted in the total but not listed, so no one stands out.</p>` : ''}
${signers(LOC.narrow(p, meta.who), { print: true, limit: 400 })}
<div style="display:flex;gap:14px;align-items:center;border-top:1px solid #999;margin-top:12px;padding-top:10px;font-size:13px;line-height:1.4">${qrBox(meta.qr)}
<div><b>Reference: ${esc(meta.ref)}</b><br>Scan or visit to see the live count and every document about this petition: ${esc(meta.link.replace(/^https:\/\//, ''))}<br>${require('../lib/support').PRINT} Signatures are counted one per browser. Started by ${esc(p.by || 'a resident')}. County Commons is independent and not a government website.</div></div>
</div>
<p><button type="button" data-print hidden style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Print this sheet</button></p>
<h2 style="margin-top:18px">How to deliver it</h2>${DELIVER(meta.to)}
</section>`;
  return body;
}

// The four common ground petitions for one county, on one sheet.
function commonGround(c, nv, qrSvg) {
  const A = require('../lib/asks'), ST = require('../lib/stamp'), CG = require('../lib/common');
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const to = A.addressee(c).replace(/^the /, 'The ');
  const rows = CG.THEMES.map(t => { const camp = A.byId(t.camp); if (!camp) return ''; const k = ST.tally(c, t.camp);
    return `<tr><td style="vertical-align:top"><b>${esc(camp.title.replace(/\{county\}/g, c.name))}</b><br><span style="font-size:12.5px">Reference ${esc(ST.ref(c, t.camp))}${k.towns.length ? ' · ' + k.towns.map(([w, n]) => `${esc(w)} ${n}`).join(', ') : ''}</span></td><td style="text-align:right;vertical-align:top;font-size:18px"><b>${k.n.toLocaleString('en-US')}</b></td></tr>`; }).join('');
  const body = `${CSS}
<header class="page"><div class="eyebrow">${esc(c.name)} · print the current count</div>
<h1>Common ground in ${esc(c.name)}: the count so far</h1>
<div class="src" style="font-size:15px">All four petitions on one sheet. Print it any time and hand it in. Only counts are printed on this sheet. <a href="${base}/common-ground">← Back to sign all four</a></div></header>
<section>
<div class="sheet">
<p style="margin:0;font-size:13px;letter-spacing:.06em;text-transform:uppercase">Petitions · ${esc(c.name)}, ${esc(nv.stateName(c.st))} · as of ${today()}</p>
<h2>Four things residents of ${esc(c.name)} are asking for</h2>
<p><b>To:</b> ${esc(to)}</p>
<table><tbody><tr><td><b>Petition</b></td><td style="text-align:right"><b>Signed</b></td></tr>${rows}</tbody></table>
<p style="font-size:12.5px;margin-top:4px">${require('../lib/support').PRINT} Signatures are counted, not verified: one per browser. Towns with fewer than 3 signers are counted but not listed.</p>
<div style="display:flex;gap:14px;align-items:center;border-top:1px solid #999;margin-top:12px;padding-top:10px;font-size:13px;line-height:1.4">${qrBox(qrSvg)}
<div><b>See the live count, the full text of each petition, and the sources:</b><br>countycommons.us${esc(base)}/common-ground<br>Started by Brayden Sanders, founder of County Commons, an independent public-records project. Not a government website.</div></div>
</div>
<p><button type="button" data-print hidden style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Print this sheet</button></p>
<h2 style="margin-top:18px">How to deliver it</h2>${DELIVER(to)}
</section>`;
  return nv.page({ title: `Common ground in ${c.name}: print the current count · County Commons`, description: `The four common ground petitions to ${c.name}'s officials, with the count so far, on one printable sheet.`, canonical: `https://countycommons.us${base}/common-ground/print`, body });
}

// The trail every petition page shows: what to do next, in order.
// solutions: { href, count } — the petition's solutions repository, the way
// forward after signing.
function trail({ mine, share, print, to, write, how, solutions, official }) {
  const step = (n, done, h, inner) => `<li style="margin:0 0 10px"><b>${done ? '✓ ' : ''}${n}. ${h}</b>${inner ? `<br>${inner}` : ''}</li>`;
  const sol = solutions ? `${solutions.count ? `<a href="${esc(solutions.href)}" style="${btn}">See ${solutions.count.toLocaleString('en-US')} solution${solutions.count === 1 ? '' : 's'} →</a> ` : 'No solutions yet. '}<a href="${esc(solutions.href)}/new">Provide a solution</a> <span class="src">Detailed ways to get this done. Read them, approve the best, or post your own.</span>` : '';
  let n = 1;
  return `<section id="next"><h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans)">Where this goes next</h2>
<ol style="list-style:none;padding:0;margin:6px 0 0">
${step(n++, mine, mine ? 'You signed' : 'Sign it', mine ? '' : '<a href="#sign">Sign above</a> — it takes a minute.')}
${solutions ? step(n++, false, 'See solutions', sol) : ''}
${step(n++, false, 'Share it', share)}
${step(n++, false, 'Print the current count, any time', `<a href="${esc(print)}" style="${btn}">Print the count to hand in →</a> <span class="src">It updates as people sign. No names are printed.</span>`)}
${official ? step(n++, false, 'Take it further', official.packet
  ? `<a href="${esc(official.href)}" style="${btn}">Print the delivery packet →</a> <span class="src">One print with everything to hand in: a checklist, the count, a draft for the county to adopt, a letter asking a member to sponsor it, and a request for time on the agenda.</span>${official.sheet ? ` <a href="${esc(official.sheet)}">Or just a page for signatures in ink</a>.` : ''}`
  : `<a href="${esc(official.href)}" style="${btn}">Paperwork for ${esc(official.county)} →</a> <span class="src">A request for time on the meeting agenda, a formal letter with the count, and records requests, with where each one goes.</span>${official.sheet ? ` <a href="${esc(official.sheet)}">Print a page for signatures in ink →</a>` : ''}`) : ''}
${step(n++, false, 'Deliver it', `Hand it to ${esc(to)} at a public meeting or the clerk’s office, and ask for a date stamp.${how ? ` <br><span class="src">${how}</span>` : ""}${write ? ` Or <a href="${esc(write)}">write your own letter with the count printed in</a>.` : ''}`)}
${step(n++, false, 'Tell us', '<a href="/us/feedback?kind=add">Tell us you delivered it</a>, and it’s noted on the petition for everyone.')}
</ol></section>`;
}

// Signers who chose to show their name, newest first, then everyone else as a count.
function signers(p, opts) {
  const o = opts || {};
  const names = p.names || [], level = p.narrowed && require('./local').NAME[p.narrowed].toLowerCase();
  if (!names.length) return level ? `<p style="margin:10px 0 0">No one with a ${esc(level.replace(' checked', ''))} that passed the check has chosen to be shown${o.print ? '' : ' yet'}. They still count.</p>` : '';
  const lim = o.limit || 12;
  const when = (at) => { const d = new Date(at); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  const shown = names.slice(0, lim);
  const rest = Math.max(0, (p.support || 0) - shown.length);
  return `<div style="margin:10px 0 0"><b>${o.print ? 'Signers who chose to be shown' : 'Signed by'}${level ? `, ${esc(level)}` : ''}</b>
<ul style="list-style:none;padding:0;margin:4px 0 0;${o.print ? 'columns:2 220px;font-size:13px' : 'font-size:15px'}">${shown.map(x => `<li style="margin:0 0 3px">${esc(require('../priorities').signerText(x))}${o.print ? '' : ` <span class="soft" style="font-size:12.5px">· ${esc(when(x.at))}</span>`}</li>`).join('')}</ul>
${level ? '<p class="src" style="margin:2px 0 0">Only people who chose to be shown are listed.</p>' : rest ? `<p class="src" style="margin:2px 0 0">${names.length > lim ? `and ${(names.length - lim).toLocaleString('en-US')} more who chose to be shown, plus ` : 'and '}${(p.support - names.length).toLocaleString('en-US')} who signed without being shown.</p>` : ''}</div>`;
}

module.exports = { single, commonGround, trail, signers };
