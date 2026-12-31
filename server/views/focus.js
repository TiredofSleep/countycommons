// An ask a county is working on right now (config `focus`: a list, the first one
// leads the home page), each on one short page: what it is, who nearby already does it, sign, bring neighbors, carry it
// to a meeting, and what has happened so far. It is a front door to an ordinary
// petition: signatures land on the petition itself, never in a second count.
const { esc } = require('../lib/corpus');
const reqctx = require('../lib/reqctx');
const { layout } = require('./layout');
const LOC = require('./local');

const B = 'display:inline-block;font-family:var(--mono);font-size:15px;font-weight:600;padding:11px 17px;border:1.5px solid var(--ink);text-decoration:none';
const DARK = B + ';background:var(--ink);color:var(--paper)', LIGHT = B + ';background:var(--card);color:var(--ink)';

const listOf = (county) => [].concat((county && county.focus) || []).filter(f => f.path && f.petition);
const byPath = (county, path) => listOf(county).find(f => f.path === path) || null;
const byPetition = (county, id) => listOf(county).find(f => f.petition === id) || null;

// The body's next regular meeting, from the county calendar (an id) or a rule
// written in the focus itself ({ name, time, rule: { weekday, nth, months? } }).
function nextMeeting(calendar, meeting, from) {
  const ev = meeting && typeof meeting === 'object' ? meeting : ((calendar && calendar.recurring) || []).find(x => x.id === meeting); if (!ev) return null;
  const now = from || new Date();
  for (let add = 0; add < 100; add++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
    if (ev.rule.months && !ev.rule.months.includes(d.getMonth() + 1)) continue;
    if (d.getDay() === ev.rule.weekday && ev.rule.nth.includes(Math.ceil(d.getDate() / 7))) return { date: d, ev };
  }
  return null;
}

function page(data, f, p, opts) {
  const o = opts || {}, { county } = data;
  const PT = require('./petitions'), PV = require('./priorities');
  const lvl = PT.levelOf(data, o.places, p.level), to = PT.addressee(data, lvl), goal = PV.levelThreshold(lvl, county);
  const towns = (o.places && o.places.places || []).map(x => x.name);
  const link = reqctx.url('/' + f.path);
  const msg = `${f.share} Takes a minute:`;
  const err = { name: 'Please add your name, like signing a paper petition.', town: 'Please add the town you live in.', junk: 'That didn’t look like a real signature.' }[o.error] || '';
  const share = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><a href="sms:?&body=${encodeURIComponent(msg + ' ' + link + '?via=text')}" style="${DARK}">Text it to two neighbors</a><a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link + '?via=fb')}" rel="noopener" style="${LIGHT}">Share on Facebook</a><a href="mailto:?subject=${encodeURIComponent(f.title)}&body=${encodeURIComponent(msg + ' ' + link + '?via=email')}" style="${LIGHT}">Email it</a><a href="/petitions/${esc(p.id)}/flyer" style="${LIGHT}">Print a flyer</a></div>
  <label class="src" style="display:block;margin-top:8px">Or copy the link: <input readonly value="${esc(link + '?via=copy')}" style="width:100%;max-width:420px;font-size:14px;padding:6px"></label>`;
  const m = nextMeeting(data.calendar, f.meeting);
  const off = require('./paperwork').officialFor(p) || {};
  const fld = 'width:100%;font-size:16px;padding:9px;box-sizing:border-box';
  const who = LOC.levels(p).includes(o.who) ? o.who : null;
  const body = `
<header class="page">
  <div class="eyebrow">${esc(county.name)}, ${esc(county.state)} · a petition</div>
  <h1 style="margin-bottom:6px">${esc(f.title)}</h1>
  <p style="font-size:18px;max-width:58ch;margin:8px 0 0">${esc(f.ask)}</p>
  <p class="src" style="margin:8px 0 0">To ${esc(to)}. Started by ${esc(p.by || 'a resident')}. <a href="/petitions/${esc(p.id)}">Read the full petition</a>.</p>
</header>
<section id="sign">
${require('../lib/milestone').block(p.support, goal, '')}
${LOC.counts(p, { here: '/' + f.path, who, print: `/petitions/${p.id}/print` })}
${require('./printcount').signers(LOC.narrow(p, who))}
${o.mine ? `<div class="issue" style="display:block;border-left:3px solid var(--sourced)"><b style="font-size:18px">✓ You’re signer number ${Number(o.rank || p.support).toLocaleString('en-US')}. Thank you.</b>
<p style="margin:4px 0 0">Now bring two neighbors. That is how this grows.</p>${share}</div>${LOC.after(p, { participant: o.participant, status: o.local, action: `/petitions/${p.id}/local`, from: 'focus', f: fld + ';display:block', dark: DARK })}` : `
${err ? `<p class="src" style="color:var(--dead)">${esc(err)}</p>` : ''}
<form method="post" action="/petitions/${esc(p.id)}/sign" style="display:grid;gap:9px;max-width:520px;border:2px solid var(--ink);background:var(--card);padding:14px 16px;margin-top:12px">
  <input type="hidden" name="from" value="focus">
  <label><b>Your name</b><input name="name" required maxlength="60" autocomplete="name" style="${fld}"></label>
  <label><b>Your town</b><input name="town" required maxlength="60" list="towns" autocomplete="address-level2" style="${fld}"></label>
  <datalist id="towns">${towns.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
  <label>Email <span class="soft">(optional, to hear the answer)</span><input name="email" type="email" maxlength="120" autocomplete="email" style="${fld}"></label>
  ${LOC.fieldsFor(p, fld + ';display:block')}
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="deliver" value="1" style="margin-top:4px"> <span>Put my name and town on the copy handed to the officials.</span></label>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="show" value="1" style="margin-top:4px"> <span>Show my name here, as first name, last initial and town.</span></label>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>
  <button type="submit" style="justify-self:start;font-family:var(--mono);font-size:17px;font-weight:600;padding:13px 24px;background:var(--ink);color:var(--paper);border:0;cursor:pointer">Sign it</button>
  <p class="src" style="margin:0">Your email is never shown. Leave both boxes empty and you’re only counted. Nothing is sold or shared.</p>
</form>`}
</section>
<section>
<h2>${esc(f.nearby_title)}</h2>
${f.nearby.map(x => `<div class="issue" style="display:block;border-left:3px solid var(--sourced)"><b>${esc(x.name)}</b><p style="margin:4px 0 0">${esc(x.what)} <a href="${esc(x.url)}" rel="noopener">${esc(x.label)} ↗</a></p></div>`).join('')}
<h3>Where ${esc(county.name)} stands</h3>
<p>${esc(f.status)}${f.status_src ? ` <a href="${esc(f.status_src.url)}" rel="noopener">${esc(f.status_src.label)} ↗</a>` : ''} <a href="/feedback?kind=add">${esc(f.tell || 'Tell us if you know of one')}</a>.</p>
<p class="src">Checked ${esc(f.checked)}.${f.note ? ' ' + esc(f.note.text) : ''}${f.note && f.note.url ? ` <a href="${esc(f.note.url)}">${esc(f.note.label)}</a>.` : ''}</p>
</section>
<section>
<h2>How we get it done</h2>
<ol style="line-height:1.6;padding-left:22px">
<li><b>Sign, and bring two neighbors.</b> The goal is ${goal.toLocaleString('en-US')} signatures. ${esc(f.early || 'You can hand in the count before then.')}</li>
${f.first ? `<li><b>${esc(f.first.title)}</b> ${esc(f.first.text)}</li>` : ''}
<li><b>Carry it to a meeting.</b> ${m ? `${esc(m.ev.name.split(' — ')[0])} meets next on <b>${esc(m.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</b>, ${esc(m.ev.time)}, going by its regular schedule. ${esc(f.meet_note || 'Call the county clerk to confirm the day and room.')}` : esc(f.meet_note || 'Call the county clerk for the next meeting.')}${m && f.meet_src ? ` <a href="${esc(f.meet_src.url)}" rel="noopener">${esc(f.meet_src.label)} ↗</a>` : ''}</li>
<li><b>Their answer goes here,</b> whatever it is, for everyone who signed.</li>
</ol>
<div style="display:flex;gap:8px;flex-wrap:wrap">${off.packet ? `<a href="${esc(off.href)}" style="${DARK}">Print everything to bring</a><a href="/petitions/${esc(p.id)}/print" style="${LIGHT}">Just the count</a>` : `<a href="/petitions/${esc(p.id)}/print" style="${DARK}">Print the count to bring</a>`}<a href="/petitions/${esc(p.id)}/sheet" style="${LIGHT}">Print a paper sign-up sheet</a></div>
<p class="src">${off.packet ? 'The full print has a checklist, the count, a page for ink signatures, a draft ordinance and a request for time on the agenda.' : 'The paper sheet is for people who would rather sign with a pen. Sign once, on paper or online, not both.'}</p>
<h3>What you could say, in under a minute</h3>
<blockquote style="border-left:3px solid var(--accent);margin:0;padding:2px 0 2px 14px;font-size:17px;line-height:1.55;max-width:60ch">${esc(f.say).replace('{who}', p.support >= 10 ? `I’m one of ${p.support.toLocaleString('en-US')} people who signed` : 'I signed')}</blockquote>
</section>
<section>
<h2>What’s happened so far</h2>
<p class="src" style="max-width:none;margin:4px 0"><b>${esc(String(p.created_at).slice(0, 10))}</b> · Petition started.</p>
${p.timeline && p.timeline.length ? PV.trailHtml(p) : '<p class="src" style="margin:4px 0">Not handed in yet. If you take it to a meeting, <a href="/feedback?kind=add">tell us</a> and it goes here.</p>'}
<p class="src" style="max-width:none">Signatures are counted, not checked: one per browser. ${esc(PT.honest(county))}</p>
</section>`;
  return layout({ title: `${f.title} · petition`, current: '/petitions', body, county, description: `${f.ask} Sign it, bring two neighbors, and see what the county says.` });
}

// The banner on the county's home page and its national page: the first ask in
// full, any others as one line under it.
function banner(county, base) {
  const P = require('../priorities');
  const L = listOf(county).map(f => ({ f, p: P.getPublic(f.petition) })).filter(x => x.p); if (!L.length) return '';
  const { f, p } = L[0];
  return `<div style="border:2px solid var(--ink);background:var(--card);padding:16px 18px;margin:16px 0 4px">
<b style="font-size:clamp(20px,3.6vw,26px);line-height:1.2">${esc(f.title)}</b>
<p style="margin:6px 0 10px;max-width:60ch">${esc(f.ask)} ${esc(f.hook)}</p>
<a href="${base || ''}/${esc(f.path)}" style="${DARK};font-size:16px;padding:13px 22px">Sign it →</a> <span class="src" style="display:inline-block;margin-left:8px">${esc(require('../lib/milestone').phrase(p.support, 1e9))}</span>${L.slice(1).map(x => `<p style="margin:12px 0 0;border-top:1px solid var(--rule);padding-top:10px">Also: <a href="${base || ''}/${esc(x.f.path)}" style="font-weight:600">${esc(x.f.title)} →</a></p>`).join('')}</div>`;
}

module.exports = { page, banner, listOf, byPath, byPetition, nextMeeting };
