// Make it official: the paperwork a resident can print, sign and deliver to
// change something in their county. Petitions, letters and records requests
// already exist; this adds a draft ordinance for each common ground ask, a cover
// letter asking a member of the governing body to sponsor it, and a request for
// time on the meeting agenda — with plain steps for where each one goes.
// Drafts are starting points, not legal advice; the founder's asks, attributed.
const { esc } = require('../lib/corpus');
const A = require('../lib/asks');
const R = require('../lib/requests');
const RV = require('./requests');

// What a member of the governing body is called, by state.
const MEMBER = { AR: 'Justice of the Peace', TX: 'County Commissioner', KY: 'Magistrate', LA: 'Parish Council member or Police Juror', TN: 'County Commissioner', MS: 'Supervisor', CA: 'Supervisor', AZ: 'Supervisor', IA: 'Supervisor', VA: 'Supervisor', WI: 'Supervisor' };
const member = (st) => MEMBER[st] || 'member';
// Who sets or presides over the agenda, where that is the county judge.
const chair = (st) => st === 'AR' || st === 'TX' ? 'County Judge' : 'chair';
const body = (c) => A.addressee(c).replace(/^the /, '').replace(new RegExp('^' + c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' '), '');
const withOrdinance = () => A.campaigns().campaigns.filter(x => x.ordinance && !x.hold);
const fill = (t, c) => String(t).replace(/\{county\}/g, c.name).replace(/\{body\}/g, body(c));
const blank = '<span class="blank"></span>';
const btn = 'display:inline-block;font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);color:var(--ink);text-decoration:none;background:var(--card)';
const DISCLAIM = 'A draft for discussion, prepared by County Commons as a starting point. It is not legal advice. What a county can require depends on state law, so a sponsor should ask the county attorney to review it. Blanks are for the sponsor to fill in.';

// The hub: every piece of paperwork for this county, in the order it's used.
function hub(c, nv) {
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const law = R.law(c.st);
  const common = require('../lib/common').THEMES.map(t => A.byId(t.camp)).filter(Boolean);
  const reqs = A.campaigns().campaigns.filter(x => x.meter && !x.hold && R.recordFor(x.id, c.st));
  const li = (href, h, p) => `<li style="margin:0 0 10px"><a href="${href}" style="font-weight:600">${h}</a>${p ? `<br><span class="src">${p}</span>` : ''}</li>`;
  const step = (n, h, lead, inner) => `<section><h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans)">${n}. ${h}</h2><p class="src" style="max-width:none;font-size:15px">${lead}</p>${inner}</section>`;
  const html = `
<header class="page"><div class="eyebrow">${esc(c.name)}, ${esc(nv.stateName(c.st))} · make it official</div>
<h1>Paperwork for change in ${esc(c.name)}</h1>
<div class="src" style="font-size:15.5px">Everything here prints on plain paper. Sign it, keep a copy, and deliver it to the people named. Most change in a county starts with one of these. County Commons doesn’t file anything for you, and never takes sides on candidates or ballot measures.</div></header>
<section>${require('../lib/civiclaw').box(c.st, nv.stateName(c.st), { city: false })}<p style="margin:8px 0 0"><a href="/us/${esc(c.st.toLowerCase())}/${esc(c.slug)}/petition" style="font-weight:600">Petition your city, the state or Congress instead →</a></p></section>
<section><div class="issue" style="display:block;border:2px solid var(--ink);background:var(--card)"><b style="font-size:18px">Ready to hand it in? Print the whole packet.</b><p class="src" style="max-width:none;margin:4px 0 6px">One print for a meeting: a checklist with ${esc(nv.stateName(c.st))}’s rules for speaking, the current count, the sponsor letter and draft, and the agenda request.</p><ul style="list-style:none;padding:0;margin:0">${withOrdinance().filter(x => A.byId(x.id)).map(x => `<li style="margin:0 0 6px"><a href="${base}/paperwork/packet/${esc(x.id)}" style="font-weight:600">${esc(fill(x.title, c))} →</a></li>`).join('')}</ul></div></section>
${step(1, 'Show how many agree', 'A petition shows officials how many residents want something. One form signs all four common ground petitions.',
  `<p><a href="${base}/common-ground" style="${btn};background:var(--ink);color:var(--paper)">Sign all four for ${esc(c.name)} →</a></p>`)}
${step('1b', 'Or write your own', 'Anything you want changed: describe it, and get a formal letter, public comment, draft resolution, records request or petition to print, save or email.', `<p><a href="${base}/write" style="${btn}">Write your own →</a></p>`)}
${step(2, 'Write your officials', `A short signed letter to ${esc(RV.officialsTo(c))}, with the facts County Commons found.`,
  `<ul style="list-style:none;padding:0">${common.map(x => li(`${base}/ask/${esc(x.id)}/letter`, esc(fill(x.title, c)), '')).join('')}</ul>`)}
${step(3, 'Propose a law', `A draft ${require('../lib/civiclaw').acts(c.st)} and a cover letter asking your ${esc(member(c.st))} to sponsor it.${(() => { const L = require('../lib/civiclaw').law(c.st); return L && L.county && L.county.introduce ? ' ' + esc(L.county.introduce) : ` Members of the ${esc(body(c))} are the ones who introduce them.`; })()}`,
  `<ul style="list-style:none;padding:0">${withOrdinance().map(x => li(`${base}/paperwork/ordinance/${esc(x.id)}`, esc(x.ordinance.title), (x.best || []).length ? 'Already done in ' + esc(x.best.slice(0, 2).map(b => b.name).join('; ')) + '.' : '')).join('')}</ul>`)}
${step(4, 'Get on the agenda', `A request to the ${esc(chair(c.st))} for time at a meeting of the ${esc(body(c))}, to present a petition or a draft ordinance in person.`,
  `<p><a href="${base}/paperwork/agenda" style="${btn}">Agenda request letter →</a></p>`)}
${law ? step(5, 'Ask for the records', `One precise public records request under the ${esc(law.law)}, filed once for everyone, with the answer posted.`,
  `<ul style="list-style:none;padding:0">${reqs.map(x => li(`${base}/ask/${esc(x.id)}/request`, esc(fill(x.title, c)), '')).join('')}</ul>`) : ''}
<section><h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans)">How to deliver it</h2>
<ol style="line-height:1.6">
<li>Print it, fill in the blanks, and sign it.</li>
<li>Make a copy for yourself, and write the date you deliver it.</li>
<li>Deliver it in person, by mail or by email to the person it’s addressed to. In person at the county courthouse or clerk’s office is often best: ask for it to be date-stamped.</li>
<li>Follow up in two weeks if you haven’t heard back.</li>
<li><a href="/us/feedback?kind=add&amp;from=${encodeURIComponent(base + '/paperwork')}">Tell us what you delivered and to whom</a>. We’ll note it on the petition so others can see it’s moving.</li>
</ol></section>`;
  return nv.page({ title: `Paperwork for change in ${c.name}, ${nv.stateName(c.st)}: petitions, letters, draft ordinances, agenda requests · County Commons`, description: `Print, sign and deliver: petitions, letters to ${c.name} officials, draft ordinances with a sponsor letter, an agenda request and public records requests.`, canonical: `https://countycommons.us${base}/paperwork`, body: html });
}

// A draft ordinance with its cover letter to a sponsor. Prints as one packet.
function ordinance(c, nv, campId, qrSvg) {
  const x = withOrdinance().find(y => y.id === campId); if (!x) return null;
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const kind = require('../lib/civiclaw').acts(c.st), isOrder = kind !== 'ordinance';
  const o = isOrder ? Object.assign({}, x.ordinance, { title: x.ordinance.title.replace(/^An ordinance/, ({ order: 'An order', resolution: 'A resolution', 'local law': 'A local law' })[kind]) }) : x.ordinance;
  const p = A.byId(x.id) ? A.existing(c, x.id) : null;
  const n = p ? require('../priorities').getPublic(p.id).support : 0;
  const best = (x.best || []).slice(0, 2);
  const html = `${RV.PRINT_CSS}<style>@media print{.letter{position:static}.pb{page-break-before:always}}</style>
<header class="page"><div class="eyebrow">${esc(c.name)} · propose a law</div>
<h1>${esc(o.title)}</h1>
<div class="src" style="font-size:15px">A cover letter asking a ${esc(member(c.st))} to sponsor it, then the draft ordinance. Use your browser’s Print command; only the letter and the draft print. ${esc(DISCLAIM)}</div>
<p style="margin-top:10px"><a href="${base}/paperwork" style="${btn}">← All paperwork for ${esc(c.name)}</a></p></header>
<section>
<div class="letter">
<p>Date: ${blank}</p>
<p>To ${blank}, ${esc(member(c.st))}<br>${esc(c.name)} ${esc(body(c))}<br>${esc(c.name)}, ${esc(nv.stateName(c.st))}</p>
<p><b>Re: Request to sponsor “${esc(o.title)}”</b></p>
<p>I live in ${blank}, in ${esc(c.name)}, and I ask you to sponsor the attached draft ordinance and introduce it at an upcoming meeting of the ${esc(body(c))}.</p>
<p>${esc(fill(x.why, c))}</p>
${best.length ? `<p>Other governments already do this. ${best.map(b => `<b>${esc(b.name)}:</b> ${esc(b.rule)}`).join(' ')}</p>` : ''}
${n ? `<p>${n.toLocaleString('en-US')} ${n === 1 ? 'person has' : 'people have'} signed the petition asking for this, at countycommons.us${esc(base)}/common-ground.</p>` : ''}
<p>The draft is a starting point. Please ask the county attorney to review it, and change whatever is needed to fit state law. If you can’t sponsor it, would you tell me what would need to change?</p>
<p>Thank you,</p>
<p>Signature: ${blank}<br>Printed name: ${blank}<br>Address: ${blank}<br>Phone or email: ${blank}</p>
${require('../lib/stamp').block(c, x.id, qrSvg, 'ORD')}
</div>
<div class="letter pb" style="margin-top:18px">
<p style="text-align:center"><b>${esc(c.name.toUpperCase())}, ${esc(nv.stateName(c.st).toUpperCase())}</b><br>${kind.toUpperCase()} NO. ${blank}</p>
<p style="text-align:center"><b>${esc(o.title.toUpperCase())}</b></p>
<p>${{ ordinance: 'Be it ordained by the', order: 'Be it ordered by the', resolution: 'Be it resolved by the', 'local law': 'Be it enacted by the' }[kind]} ${esc(body(c))} of ${esc(c.name)}, ${esc(nv.stateName(c.st))}:</p>${isOrder ? `<p style="font-size:13px">${esc(require('../lib/civiclaw').law(c.st).county.lawmaking || '')}</p>` : ''}
${o.sections.map(([h, t], i) => `<p><b>Section ${i + 1}. ${esc(h)}.</b> ${esc(fill(t, c)).replace(/_{6,}/g, blank)}</p>`).join('')}
<p>Sponsored by: ${blank}</p>
<p>Adopted: ${blank} &nbsp; Attest: ${blank}</p>
<p style="font-size:12px;color:#444">${esc(DISCLAIM)} Model text from County Commons, countycommons.us.</p>
</div>
</section>
<section><p class="src" style="max-width:none"><b>Next:</b> deliver the letter and draft to your ${esc(member(c.st))}, keep a copy, and <a href="${base}/paperwork/agenda">ask for time on the agenda</a> if you want to speak for it. <a href="/us/feedback?kind=add&amp;from=${encodeURIComponent(base + '/paperwork')}">Tell us you delivered it →</a></p></section>`;
  return nv.page({ title: `Draft ordinance for ${c.name}: ${o.title} · County Commons`, description: `A printable draft ordinance for ${c.name}, ${nv.stateName(c.st)}, with a letter asking a ${member(c.st)} to sponsor it. A starting point for the county attorney to review.`, canonical: `https://countycommons.us${base}/paperwork/ordinance/${x.id}`, body: html });
}

// A request for time on the governing body's agenda.
function agenda(c, nv) {
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const judge = (() => { if (c.st !== 'AR') return ''; try { const O = require('../../data/corpus/officials-arkansas.json'); const o = (O.counties || {})[c.name.replace(/ County$/, '')]; const j = o && (o.officials || []).find(y => y.office === 'Judge'); return j ? j.name : ''; } catch (e) { return ''; } })();
  const html = `${RV.PRINT_CSS}
<header class="page"><div class="eyebrow">${esc(c.name)} · get on the agenda</div>
<h1>Ask for time at a ${esc(body(c))} meeting</h1>
<div class="src" style="font-size:15px">Many governing bodies set aside time for residents, or let them ask to be on the agenda. Send this a week or more before the meeting. Use your browser’s Print command; only the letter prints.</div>
<p style="margin-top:10px"><a href="${base}/paperwork" style="${btn}">← All paperwork for ${esc(c.name)}</a></p></header>
<section>
<div class="letter">
<p>Date: ${blank}</p>
<p>To the ${esc(chair(c.st))}${judge ? ' ' + esc(judge) : ''}${c.st === 'AR' || c.st === 'TX' ? '' : ` of the ${esc(body(c))}`}<br>${esc(c.name)}, ${esc(nv.stateName(c.st))}</p>
<p><b>Re: Request for time on the agenda</b></p>
<p>I live in ${blank}, in ${esc(c.name)}. I respectfully ask for ______ minutes on the agenda of the ${esc(body(c))}’s regular meeting on ${blank} (or the next regular meeting) to present:</p>
<p>${blank}${blank}</p>
<p>(For example: a petition signed by residents, or a draft ordinance for the ${esc(body(c))} to consider.)</p>
<p>If there is a form or a deadline for agenda requests, please let me know and I will follow it.</p>
<p>Thank you,</p>
<p>Signature: ${blank}<br>Printed name: ${blank}<br>Address: ${blank}<br>Phone or email: ${blank}</p>
</div>
</section>
<section><p class="src" style="max-width:none">Bring copies of whatever you present, one for each member and one for the clerk. <a href="/us/feedback?kind=add&amp;from=${encodeURIComponent(base + '/paperwork')}">Tell us when you’re on the agenda →</a></p></section>`;
  return nv.page({ title: `Request time on the ${body(c)} agenda, ${c.name} · County Commons`, description: `A printable letter asking for time at a ${c.name} ${body(c)} meeting to present a petition or a draft ordinance.`, canonical: `https://countycommons.us${base}/paperwork/agenda`, body: html });
}

// The delivery packet: everything to hand in at one meeting, printed together.
// A checklist, the current count, the sponsor letter and draft, and the agenda
// request, each starting on its own page.
// A page for signatures in ink: some clerks and boards give more weight to
// handwritten names and addresses than to an online count. Rows are blank.
function inkSheet({ title, to, ask, place, link }) {
  const rows = Array.from({ length: 15 }, (_, i) => `<tr><td style="width:22px;text-align:right">${i + 1}</td><td></td><td></td><td></td><td></td><td style="width:70px"></td></tr>`).join('');
  return `<div class="letter pb" style="margin-top:18px">
<p style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;margin:0">Petition · signatures in ink · ${esc(place)}</p>
<h2 style="font-size:20px;margin:6px 0 8px;text-transform:none;letter-spacing:0;font-family:var(--sans)">${esc(title)}</h2>
<p style="margin:0 0 4px"><b>To:</b> ${esc(to)}</p>
${ask ? `<p style="margin:0 0 6px;font-size:14px">${esc(ask)}</p>` : ''}
<p style="margin:0 0 8px;font-size:14px">We, the undersigned residents of ${esc(place)}, support this petition.</p>
<table style="width:100%;border-collapse:collapse;font-size:13px" class="ink"><thead><tr><th>#</th><th>Printed name</th><th>Signature</th><th>Street address</th><th>Town and ZIP</th><th>Date</th></tr></thead><tbody>${rows}</tbody></table>
<p style="font-size:11.5px;margin:6px 0 0">Sign once, on paper or online, not both. Papers handed to officials can become public records, so your name and address may be seen. This petition asks officials to act. It does not put anything on the ballot. Online: ${esc(link)}. Page ___ of ___.</p>
<style>.ink th,.ink td{border:1px solid #333;padding:0 5px;height:30px;text-align:left}.ink th{height:auto;padding:3px 5px;font-size:12px}</style></div>`;
}
// The ink page on its own, for any petition (linked from "Make it official").
function inkSheetPage(nv, o) {
  return nv.page({ title: `Signatures in ink: ${o.title} · County Commons`, description: `A printable page for collecting signatures in ink for the petition “${o.title}”.`, canonical: o.canonical, body: `${RV.PRINT_CSS}<style>@media print{.letter{position:static}}</style>
<header class="page"><div class="eyebrow">${esc(o.place)} · signatures in ink</div>
<h1>A page for signatures in ink</h1>
<div class="src" style="font-size:15px">Print as many pages as you need. Fill in the page numbers, then hand them in with the printed count. Use your browser’s Print command; only the page prints.</div>
<p style="margin-top:10px"><button type="button" data-print hidden style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Print the page</button> <a href="${esc(o.back)}" style="${btn}">← Back to the petition</a></p></header>
<section>${inkSheet(o).replace('class="letter pb" style="margin-top:18px"', 'class="letter"')}</section>` });
}

function packet(c, nv, campId, qrSvg) {
  const x = withOrdinance().find(y => y.id === campId); if (!x || !A.byId(x.id)) return null;
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`, S = nv.stateName(c.st);
  const ST = require('../lib/stamp'); const P = require('../priorities');
  const letters = (html) => { const h = html.indexOf('</header>'); const a = html.indexOf('<section>', h); const b = html.indexOf('</section>', a); return a > 0 && b > a ? html.slice(a + 9, b) : ''; };
  const ord = letters(ordinance(c, nv, campId, qrSvg) || ''), ag = letters(agenda(c, nv) || '');
  const ex = A.existing(c, campId); const pet = ex ? P.getPublic(ex.id) : null; const t = ST.tally(c, campId);
  const title = String(x.title).replace(/\{county\}/g, c.name);
  const L = require('../lib/civiclaw').law(c.st);
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const names = pet ? (pet.names || []) : [];
  const cover = `<div class="letter">
<p style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;margin:0">Delivery packet · ${esc(c.name)}, ${esc(S)} · printed ${today}</p>
<h2 style="font-size:22px;margin:6px 0 10px;text-transform:none;letter-spacing:0;font-family:var(--sans)">${esc(title)}</h2>
<p><b>What’s in this packet:</b> (1) this checklist, (2) the petition count, (3) a page for signatures in ink, (4) a letter asking a ${esc(member(c.st))} to sponsor the draft, with the draft ${esc(require('../lib/civiclaw').acts(c.st))}, (5) a request for time on the agenda.</p>
<p><b>Before the meeting:</b> send or hand the agenda request to the ${esc(chair(c.st))} a week or more ahead. Give the sponsor letter and draft to a ${esc(member(c.st))} you know, or to each of them.</p>
<p><b>At the meeting:</b> bring one copy of the count and the draft for each member and one for the clerk. Ask the clerk to date-stamp your copy. Keep it.</p>
${L && L.comment ? `<p><b>Speaking in ${esc(S)}:</b> ${esc(L.comment.text)}</p>` : ''}
${L && L.notice ? `<p><b>Meeting notice in ${esc(S)}:</b> ${esc(L.notice.text)}</p>` : ''}
<p><b>After:</b> ask for a written answer, and tell County Commons what happened at countycommons.us/us/feedback, so the answer can be posted on the petition for everyone.</p>
<p>Meeting date: ${blank} &nbsp; Delivered to: ${blank}</p>
<p style="font-size:12px">${esc(DISCLAIM)}</p></div>`;
  const count = `<div class="letter pb" style="margin-top:18px">
<p style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;margin:0">Petition · ${esc(c.name)}, ${esc(S)} · as of ${today}</p>
<h2 style="font-size:22px;margin:6px 0 10px;text-transform:none;letter-spacing:0;font-family:var(--sans)">${esc(title)}</h2>
<p><b>To:</b> ${esc(A.addressee(c).replace(/^the /, 'The '))}</p>
<p>${esc(String(x.why).replace(/\{county\}/g, c.name))}</p>
<p style="font-size:18px"><b>${t.n.toLocaleString('en-US')}</b> ${t.n === 1 ? 'person has' : 'people have'} signed as of ${today}.${t.towns.length ? ` By town: ${t.towns.map(([w, n]) => `${esc(w)} ${n}`).join(', ')}.` : ''}</p>
${pet ? require('./local').printed(pet) : ''}
${names.length ? `<p style="margin:0 0 4px"><b>Signers who chose to show their name</b></p><p style="columns:2 220px;font-size:13px">${names.slice(0, 300).map(n => `${esc(n.name)}${n.town ? ', ' + esc(n.town) : ''}`).join('<br>')}</p>` : ''}
<p style="font-size:12.5px">Towns with fewer than 3 signers are counted but not listed. Signatures are counted one per browser. Started by ${esc(A.campaigns().started_by)}.</p>
${ST.block(c, campId, qrSvg)}</div>`;
  const html = `${RV.PRINT_CSS}<style>@media print{.letter{position:static}.pb{page-break-before:always}}</style>
<header class="page"><div class="eyebrow">${esc(c.name)} · delivery packet</div>
<h1>Everything to hand in: ${esc(title)}</h1>
<div class="src" style="font-size:15px">One print: a checklist, the current count, a page for signatures in ink, the sponsor letter and draft, and the agenda request, each on its own page. Use your browser’s Print command; only the pages print. The count updates every time you print.</div>
<p style="margin-top:10px"><button type="button" data-print hidden style="font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Print the packet</button> <a href="${base}/paperwork" style="${btn}">← All paperwork for ${esc(c.name)}</a></p></header>
<section>${cover}${count}${inkSheet({ title, to: A.addressee(c).replace(/^the /, 'The '), ask: '', place: c.name + ', ' + S, link: 'countycommons.us' + base + '/ask/' + campId })}${ord.replace('<div class="letter">', '<div class="letter pb" style="margin-top:18px">')}${ag.replace('<div class="letter">', '<div class="letter pb" style="margin-top:18px">')}</section>`;
  return nv.page({ title: `Delivery packet for ${c.name}: ${title} · County Commons`, description: `Everything to hand in at a ${c.name} meeting, printed together: checklist, petition count, sponsor letter and draft, and agenda request.`, canonical: `https://countycommons.us${base}/paperwork/packet/${campId}`, body: html });
}

// "Make it official" for a county petition: its delivery packet when the ask
// has a draft ordinance, otherwise the county's paperwork page. Null when the
// petition isn't tied to one county.
let TENANTS = null;
function officialFor(p) {
  if (!p || !/^(county|city-|school-)/.test(String(p.level || ''))) return null;
  if (!TENANTS) { TENANTS = new Map(); for (const c of require('../../data/national/counties.json').counties) { TENANTS.set('us:' + c.geoid, c); if (c.site) TENANTS.set(A.tenantOf(c), c); } }
  const c = TENANTS.get(String(p.tenant)); if (!c) return null;
  const NET = require('../lib/network'); const base = NET.apex() + '/us/' + c.st.toLowerCase() + '/' + c.slug; // absolute: county sites link here too
  const camp = p.campaign && withOrdinance().find(x => x.id === p.campaign);
  const sheet = String(p.tenant).startsWith('us:') ? NET.apex() + '/us/petitions/' + p.id + '/sheet' : '/petitions/' + p.id + '/sheet';
  return camp ? { href: base + '/paperwork/packet/' + camp.id, packet: true, county: c.name, sheet } : { href: base + '/paperwork', packet: false, county: c.name, sheet };
}

module.exports = { hub, ordinance, agenda, packet, officialFor, inkSheet, inkSheetPage };
