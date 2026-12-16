// The solutions repository under each petition: the list, one solution, and the
// three-step wizard to post one. Server-rendered, no script needed. The same
// views serve county sites (/petitions/<id>/solutions) and the national pages
// (/us/petitions/<id>/solutions); the caller passes the page shell.
//
// ctx: { base, pet, place, wrap({ title, description, body, canonical }), canonical }
const { esc } = require('../lib/corpus');

const BTN = 'display:inline-block;font-family:var(--mono);font-size:14px;font-weight:600;padding:8px 14px;border:1.5px solid var(--ink);text-decoration:none;cursor:pointer';
const DARK = BTN + ';background:var(--ink);color:var(--paper)';
const LIGHT = BTN + ';background:var(--card);color:var(--ink)';
const FIELD = 'width:100%;box-sizing:border-box;font-size:16px;padding:8px';
const NOTE = 'Anyone can post a solution or build on someone else’s. Approve or No is counted, never shown by name.';

const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
// The title, or the first 12 words of the description when there's no title.
function label(s) {
  if (s.title) return s.title;
  const w = String(s.description || '').split(/\s+/).filter(Boolean);
  return w.slice(0, 12).join(' ') + (w.length > 12 ? '…' : '');
}
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : (many || one + 's')}`;
const size = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const KIND = { pdf: 'PDF', png: 'PNG image', jpg: 'JPG image' };

// Plain text with its web links made clickable; everything else escaped.
function linkify(text) {
  return String(text || '').split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const url = part.replace(/[.,;:!?)]+$/, ''), tail = part.slice(url.length);
    return `<a href="${esc(url)}" rel="noopener nofollow ugc">${esc(url.replace(/^https?:\/\/(www\.)?/, ''))}</a>${esc(tail)}`;
  }).join('');
}

function header(ctx, eyebrow, h1, sub) {
  return `<header class="page"><div class="eyebrow">${esc(ctx.place)} · ${esc(eyebrow)}</div>
<h1 style="margin-bottom:6px">${esc(h1)}</h1>
<div class="src" style="font-size:15px">${sub}</div></header>`;
}
const linesNote = '<p class="src" style="max-width:none">Solutions follow the same lines as everything on this site: no campaigning for or against candidates or ballot measures, and no naming county staff. Elected officials can be named. <a href="/never">The lines this site holds</a>.</p>';

function row(ctx, s) {
  return `<div class="issue" style="display:block${s.pinned ? ';border-left:3px solid var(--sourced)' : ''}">
${s.pinned ? '<span class="chip c-src" style="font-size:11px">Most approved</span><br>' : ''}<a href="${esc(ctx.base)}/solutions/${esc(s.id)}" style="color:inherit"><b style="font-size:17px">${esc(label(s))}</b></a>
<p class="src" style="max-width:none;margin:4px 0 0">Approve <b>${s.yes}</b> · No <b>${s.no}</b> · ${esc(when(s.created_at))} · ${esc(s.shown_name)}${s.ai ? ' · <b>written with AI</b>' : ''}${s.based_on ? ' · built on another solution' : ''}${s.files.length ? ' · ' + plural(s.files.length, 'file') : ''}</p>
</div>`;
}

function repoPage(ctx, list) {
  const body = `${header(ctx, 'petition solutions', 'Solutions: ' + ctx.pet.title, `Detailed ways to get this petition done. Read each one, then click Approve or No. The most approved stays on top; the rest are newest first. <a href="${esc(ctx.base)}">← Back to the petition</a>`)}
<section>
<p><a href="${esc(ctx.base)}/solutions/new" style="${DARK}">Provide a solution →</a></p>
<p class="src" style="max-width:none">${NOTE}</p>
<h2>${list.length ? plural(list.length, 'solution') : 'No solutions yet'}</h2>
${list.length ? list.map(s => row(ctx, s)).join('') : `<p>Be the first. <a href="${esc(ctx.base)}/solutions/new">Provide a solution</a>: a short title, what should happen, any files that help, and the next steps.</p>`}
</section>
<section>${linesNote}</section>`;
  return ctx.wrap({ title: `Solutions: ${ctx.pet.title}`, description: `${list.length ? plural(list.length, 'solution') : 'No solutions yet'} for the petition “${ctx.pet.title}”. Read them, approve the best, or post your own.`, body, canonical: ctx.canonical && ctx.canonical + '/solutions' });
}

function voteBox(ctx, s, mine) {
  const b = (value, text, n) => `<button type="submit" name="value" value="${value}" aria-pressed="${mine === value}" style="${mine === value ? DARK : LIGHT};font-size:16px;padding:10px 18px">${mine === value ? '✓ ' : ''}${text} · ${n}</button>`;
  return `<section id="vote">
<form method="post" action="${esc(ctx.base)}/solutions/${esc(s.id)}/vote" style="display:flex;gap:8px;flex-wrap:wrap">${b('yes', 'Approve', s.yes)}${b('no', 'No', s.no)}</form>
<p class="src" style="max-width:none;margin:6px 0 0">${mine ? `You clicked ${mine === 'yes' ? 'Approve' : 'No'}. Click it again to take it back, or click the other one to change it.` : 'Read it, then click one.'} Your click is counted, never shown by name.</p>
</section>`;
}

function detailPage(ctx, s, o) {
  const opts = o || {};
  const parent = opts.parent;
  const kids = opts.children || [];
  const files = s.files.length ? `<h3>Files</h3><ul style="list-style:none;padding:0">${s.files.map(f => {
    const href = `${esc(ctx.base)}/solutions/${esc(s.id)}/files/${esc(f.fid)}`;
    return `<li style="margin:0 0 10px"><a href="${href}">${esc(f.name)}</a> <span class="soft" style="font-size:12.5px">(${KIND[f.kind] || 'file'}, ${size(f.size)})</span>${f.kind !== 'pdf' ? `<br><img src="${href}" alt="${esc(f.name)}" style="max-width:100%;height:auto;border:1px solid var(--rule);margin-top:4px">` : ''}</li>`;
  }).join('')}</ul>` : '';
  const body = `${header(ctx, 'a solution', label(s), `Posted by ${esc(s.shown_name)}${s.ai ? ' (written with AI, as the poster said)' : ''} on ${esc(when(s.created_at))}, for the petition <a href="${esc(ctx.base)}">${esc(ctx.pet.title)}</a>.`)}
${opts.posted ? '<p style="font-size:17px"><b>✓ Your solution is posted.</b> Anyone can read it, approve it, or build on it. Share the petition so more people see it.</p>' : ''}
${s.based_on ? `<p class="src" style="max-width:none">Built on: ${parent ? `<a href="${esc(ctx.base)}/solutions/${esc(parent.id)}">${esc(label(parent))}</a> <span class="soft">by ${esc(parent.shown_name)}</span>` : 'a solution that has since been taken down'}</p>` : ''}
${voteBox(ctx, s, opts.mine)}
<section>
<h2>The solution</h2>
<div style="white-space:pre-line;max-width:70ch">${linkify(s.description)}</div>
${files}
${s.next_steps ? `<h3>Next steps</h3><div style="white-space:pre-line;max-width:70ch">${linkify(s.next_steps)}</div>` : ''}
</section>
<section>
<p><a href="${esc(ctx.base)}/solutions/new?from=${encodeURIComponent(s.id)}" style="${LIGHT}">Modify this solution</a></p>
<p class="src" style="max-width:none">Start from this one, change what you want, and post it as your own. This one stays as it is, and yours links back to it.</p>
<h2>Built on this one</h2>
${kids.length ? kids.map(k => row(ctx, k)).join('') : '<p class="src">None yet.</p>'}
</section>
<section>
<p class="src" style="max-width:none"><a href="${esc(ctx.base)}/solutions">← All solutions for this petition</a> · <a href="${esc(ctx.base)}">The petition</a> · <a href="${esc(ctx.base)}/solutions/new">Provide a solution</a></p>
<p class="src" style="max-width:none">${NOTE}</p>
${linesNote}
</section>`;
  return ctx.wrap({ title: `Solution: ${label(s)}`, description: `A solution to the petition “${ctx.pet.title}”: Approve ${s.yes}, No ${s.no}. Read it, approve it, or build on it.`, body, canonical: ctx.canonical && `${ctx.canonical}/solutions/${s.id}` });
}

const ERR = {
  'title-junk': 'That title didn’t look real. Use a few words, or skip this step.',
  junk: 'That didn’t look like a real solution. Please write it in your own words.',
  'description-too-short': 'Describe your solution in a few full sentences (at least 50 characters).',
  'description-missing': 'Describe your solution in a few full sentences (at least 50 characters).',
  'next-steps-junk': 'Next steps need a few words, or leave the box empty.',
  name: 'Use letters only for your name, or leave the box empty.',
  'file-type': 'A file wasn’t a real PDF, PNG or JPG, so it wasn’t added.',
  'file-big': 'Files can be up to 5 MB each. That one wasn’t added.',
  'file-count': 'You can add up to 3 files. The extra ones weren’t added.',
  'file-failed': 'The files didn’t go through. Try again, one at a time.'
};

// One wizard step. opts: { error, blocked, parent, shownName }
function wizardPage(ctx, step, d, o) {
  const opts = o || {};
  const b = esc(ctx.base) + '/solutions';
  const back = step === 1 ? b : `${b}/new/${step - 1}`;
  const errs = [].concat(opts.error || []).map(e => ERR[e]).filter(Boolean);
  const msg = (errs.length ? `<p class="src" role="alert" style="color:var(--dead);max-width:none">${errs.map(esc).join(' ')}</p>` : '')
    + (opts.blocked ? `<p class="src" role="alert" style="color:var(--dead);max-width:none">This can’t be posted here: ${esc(String(opts.blocked).replace(/-/g, ' '))}. Solutions can’t campaign for or against candidates or ballot measures, or single out county staff by name. Elected officials can be named. <a href="/never">The lines this site holds</a>.</p>` : '');
  const building = d.based_on ? `<p class="src" style="max-width:none;border-left:3px solid var(--accent);padding-left:10px">Building on: ${opts.parent ? `<a href="${b}/${esc(opts.parent.id)}">${esc(label(opts.parent))}</a>` : 'another solution'}. Change anything you like. It posts as yours, and the original stays as it is. <a href="${b}/new?fresh=1">Start fresh instead</a></p>` : '';
  const hp = '<div style="position:absolute;left:-9999px" aria-hidden="true"><label>Leave this empty <input name="website" tabindex="-1" autocomplete="off"></label></div>';
  const top = (h) => `${header(ctx, `provide a solution · step ${step} of 3`, h, `For the petition <a href="${esc(ctx.base)}">${esc(ctx.pet.title)}</a>.`)}
<section>
<p><a href="${back}">← Back</a></p>
${building}${msg}`;
  let body;
  if (step === 1) {
    body = `${top('Give your solution a short title (optional)')}
<form method="post" action="${b}/new/1" style="display:grid;gap:8px;max-width:640px">
  <label for="sol-title"><b>Short title</b> <span class="soft">(up to 90 characters)</span></label>
  <input id="sol-title" name="title" maxlength="90" value="${esc(d.title)}" placeholder="Post the check register online every month" style="${FIELD}">
  <p class="src" style="margin:0">This is what people see first in the list. Skip it and the list shows the first words of your description.</p>
  ${hp}${d._start ? `<input type="hidden" name="start" value="1">${d._from ? `<input type="hidden" name="from" value="${esc(d._from)}">` : ''}` : ''}
  <p style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin:6px 0 0"><button type="submit" style="${DARK};font-size:15px">Next: describe it →</button> <button type="submit" name="skip" value="1" style="background:none;border:0;padding:0;color:var(--accent);text-decoration:underline;font-size:15px;cursor:pointer">Skip this step</button></p>
</form>`;
  } else if (step === 2) {
    body = `${top('Describe your solution')}
<form method="post" action="${b}/new/2" enctype="multipart/form-data" style="display:grid;gap:8px;max-width:640px">
  <label for="sol-desc"><b>Description</b> <span class="soft">(needed; at least 50 characters, up to 4,000)</span></label>
  <textarea id="sol-desc" name="description" required minlength="50" maxlength="4000" rows="12" style="${FIELD};font-size:15px">${esc(d.description)}</textarea>
  <p class="src" style="margin:0">What should happen, how it would work, and what it might cost, if you know. Paste links to your sources.</p>
  ${d.files.length ? `<fieldset style="border:1px solid var(--rule);padding:8px 12px"><legend><b>Files added</b></legend>${d.files.map(f => `<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" name="drop" value="${esc(f.fid)}"> <span>Remove ${esc(f.name)} <span class="soft">(${size(f.size)})</span></span></label>`).join('')}</fieldset>` : ''}
  ${d.files.length < 3 ? `<label for="sol-files"><b>Add files</b> <span class="soft">(optional: PDF, PNG or JPG, up to 5 MB each, ${3 - d.files.length} more)</span></label>
  <input id="sol-files" type="file" name="files" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" style="font-size:15px">` : '<p class="src" style="margin:0">That’s 3 files, the most a solution can have. Remove one to add another.</p>'}
  ${hp}
  <p style="margin:6px 0 0"><button type="submit" style="${DARK};font-size:15px">Next: next steps →</button></p>
</form>`;
  } else {
    const preview = { title: d.title, description: d.description, next_steps: d.next_steps, shown_name: opts.shownName || 'A resident', files: d.files, ai: d.ai };
    body = `${top('Next steps, then post')}
<form method="post" action="${b}/new/3" style="display:grid;gap:8px;max-width:640px">
  <label for="sol-next"><b>Next steps</b> <span class="soft">(optional; up to 1,500 characters)</span></label>
  <textarea id="sol-next" name="next_steps" maxlength="1500" rows="6" placeholder="What should happen first, and who should do it?" style="${FIELD};font-size:15px">${esc(d.next_steps)}</textarea>
  <label for="sol-name"><b>Your name</b> <span class="soft">(optional)</span></label>
  <input id="sol-name" name="name" maxlength="60" autocomplete="name" value="${esc(d.name || '')}" style="${FIELD}">
  <p class="src" style="margin:0">Shown as first name and last initial, like “Maria G.” Leave it empty and it says “A resident.”</p>
  <label style="display:flex;gap:8px;align-items:flex-start;margin-top:4px"><input type="checkbox" name="ai" value="1"${d.ai ? ' checked' : ''} style="margin-top:4px"> <span><b>An AI wrote this, or helped write it.</b> <span class="soft">AI agents and AI-helped posts are welcome. Check this so readers know; the solution will say “written with AI.”</span></span></label>
  ${hp}
  <h2 style="margin-top:12px">Preview</h2>
  <div class="issue" style="display:block">
    <b style="font-size:17px">${esc(preview.title || label(preview) || '(add a description in step 2)')}</b>
    <p class="src" style="max-width:none;margin:2px 0 8px">By ${esc(preview.shown_name)}${preview.ai ? ' · <b>written with AI</b>' : ''}${d.based_on ? ' · built on another solution' : ''}</p>
    <div style="white-space:pre-line">${linkify(preview.description)}</div>
    ${d.files.length ? `<p class="src" style="max-width:none">Files: ${d.files.map(f => esc(f.name)).join(' · ')}</p>` : ''}
    ${d.next_steps ? `<p style="margin:8px 0 0"><b>Next steps</b></p><div style="white-space:pre-line">${linkify(d.next_steps)}</div>` : ''}
  </div>
  <p style="display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 0"><button type="submit" name="go" value="post" style="${DARK};font-size:16px;padding:10px 18px">Post solution</button> <button type="submit" name="go" value="preview" style="${LIGHT}">Update preview</button></p>
  <p class="src" style="margin:0">Once it’s posted, anyone can read it, click Approve or No, or build on it. It can’t be edited after; to change it, use Modify and post a new one.</p>
</form>`;
  }
  body += `\n<p class="src" style="max-width:none;margin-top:14px">${NOTE}</p>\n${linesNote}\n</section>`;
  return ctx.wrap({ title: `Provide a solution, step ${step} of 3: ${ctx.pet.title}`, description: `Post a detailed solution to the petition “${ctx.pet.title}”.`, body, canonical: ctx.canonical && ctx.canonical + '/solutions/new' });
}

// The short strip on a petition page: the top solution and a way in.
function strip(base, list) {
  const b = esc(base) + '/solutions';
  if (!list.length) return `<div id="solutions" class="issue" style="display:block;border-left:3px solid var(--accent)"><b>Solutions</b><p style="margin:4px 0 0">No solutions yet. <a href="${b}/new">Provide the first one</a>: a detailed way to get this done.</p></div>`;
  const t = list[0];
  return `<div id="solutions" class="issue" style="display:block;border-left:3px solid var(--accent)"><b>Solutions</b>
<p style="margin:4px 0 0">${t.pinned ? 'Most approved' : 'Newest'}: <a href="${b}/${esc(t.id)}">${esc(label(t))}</a> <span class="soft" style="font-size:13px">· Approve ${t.yes} · No ${t.no}</span></p>
<p class="src" style="max-width:none;margin:4px 0 0"><a href="${b}">See all ${plural(list.length, 'solution')} →</a> · <a href="${b}/new">Provide a solution</a></p></div>`;
}

module.exports = { repoPage, detailPage, wizardPage, strip, label };
