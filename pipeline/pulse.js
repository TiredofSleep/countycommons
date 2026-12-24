#!/usr/bin/env node
// "Any traffic?" in one go: visits, signatures, petitions posted, prints,
// records requests and notes. Run ON THE SERVER:
//   node pipeline/pulse.js [days]        (default 7)
// Totals only. No names, no contact details, nothing about any one visitor.
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return d; } };
const FOUNDER = 'founder-brayden-sanders';
const N = Math.max(1, +process.argv[2] || 7);
const n = (x) => (x || 0).toLocaleString('en-US');

const t = read('traffic.json', { days: {} });
const days = Object.keys(t.days).sort().slice(-N);
const since = days[0] || '';
console.log(`VISITS, last ${days.length} days (UTC; today is part of a day)`);
for (const d of days) { const x = t.days[d]; console.log(`  ${d}  ${n(x.total)} pages, ${n(x.bots)} labeled bots, ${n(x.people)} looked like a browser`); }
const src = {}, step = {};
for (const d of days) {
  for (const [k, v] of Object.entries(t.days[d].peopleBySource || {})) src[k] = (src[k] || 0) + v;
  for (const [k, v] of Object.entries(t.days[d].steps || {})) step[k] = (step[k] || 0) + v.all;
}
console.log('  came from: ' + Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${n(v)}`).join(' · '));

console.log('  (Visits X itself sent say "X/Twitter": 2 ever by 2026-12-24.)');

const P = Object.values(read('priorities.json', { priorities: {} }).priorities);
const signs = [];
for (const p of P) for (const [who, s] of Object.entries(p.supporters || {})) if (who !== FOUNDER) signs.push({ who, at: String(s.at || ''), id: p.id, title: p.title });
signs.sort((a, b) => a.at.localeCompare(b.at));
const recent = signs.filter(s => s.at.slice(0, 10) >= since);
console.log(`\nSIGNATURES, not counting Brayden's: ${signs.length} ever, by ${new Set(signs.map(s => s.who)).size} browsers; ${recent.length} in these days`);
for (const s of signs.slice(-5)) console.log(`  ${s.at.slice(0, 10)}  ${s.title}  (${s.id})`);
const posted = P.filter(p => !/Brayden Sanders|County Commons/.test(p.by || ''));
console.log(`PETITIONS written by someone else: ${posted.length} ever, ${posted.filter(p => String(p.created_at).slice(0, 10) >= since).length} in these days`);
for (const p of posted.slice(-3)) console.log(`  ${String(p.created_at).slice(0, 10)}  ${p.title}  (${p.id})`);
const unsigned = P.filter(p => /Brayden Sanders/.test(p.by || '') && !(p.supporters || {})[FOUNDER]).length;
if (unsigned) console.log(`  ${unsigned} of Brayden's petitions still need founder-sign`);

console.log('\nPRINTS (someone opened the print window; counted since 2026-12-24)');
for (const [k, l] of [['printed_petition', 'petition counts and sign-up sheets'], ['printed_request', 'records requests'], ['printed_letter', 'letters'], ['printed_paperwork', 'paperwork and packets'], ['printed_flyer', 'flyers']]) console.log(`  ${l}: ${n(step[k])}`);
console.log(`  (print pages only opened, mostly by bots: ${n(step.print)})`);
console.log(`DOCUMENTS made with "write your own": ${n(step.document)}`);

const R = Object.values(read('records-requests.json', { requests: {} }).requests);
console.log(`\nRECORDS REQUESTS reported filed: ${R.length} ever, ${R.filter(r => r.filed_at >= since).length} in these days, ${R.filter(r => r.answered_at).length} answered`);

const asks = Object.keys(read('identity-registrations.json', {}).answer_emails || {});
if (asks.length) console.log(`WAITING TO HEAR about an answer: ${asks.length} (see: node pipeline/petition.js answers)`);

let notes = [];
try { notes = fs.readdirSync(path.join(DATA, 'feedback')).filter(f => f.endsWith('.json')).map(f => read('feedback/' + f, {})); } catch (e) { /* none yet */ }
console.log(`NOTES in the "keep this honest" box: ${notes.length} ever, ${notes.filter(r => !r.handled).length} not marked handled, ${notes.filter(r => String(r.id).slice(0, 10) >= since).length} in these days  (read: node pipeline/feedback.js --new)`);
