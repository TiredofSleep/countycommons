// Write your own: a resident describes any change they want, picks a document
// and who it's for, and gets a formal document to print, save, email, or post
// as a petition for neighbors to co-sign. Nothing is stored unless they post it
// as a petition (which goes through the charter screen like every petition).
// Starting from a petition (?p=<id>) fills in its text and prints its live
// count, reference and QR code into the document.
const { esc } = require('../lib/corpus');
const A = require('../lib/asks');
const R = require('../lib/requests');
const RV = require('./requests');

const KINDS = {
  letter: 'A letter asking for it',
  comment: 'A statement to read at a public meeting',
  resolution: 'A draft resolution for the governing body to adopt',
  records: 'A public records request for information',
  petition: 'A petition neighbors can co-sign'
};
const TO = { city: 'My city or town council', county: 'My county’s governing body', school: 'My school board', state: 'My state legislators', congress: 'My members of Congress' };
const DI = require('../lib/districts');
const districtOf = (c, d) => { const x = DI.byId(c, d.district); return x ? x.label : ''; };
const townOf = (d) => d.town ? d.town.replace(/\b\w/g, (x) => x.toUpperCase()) : '';
const blank = '<span class="blank"></span>';
const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const lc1 = (s) => String(s).charAt(0).toLowerCase() + String(s).slice(1);
const body = (c) => A.addressee(c).replace(/^the /, '');
const shortBody = (c) => body(c).replace(c.name + ' ', '');
const HEAD = { letter: 'Your letter', comment: 'Your public comment', resolution: 'Your draft resolution', records: 'Your public records request', petition: 'Your petition' };
const clean = (s, n) => String(s || '').replace(/\r/g, '').trim().slice(0, n);

function read(b) {
  const d = {
    kind: KINDS[b.kind] ? b.kind : 'letter', to: TO[b.to] ? b.to : 'county',
    title: clean(b.title, 120).replace(/\.$/, ''), why: clean(b.why, 1500), town: clean(b.town, 60), name: clean(b.name, 60),
    sources: [b.s1, b.s2, b.s3].map(x => clean(x, 300)).filter(x => /^https?:\/\/\S+$/.test(x)), p: clean(b.p, 90), district: clean(b.district, 20)
  };
  if (d.kind === 'records') d.to = 'county';
  return d;
}

function addressee(c, nv, d) {
  if (d.to === 'school') return `Members of the School Board, ${districtOf(c, d) || '____________ School District'}, ${nv.stateName(c.st)}`;
  if (d.to === 'city') return `Mayor and Council, ${townOf(d) ? 'City or Town of ' + townOf(d) : '____________ (your city or town)'}, ${nv.stateName(c.st)}`;
  if (d.to === 'state') return `State Senator ${'_'.repeat(18)} and State Representative ${'_'.repeat(18)}, ${nv.stateName(c.st)} Legislature`;
  if (d.to === 'congress') return `Senator ${'_'.repeat(18)}, Senator ${'_'.repeat(18)} and Representative ${'_'.repeat(18)}, United States Congress`;
  return RV.officialsTo(c);
}

// The form. pre: values to fill in (from a petition, or a failed post).
function form(c, nv, pre, msg) {
  const v = Object.assign({ kind: 'letter', to: 'county', title: '', why: '', town: '', name: '', sources: [], p: '' }, pre || {});
  const f = 'font-size:16px;padding:8px;width:100%;box-sizing:border-box';
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const law = R.law(c.st);
  const radio = (name, map, cur) => Object.entries(map).map(([k, label]) => `<label style="display:flex;gap:8px;align-items:flex-start;margin:4px 0"><input type="radio" name="${name}" value="${k}"${k === cur ? ' checked' : ''} style="margin-top:4px"> <span>${esc(label)}${name === 'kind' && k === 'records' ? ` <span class="soft">(${law ? `cites the ${esc(law.law)}` : 'a plain written request; we haven’t verified this state’s law yet'})</span>` : ''}</span></label>`).join('');
  return `
<header class="page"><div class="eyebrow">${esc(c.name)}, ${esc(nv.stateName(c.st))} · write your own</div>
<h1>Write your own request for change</h1>
<div class="src" style="font-size:15.5px">Say what you want and why. You’ll get a formal document to print, save or email, with plain instructions for where it goes. Nothing is saved unless you post it as a petition. County Commons doesn’t take sides on candidates or ballot measures, and petitions can’t name county staff. <a href="/us/how">How change happens, step by step →</a></div></header>
<section>
${require('../lib/civiclaw').box(c.st, nv.stateName(c.st))}
${msg ? `<p class="src" style="color:var(--dead)">${esc(msg)}</p>` : ''}
<form method="post" action="${base}/write" style="display:grid;gap:12px;max-width:620px">
<input type="hidden" name="p" value="${esc(v.p)}">
<fieldset style="border:1px solid var(--rule);padding:10px 14px"><legend><b>What kind of document?</b></legend>${radio('kind', KINDS, v.kind)}</fieldset>
<fieldset style="border:1px solid var(--rule);padding:10px 14px"><legend><b>Who is it for?</b></legend>${radio('to', TO, v.to)}<p class="src" style="margin:4px 0 0">Not sure? Most county spending and rules are decided by the county. <a href="/us/how">Find who decides →</a></p></fieldset>
${DI.list(c).length ? `<label><b>School district</b> <span class="soft">(only if it’s for a school board)</span><select name="district" style="${f}"><option value="">Pick a district…</option>${DI.list(c).map(x => `<option value="${esc(x.nces)}"${String(v.district) === String(x.nces) ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>` : ''}
<label><b>What do you want?</b> <span class="soft">(one sentence, like “Post every county payment online each month”)</span><input name="title" required maxlength="120" value="${esc(v.title)}" style="${f}"></label>
<label><b>Why?</b> <span class="soft">(the facts and reasons, in your own words)</span><textarea name="why" required maxlength="1500" rows="7" style="${f}">${esc(v.why)}</textarea></label>
<details${v.sources.length ? ' open' : ''}><summary><b>Sources</b> <span class="soft">(optional links to records that back it up)</span></summary>${[0, 1, 2].map(i => `<input name="s${i + 1}" type="url" maxlength="300" placeholder="https://" value="${esc(v.sources[i] || '')}" style="${f};margin-top:6px">`).join('')}</details>
<label><b>Your town</b> <span class="soft">(in ${esc(c.name)}; printed on the document)</span><input name="town" maxlength="60" value="${esc(v.town)}" style="${f}"></label>
<label><b>Your name</b> <span class="soft">(optional; you can also sign by hand)</span><input name="name" maxlength="60" value="${esc(v.name)}" style="${f}"></label>
<div style="position:absolute;left:-9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
<button type="submit" name="go" value="preview" style="justify-self:start;font-family:var(--mono);font-size:16px;font-weight:600;padding:12px 22px;background:var(--ink);color:var(--paper);border:0">Make my document</button>
</form></section>`;
}

// The plain-text version, for email and saving.
function text(c, nv, d, stamp) {
  const to = addressee(c, nv, d);
  const src = d.sources.length ? `\n\nSources:\n${d.sources.map(s => '- ' + s).join('\n')}` : '';
  const from = `\n\n${d.name || '[Your name]'}\n${d.town || '[Your town]'}, ${c.name}, ${nv.stateName(c.st)}`;
  const st = stamp ? `\n\n${stamp}` : '';
  if (d.kind === 'comment') return `Public comment to the ${body(c)}, ${today()}\n\nMy name is ${d.name || '[your name]'}, and I live in ${d.town || '[your town]'}. I’m here to ask the ${body(c)} to ${lc1(d.title)}.\n\n${d.why}\n\nThank you for your time.${src}${st}`;
  if (d.kind === 'resolution' && d.to === 'school') return `${(districtOf(c, d) || '____________ School District').toUpperCase()}, ${nv.stateName(c.st).toUpperCase()}\nRESOLUTION NO. ______\n\nA RESOLUTION TO ${d.title.toUpperCase()}\n\n${whereas(d.why).map(w => 'WHEREAS, ' + w).join('\n\n')}\n\nNOW, THEREFORE, BE IT RESOLVED by the Board of Education of ${districtOf(c, d) || 'the school district'} that the district will ${lc1(d.title)}.\n\nSponsored by: ______________\nAdopted: ______________  Attest: ______________\n\nA draft for discussion, written by a resident with County Commons. Not legal advice; the district’s attorney should review it.${src}${st}`;
  if (d.kind === 'resolution' && d.to === 'city') return `${(townOf(d) || '____________').toUpperCase()}, ${nv.stateName(c.st).toUpperCase()}\nRESOLUTION NO. ______\n\nA RESOLUTION TO ${d.title.toUpperCase()}\n\n${whereas(d.why).map(w => 'WHEREAS, ' + w).join('\n\n')}\n\nNOW, THEREFORE, BE IT RESOLVED by the governing body of ${townOf(d) || 'the city or town'}, ${nv.stateName(c.st)}, that the city will ${lc1(d.title)}.\n\nSponsored by: ______________\nAdopted: ______________  Attest: ______________\n\nA draft for discussion, written by a resident with County Commons. Not legal advice; the city attorney should review it.${src}${st}`;
  if (d.kind === 'resolution') return `${c.name.toUpperCase()}, ${nv.stateName(c.st).toUpperCase()}\nRESOLUTION NO. ______\n\nA RESOLUTION TO ${d.title.toUpperCase()}\n\n${whereas(d.why).map(w => 'WHEREAS, ' + w).join('\n\n')}\n\nNOW, THEREFORE, BE IT RESOLVED by the ${shortBody(c)} of ${c.name}, ${nv.stateName(c.st)}, that the county will ${lc1(d.title)}.\n\nSponsored by: ______________\nAdopted: ______________  Attest: ______________\n\nA draft for discussion, written by a resident with County Commons. Not legal advice; the county attorney should review it.${src}${st}`;
  if (d.kind === 'records') { const L = R.law(c.st); return `${today()}\n\nTo: ${L ? L.addressed_to : 'Custodian of Records'}, ${c.name}, ${nv.stateName(c.st)}\n\nRe: Public records request${L ? ' under the ' + L.law + ' (' + L.cite + ')' : ''}\n\n${L && L.residency_line ? L.residency_line + ' ' : ''}I request copies of the following existing records:\n\n${d.why}\n\n${L ? L.lines.join('\n\n') : 'Please provide the records by email in electronic form if they exist that way. If any part is withheld, please tell me the legal reason and release the rest.'}${from}${st}`; }
  if (d.kind === 'petition') return `PETITION\n\nTo: ${to}\n\nWe, residents of ${c.name}, ask you to ${lc1(d.title)}.\n\n${d.why}${src}\n\nName — Town — Signature\n${'_'.repeat(60)}\n${'_'.repeat(60)}\n${'_'.repeat(60)}${st}`;
  return `${today()}\n\nTo ${to}\n\nRe: ${d.title}\n\nI live in ${d.town || '[your town]'}, in ${c.name}, and I ask you to ${lc1(d.title)}.\n\n${d.why}${src}\n\nPlease put this on an agenda, and let me know your answer.\n\nSincerely,${from}${st}`;
}
// Up to four "whereas" clauses from the reasons, one per sentence.
function whereas(why) {
  const s = String(why).replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+/g) || [String(why)];
  const out = s.slice(0, 4).map(x => x.trim().replace(/[.!?]+$/, '') + ';');
  if (s.length > 4) out[3] = s.slice(3).join(' ').trim().replace(/[.!?]+$/, '') + ';';
  return out.map(x => lc1(x));
}

// The finished document page: the printable document, then Print / Email / Save / Post.
function doc(c, nv, d, extra) {
  const base = `/us/${c.st.toLowerCase()}/${c.slug}`;
  const e = extra || {};
  const t = text(c, nv, d, e.stampText);
  const html = esc(text(c, nv, d, null)).replace(/_{6,}/g, blank).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>');
  const btn = 'font-family:var(--mono);font-size:15px;font-weight:600;padding:10px 18px;border:1.5px solid var(--ink);color:var(--ink);background:var(--card);cursor:pointer;text-decoration:none;display:inline-block';
  const mail = t.length > 1800 ? t.slice(0, 1700) + '\n\n[Shortened for email. Print or save the full document from County Commons.]' : t;
  const hidden = ['kind', 'to', 'title', 'why', 'town', 'name', 'p', 'district'].map(k => `<input type="hidden" name="${k}" value="${esc(d[k] || '')}">`).join('') + d.sources.map((s, i) => `<input type="hidden" name="s${i + 1}" value="${esc(s)}">`).join('');
  const where = d.kind === 'records' ? 'Send it to the county office that keeps the records, by email, mail or in person, and keep a copy with the date.'
    : d.kind === 'comment' ? 'Bring it to a regular meeting and sign up for public comment, or ask for time on the agenda first. Many bodies limit comments to about 3 minutes.'
    : d.to === 'school' ? 'Give it to the district office for the school board, or bring it to a board meeting and sign up for public comment. Ask for a date stamp, and keep a copy.'
    : d.to === 'city' ? 'Give it to the city or town clerk, or to your council member, and ask for a date stamp. Ask for it to be put on a council agenda. Keep a copy.'
    : d.to === 'state' ? 'Send it to your state senator and representative (find them with Open States). Their offices list email and mailing addresses.'
    : d.to === 'congress' ? 'Send it through your members’ contact forms or mail it to their local offices (find them on Congress.gov).'
    : d.kind === 'resolution' ? 'Give it to your member of the governing body and ask them to sponsor it; ask the county attorney to review it.'
    : 'Mail it, email it, or hand it to the clerk for the governing body, and ask for a date stamp. Keep a copy.';
  return `${RV.PRINT_CSS}
<header class="page"><div class="eyebrow">${esc(c.name)} · your document</div>
<h1>${esc(HEAD[d.kind])}</h1>
<div class="src" style="font-size:15px">Check it over, then print, save or email it. Only the document prints. <b>Where it goes:</b> ${esc(where)}</div></header>
<section>
<div class="letter"><p>${html}</p>${e.stampHtml || ''}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 0">
<button type="button" data-print hidden style="${btn};background:var(--ink);color:var(--paper)">Print</button>
<a href="mailto:?subject=${encodeURIComponent(d.title)}&body=${encodeURIComponent(mail)}" style="${btn}">Email it</a>
<form method="post" action="${base}/write" style="display:inline">${hidden}<button name="go" value="save" style="${btn}">Save as a file</button></form>
<form method="post" action="${base}/write" style="display:inline">${hidden}<button name="go" value="edit" style="${btn}">Edit</button></form>
</div>
<p class="src" style="max-width:none">To print, use the Print button or your browser’s Print command (Ctrl+P, or Share → Print on a phone). Printing to PDF also saves it. The email button opens your mail app with the text filled in; add the recipient’s address.</p>
</section>
${d.p ? '' : `<section><h2 style="text-transform:none;letter-spacing:0;font-family:var(--sans)">Want neighbors to sign on?</h2>
<p>Post it as a petition. Neighbors can co-sign, the count is printed onto every copy anyone prints, and you can hand in the updated count any time.</p>
<form method="post" action="${base}/write" style="display:grid;gap:8px;max-width:520px">${hidden}
<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="showname" value="1" style="margin-top:4px"> <span>Show my name as the person who started it. <span class="soft">(Otherwise: “a resident of ${esc(d.town || c.name)}”.)</span></span></label>
<label>Email me if this gets an answer <span class="soft">(optional)</span><br><input name="email" type="email" maxlength="120" autocomplete="email" style="width:100%;font-size:16px;padding:8px;box-sizing:border-box"></label>
<p class="src" style="margin:0">Your email is kept private, never shown or shared, and used only to tell you about an answer to this petition.</p>
<div style="position:absolute;left:-9999px" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>
<button name="go" value="post" style="${btn};justify-self:start">Post it as a petition</button>
<p class="src" style="margin:0">Petitions are public and checked against the site’s rules: no campaigning for or against candidates, no ballot measures, and no naming county staff. The first ${'600'} characters of your reasons are posted.</p></form></section>`}`;
}

module.exports = { form, doc, text, read, KINDS };
