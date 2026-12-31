#!/usr/bin/env node
// Run ON THE SERVER (data/priorities.json and the identity files live there).
// County Commons has no sign-in: the steps a host once did in a web admin are
// done here by the operator. Every outcome is cited and lands in the public
// activity log, exactly as before.
//
//   node pipeline/petition.js find "<words>"            # search open petitions by title or id
//   node pipeline/petition.js show <id>                  # count, goal, timeline
//   node pipeline/petition.js packet <id> > packet.html  # printable copy for delivery (the only place names appear)
//   node pipeline/petition.js outcome <id> <delivered|answered|acted> <YYYY-MM-DD> "<what happened>" [source-url] ["source label"]
//   node pipeline/petition.js undo <id>                  # remove the most recent outcome (a mis-entry)
//   node pipeline/petition.js remove <id>                # take a petition down (spam, a bright-line problem)
//   node pipeline/petition.js answers [--told <id>]       # who asked to be emailed about an answer, and which have one; --told deletes the address once emailed
//   node pipeline/petition.js seed-solution <id>         # copy its curated "A way forward" into its solutions repository
//   node pipeline/petition.js solution-remove <sid>      # take a posted solution down (spam, a bright-line problem)
//   node pipeline/petition.js issue-solution-junk [--apply]  # list (then remove) issue solutions that fail the junk screen
//   node pipeline/petition.js campaign-sync <campaign> [--apply]  # re-word a state campaign's copies from config/campaigns.json (only copies no one but the founder has signed)
const P = require('../server/priorities');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const [cmd, id, ...rest] = process.argv.slice(2);
const need = (p) => { if (!p) { console.error('No petition with id ' + id); process.exit(1); } return p; };

if (cmd === 'find') {
  const q = [id, ...rest].join(' ').toLowerCase();
  const hits = P.allPublic().filter(p => (p.title + ' ' + p.id).toLowerCase().includes(q)).sort((a, b) => b.support - a.support).slice(0, 30);
  for (const p of hits) console.log(`${p.support}\t${p.tenant}\t${p.id}\t${p.title.slice(0, 80)}`);
  if (!hits.length) console.log('No match.');
} else if (cmd === 'show') {
  const p = need(P.getPublic(id));
  console.log(`${p.title}\nTo: ${p.to || '(the governing body)'}\nWhere: ${p.tenant} · level ${p.level}\nSigned: ${p.support}${p.goal ? ' of ' + p.goal : ''} · phase ${p.phase}`);
  for (const e of p.timeline) console.log(`  ${e.at} ${e.stage}: ${e.note}${e.source ? ' (' + (e.source.url || e.source.label) + ')' : ''}`);
} else if (cmd === 'packet') {
  const p = need(P.getPublic(id));
  const k = require('../server/tally').petitionPacket(id);
  const today = new Date().toISOString().slice(0, 10);
  process.stdout.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Petition for delivery — ${esc(p.title)}</title>
<style>body{font-family:Georgia,serif;max-width:7.5in;margin:0 auto;padding:.5in .4in;color:#111}h1{font-size:26px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left;font-size:14px}.small{font-size:12.5px;color:#333}</style></head><body>
<p class="small">PETITION · prepared ${today}</p><h1>${esc(p.title)}</h1>
<p><b>To:</b> ${esc(p.to || 'the governing body')}</p>
<p><b>From:</b> ${k.total} people who signed at County Commons, started ${esc(String(p.created_at).slice(0, 10))}.</p>
<p style="white-space:pre-line">${esc(p.why)}</p>
<h2 style="font-size:18px">Signatures by town</h2><table><tbody>${k.by_town.map(([t, n]) => `<tr><td>${esc(t)}</td><td style="text-align:right">${n}</td></tr>`).join('')}</tbody></table>
<h2 style="font-size:18px">Signers who asked to be named (${k.names.length})</h2>
${k.names.length ? `<table><thead><tr><th>Name</th><th>Town</th><th>Street address</th><th>Checked as local</th></tr></thead><tbody>${k.names.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.town)}</td><td>${esc(x.address)}</td><td>${x.local === 'street' ? 'street address' : x.local === 'zip' ? 'ZIP code' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="small">None asked to be named; all are counted by town above.</p>'}
<p class="small" style="margin-top:.3in">${require('../server/lib/support').PRINT} How it was counted: one signature per browser, as typed by each signer, not verified against voter rolls. ${k.duplicates_removed} duplicate${k.duplicates_removed === 1 ? '' : 's'} (same email, phone, or name and town) removed. Names appear only for signers who checked the box to be named.</p>
</body></html>\n`);
} else if (cmd === 'outcome') {
  need(P.getPublic(id));
  const [stage, at, note, url, label] = rest;
  const r = P.addOutcome(id, { stage, at, note, source: { url, label }, by: 'County Commons' });
  console.log(r.ok ? `Recorded: ${stage} on ${at}.` : `Not recorded: ${r.error} (stage must be delivered, answered or acted).`);
} else if (cmd === 'undo') {
  need(P.get(id)); const r = P.undoOutcome(id); console.log(r.ok ? 'Removed the most recent outcome.' : 'Nothing to undo.');
} else if (cmd === 'remove') {
  need(P.get(id)); P.remove(id); try { require('../server/lib/chain').append('owner-action', { by: 'operator', what: `removed petition ${id}` }); } catch (e) { /* log optional */ }
  console.log('Removed.');
} else if (cmd === 'solution') {
  // node pipeline/petition.js solution <id> <file.json>   ({ text, src:[{label,url}], by })  or  solution <id> clear
  need(P.get(id)); const sol = rest[0] === 'clear' ? null : JSON.parse(require('fs').readFileSync(rest[0], 'utf8'));
  P.setSolution(id, sol); console.log(sol ? 'Solution posted.' : 'Solution cleared.');
} else if (cmd === 'campaign-sync') {
  // A petition someone else signed keeps the words they signed; only founder-only copies change.
  const apply = rest.includes('--apply');
  const camp = (require('../config/campaigns.json').campaigns || []).find(c => c.id === id);
  if (!camp || !camp.states) { console.error('No campaign with per-state text: ' + id); process.exit(1); }
  const fill = (s, st) => String(s).replace(/\{state\}/g, st);
  const sub = require('../server/submissions'), spam = require('../server/lib/spam');
  let n = 0;
  for (const [state, own] of Object.entries(camp.states)) {
    const hit = P.findCampaignCopy(camp.id, { level: 'state', state }); if (!hit) continue;
    const p = P.get(hit.id || hit); if (!p) continue;
    const title = fill(own.title || camp.title, state), why = fill(own.why || camp.why, state), src = own.src || camp.src;
    if (p.title === title && p.why === why && JSON.stringify(p.src || null) === JSON.stringify(src || null)) continue;
    const others = Object.keys(p.supporters || {}).filter(k => k !== 'founder-brayden-sanders');
    if (others.length) { console.log(`kept ${p.id} (${state}): ${others.length} other signer(s)`); continue; }
    const flags = spam.petitionProblem(title, why) ? [spam.petitionProblem(title, why)] : sub.screen(title + ' ' + why, { name: state, state });
    if (flags.length) { console.log(`blocked ${p.id} (${state}): ${flags.join(', ')}`); continue; }
    if (apply) P.reword(p.id, { title, why, src });
    console.log(`${apply ? 'reworded' : 'would reword'} ${p.id} (${state})`); n++;
  }
  console.log(`${apply ? 'reworded' : 'would reword'} ${n}`);
} else if (cmd === 'answers') {
  const I = require('../server/identity');
  if (id === '--told') { console.log(I.answerTold(rest[0]) ? 'Done. The address is deleted.' : 'No address is waiting for that petition.'); process.exit(0); }
  const S = require('../server/solutions'), asks = Object.entries(I.answerAsks());
  if (!asks.length) console.log('No one is waiting to hear.');
  for (const [pid, a] of asks) {
    const p = P.getPublic(pid);
    if (!p) { console.log(`PETITION REMOVED  ${pid}  (clear it with --told)`); continue; }
    const ans = p.solution || S.listForPetition(pid).length ? 'has an answer on the page' : ['answered', 'acted'].includes(p.phase) ? 'officials answered' : '';
    console.log(`${ans ? 'TELL THEM (' + ans + ')' : 'waiting'}  ${pid}\n  ${p.title}\n  ${ans ? 'write to: ' + a.email : 'asked ' + a.asked.slice(0, 10)}`);
  }
} else if (cmd === 'founder-sign') {
  // node pipeline/petition.js founder-sign   — signs Brayden Sanders on every open petition he started (by field names him)
  const FOUNDER = 'founder-brayden-sanders';
  try { require('../server/identity').register(FOUNDER, { name: 'Brayden Sanders', city: 'Arkadelphia, Arkansas' }); } catch (e) { console.log('identity note:', e.message); }
  const all = Object.values(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'priorities.json'), 'utf8')).priorities);
  const ids = all.filter(p => /Brayden Sanders/.test(p.by || '')).map(p => p.id);
  const n = P.bulkSupport(FOUNDER, ids, { town: 'Arkadelphia, Arkansas', deliver: true, show: P.shownName('Brayden Sanders') });
  console.log(`Signed ${n} of ${ids.length} petitions he started.`);
} else if (cmd === 'seed-solution') {
  // The curated answer (set with `solution`) becomes the first entry in the
  // petition's solutions repository, posted by County Commons, sources listed.
  const p = need(P.get(id));
  if (!p.solution || !p.solution.text) { console.error('That petition has no curated solution. Set one first: node pipeline/petition.js solution <id> <file.json>'); process.exit(1); }
  const S = require('../server/solutions');
  const src = (p.solution.src || []).map(x => `${x.label || x.url} (${x.url})`).join(' · ');
  const r = S.postForPetition({ petition_id: id, title: '', description: p.solution.text + (src ? '\n\nSources: ' + src : ''), shown_name: 'County Commons' });
  console.log(r.id ? `Posted to the repository as ${r.id}.` : `Not posted: ${r.error}${r.flags ? ' (' + r.flags.join(', ') + ')' : ''}.`);
} else if (cmd === 'issue-solution-junk') {
  // Solutions filed under issue questions before they had a junk screen (Oct-Nov 2026 bots).
  const S = require('../server/solutions'); const spam = require('../server/lib/spam');
  const bad = S.listAll().map(x => S.get(x.id)).filter(x => x && !x.curated && x.status === 'open' && spam.issueSolutionProblem(x.title, x.summary));
  for (const x of bad) console.log(x.id, '|', x.tenant, '|', JSON.stringify(x.title).slice(0, 40));
  if (id !== '--apply') { console.log(bad.length + ' would be removed. Add --apply to remove them.'); process.exit(0); }
  for (const x of bad) S.remove(x.id); // each logged to the public chain as solution-removed
  console.log('Removed ' + bad.length + ' junk issue solutions.');
} else if (cmd === 'solution-remove') {
  const S = require('../server/solutions');
  const sol = S.getPetitionSolution(id);
  if (!sol) { console.error('No open solution with id ' + id); process.exit(1); }
  S.removePetitionSolution(id, 'operator'); // logged to the public chain as an owner action
  console.log(`Removed "${(sol.title || sol.description).slice(0, 60)}" from petition ${sol.petition_id}.`);
} else {
  console.log(require('fs').readFileSync(__filename, 'utf8').split('\n').slice(1, 15).join('\n'));
}
