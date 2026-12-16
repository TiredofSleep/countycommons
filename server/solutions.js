// Solutions — cited proposals filed under a topic question.
//
// A question asks "what should we do about X?" A solution is one person's
// answer: a clear, concise, CITED proposal for how to move forward. Anyone can
// file one; everyone else clicks yes or no on it — no comment threads, no
// debate, just the proposal, its sources, and the count. Ideas compete on the
// strength of their citations and how many people back them, not on rhetoric.
//
// Like priorities, the solution TEXT is public advocacy (meant to be read), but
// who voted yes/no is a private count keyed by the per-sitting participant token,
// never a name. Same charter bright lines: no campaigning, no live ballot
// measures, nothing about non-elected staff — screened in code before it publishes.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const chain = require('./lib/chain');

const STORE = path.join(__dirname, '..', 'data', 'solutions.json');

function load() {
  try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); }
  catch (e) { return { solutions: {} }; }
}
function save(s) {
  const tmp = STORE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}

// Parse the sources box: one citation per line. A line that looks like a URL
// becomes a link; anything else is kept as a plain-text reference. This is how
// "cited" is enforced — at least one non-empty source is required.
function parseCitations(raw) {
  return String(raw || '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 12)
    .map(line => {
      const m = line.match(/https?:\/\/[^\s]+/);
      if (m) {
        const url = m[0].slice(0, 300);
        const label = line.replace(url, '').replace(/[\s|—:-]+$/, '').replace(/^[\s|—:-]+/, '').trim().slice(0, 140);
        return { url, label: label || url.replace(/^https?:\/\/(www\.)?/, '') };
      }
      return { label: line.slice(0, 200) };
    });
}

// File a solution under a question. Returns { id } or { error, flags? }.
// Publishes immediately (like priorities) — bright-line hit is a hard stop.
function file({ tenant, question_id, title, summary, citations, participant, county, ai }) {
  title = String(title || '').trim().slice(0, 160);
  summary = String(summary || '').trim().slice(0, 1200);
  const cites = parseCitations(citations);
  if (!title || !summary) return { error: 'missing' };
  if (!cites.length) return { error: 'uncited' };
  const junk = require('./lib/spam').issueSolutionProblem(title, summary);
  if (junk) return { error: junk };

  const text = title + ' ' + summary;
  const flags = require('./submissions').screen(text, county);
  if (flags.length) return { error: 'bright-line', flags };

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'solution';
  const id = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  const s = load();
  s.solutions[id] = {
    id, tenant, question_id: String(question_id || '').slice(0, 80),
    title, summary, citations: cites,
    ai: !!ai, // the filer said an AI wrote it or helped
    created_at: now,
    // Votes are a map of token -> 'yes' | 'no'. The filer is not auto-counted;
    // filing a proposal isn't the same as voting for it.
    votes: {},
    status: 'open'
  };
  chain.append('solution-filed', { id, question_id });
  save(s);
  return { id };
}

// Click yes or no on a solution. One per participant, changeable (last wins).
// Works for resident-filed solutions AND for the platform's own founding
// solutions (curated in the corpus): if the id isn't a filed record, we create a
// vote-only stub so a curated solution's yes/no count lives in the same store.
function vote(participant, id, value) {
  if (!participant || !['yes', 'no'].includes(value)) return null;
  id = String(id || '').slice(0, 80);
  const s = load();
  let sol = s.solutions[id];
  if (!sol) sol = s.solutions[id] = { id, curated: true, status: 'open', votes: {} };
  if (sol.status !== 'open') return null;
  sol.votes = sol.votes || {};
  sol.votes[participant] = value;
  chain.append('solution-vote', { id, value });
  save(s);
  return tallyOf(sol);
}

// Tally for any id (a filed solution or a curated founding one).
function tallyFor(id) {
  const sol = load().solutions[id];
  return sol ? tallyOf(sol) : { yes: 0, no: 0, net: 0, total: 0 };
}
// How this participant voted on one id, or null.
function myVoteOn(participant, id) {
  if (!participant) return null;
  const sol = load().solutions[id];
  return (sol && sol.votes && sol.votes[participant]) || null;
}

function tallyOf(sol) {
  const vals = Object.values(sol.votes || {});
  const yes = vals.filter(v => v === 'yes').length;
  const no = vals.filter(v => v === 'no').length;
  return { yes, no, net: yes - no, total: yes + no };
}

// Every open solution filed under one question, best-backed first (net yes,
// then yes count, then newest). Each carries its tally and its citations.
function listFor(tenant, question_id) {
  return Object.values(load().solutions)
    .filter(s => s.status === 'open' && !s.curated && s.tenant === tenant && s.question_id === question_id)
    .map(s => {
      const t = tallyOf(s);
      return {
        id: s.id, title: s.title, summary: s.summary, citations: s.citations || [],
        ai: !!s.ai, created_at: s.created_at, yes: t.yes, no: t.no, net: t.net, total: t.total
      };
    })
    .sort((a, b) => b.net - a.net || b.yes - a.yes || String(b.created_at).localeCompare(String(a.created_at)));
}

// How this participant has voted on the solutions under a question: id -> yes/no.
function myVotesFor(participant, tenant, question_id) {
  const out = {};
  if (!participant) return out;
  for (const s of Object.values(load().solutions)) {
    if (s.tenant === tenant && s.question_id === question_id && s.votes && s.votes[participant]) {
      out[s.id] = s.votes[participant];
    }
  }
  return out;
}

function get(id) { return load().solutions[id] || null; }
function remove(id) { const s = load(); if (s.solutions[id]) { delete s.solutions[id]; chain.append('solution-removed', { id }); save(s); } }
function listAll() {
  return Object.values(load().solutions)
    .filter(s => s.status === 'open')
    .map(s => ({ id: s.id, tenant: s.tenant, question_id: s.question_id, title: s.title, ...tallyOf(s), created_at: s.created_at }))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

// ---- The solutions repository under each petition ----
//
// A petition says what residents want. Its repository holds the detailed ways to
// get there: anyone can post one (a short title, a description, files, next
// steps), and everyone else clicks Approve or No. Anyone can also take someone
// else's solution, change it, and post it as their own; the new one says what it
// was built on, and the original never changes.
//
// Same privacy as the votes above: the text is public, who clicked what is a
// private map keyed by the participant token, and only counts are shown. Same
// screens as petitions: the junk filter, then the charter's bright lines.
// Kept in its own file so the issue solutions above are untouched.

const PSTORE = path.join(__dirname, '..', 'data', 'petition-solutions.json');
const DSTORE = path.join(__dirname, '..', 'data', 'solution-drafts.json');
const FILES = path.join(__dirname, '..', 'data', 'solution-files');
const LIMITS = { title: 90, description: 4000, next_steps: 1500, files: 3, fileBytes: 5 * 1024 * 1024 };
const DRAFT_DAYS = 7;

function readJson(f, empty) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return empty(); } }
function writeJson(f, d) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(d, null, 2)); fs.renameSync(tmp, f); }
// Readers share one parsed copy, re-read only when the file changes (petition
// pages show a strip from this store on every view).
let PVIEW = { key: '', d: null };
function pLoad() { return readJson(PSTORE, () => ({ solutions: {} })); }
function pView() {
  let key = '';
  try { const st = fs.statSync(PSTORE); key = st.mtimeMs + ':' + st.size; } catch (e) { return { solutions: {} }; }
  if (key !== PVIEW.key || !PVIEW.d) PVIEW = { key, d: pLoad() };
  return PVIEW.d; // read-only
}
function pSave(d) { writeJson(PSTORE, d); PVIEW = { key: '', d: null }; }

// ---- files: PDF, PNG or JPG, checked by their first bytes, never by the name ----
const FID_RE = /^[a-f0-9]{24}$/;
const KINDS_OF_FILE = { pdf: { type: 'application/pdf', ext: '.pdf' }, png: { type: 'image/png', ext: '.png' }, jpg: { type: 'image/jpeg', ext: '.jpg' } };
function sniff(file) {
  let fd, buf = Buffer.alloc(8);
  try { fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, 8, 0); } catch (e) { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
  if (buf.slice(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}
function filesDir() { fs.mkdirSync(FILES, { recursive: true }); return FILES; }
const diskName = (f) => f.fid + KINDS_OF_FILE[f.kind].ext;
// A display name: ordinary characters only, the checked extension on the end.
function cleanName(name, kind) {
  const base = String(name || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[^A-Za-z0-9 ._()-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'file';
  return base + KINDS_OF_FILE[kind].ext;
}
// Take an uploaded temp file: keep it under a random name if its bytes say PDF,
// PNG or JPG; delete it otherwise. Returns the file record or null.
function keepUpload(tmpPath, originalName) {
  const kind = sniff(tmpPath);
  let size = 0; try { size = fs.statSync(tmpPath).size; } catch (e) { /* gone */ }
  if (!kind || !size || size > LIMITS.fileBytes) { try { fs.unlinkSync(tmpPath); } catch (e) { /* gone */ } return null; }
  const f = { fid: crypto.randomBytes(12).toString('hex'), kind, type: KINDS_OF_FILE[kind].type, name: cleanName(originalName, kind), size };
  fs.renameSync(tmpPath, path.join(filesDir(), diskName(f)));
  return f;
}
function copyStored(f) {
  const g = { ...f, fid: crypto.randomBytes(12).toString('hex') };
  try { fs.copyFileSync(path.join(filesDir(), diskName(f)), path.join(FILES, diskName(g))); return g; } catch (e) { return null; }
}
function dropFile(f) { if (f && FID_RE.test(f.fid) && KINDS_OF_FILE[f.kind]) { try { fs.unlinkSync(path.join(FILES, diskName(f))); } catch (e) { /* gone */ } } }
function filePath(f) { return f && FID_RE.test(f.fid) && KINDS_OF_FILE[f.kind] ? path.join(FILES, diskName(f)) : null; }

// ---- screens ----
// Junk first (scanners post "1" and database probes), then the bright lines:
// no campaigning, no live ballot measures, nothing naming non-elected staff.
function screenSolution({ title, description, next_steps }, county, stage) {
  const spam = require('./lib/spam');
  const junk = stage < 2 ? spam.solutionTitleProblem(title) : spam.solutionProblem(title, description, stage >= 3 ? next_steps : '');
  if (junk) return { error: junk };
  if (stage < 2) return null;
  // Screen the words, not the county's own name ("Crook County" isn't an accusation).
  const nameRe = county && county.name ? new RegExp(county.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
  const text = [title, description, stage >= 3 ? next_steps : ''].join(' ').replace(nameRe || /$^/, 'the county');
  const flags = require('./submissions').screen(text, county);
  return flags.length ? { error: 'bright-line', flags } : null;
}

function clip(d) {
  return {
    title: String(d.title || '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.title),
    description: String(d.description || '').replace(/\r\n?/g, '\n').trim().slice(0, LIMITS.description),
    next_steps: String(d.next_steps || '').replace(/\r\n?/g, '\n').trim().slice(0, LIMITS.next_steps)
  };
}

// Post a solution to a petition. Returns { id } or { error, flags? }.
// d: { petition_id, title, description, next_steps, files, based_on, shown_name }
function postForPetition(d, county) {
  const pid = String(d.petition_id || '').slice(0, 80);
  if (!pid) return { error: 'missing' };
  const c = clip(d);
  if (!c.description) return { error: 'description-missing' };
  const bad = screenSolution(c, county, 3);
  if (bad) return bad;
  const s = pLoad();
  const parent = d.based_on && s.solutions[d.based_on] && s.solutions[d.based_on].status === 'open' && s.solutions[d.based_on].petition_id === pid ? d.based_on : null;
  const words = (c.title || c.description).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'solution';
  let id;
  do { id = `${words}-${crypto.randomBytes(3).toString('hex')}`; } while (s.solutions[id]);
  s.solutions[id] = {
    id, petition_id: pid, ...c,
    files: (d.files || []).filter(f => f && FID_RE.test(f.fid) && KINDS_OF_FILE[f.kind]).slice(0, LIMITS.files),
    based_on: parent,
    shown_name: String(d.shown_name || '').slice(0, 40) || null,
    ai: !!d.ai, // the poster said an AI wrote it or helped
    created_at: new Date().toISOString(),
    status: 'open',
    // participant token -> 'yes' | 'no'. Private; only counts are shown.
    approvals: {}
  };
  // Chain first, store second. Never a participant id in the log.
  chain.append('petition-solution', { id, petition_id: pid, based_on: parent });
  pSave(s);
  return { id };
}

function approvalTally(sol) {
  const v = Object.values(sol.approvals || {});
  return { yes: v.filter(x => x === 'yes').length, no: v.filter(x => x === 'no').length };
}
function publicOf(sol) {
  const t = approvalTally(sol);
  return {
    id: sol.id, petition_id: sol.petition_id, title: sol.title, description: sol.description, next_steps: sol.next_steps,
    files: (sol.files || []).map(f => ({ fid: f.fid, name: f.name, type: f.type, kind: f.kind, size: f.size })),
    based_on: sol.based_on || null, shown_name: sol.shown_name || 'A resident', ai: !!sol.ai, created_at: sol.created_at, yes: t.yes, no: t.no
  };
}
function getPetitionSolution(sid) {
  const sol = pView().solutions[String(sid || '')];
  return sol && sol.status === 'open' ? publicOf(sol) : null;
}
// The repository's order: the one with the most Approvals is pinned first
// (ties go to the newest; it needs at least one), then everything else, newest first.
function listForPetition(pid) {
  const all = Object.values(pView().solutions).filter(x => x.status === 'open' && x.petition_id === pid).map(publicOf)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  let top = null;
  for (const x of all) if (x.yes >= 1 && (!top || x.yes > top.yes)) top = x;
  return top ? [{ ...top, pinned: true }, ...all.filter(x => x !== top)] : all;
}
function childrenOf(sid) {
  return Object.values(pView().solutions).filter(x => x.status === 'open' && x.based_on === sid).map(publicOf)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

// Approve or No. Last click wins; clicking the same choice again clears it.
function approve(participant, sid, value) {
  if (!participant || !['yes', 'no'].includes(value)) return null;
  const s = pLoad();
  const sol = s.solutions[String(sid || '')];
  if (!sol || sol.status !== 'open') return null;
  sol.approvals = sol.approvals || {};
  const was = sol.approvals[participant];
  if (was === value) delete sol.approvals[participant]; else sol.approvals[participant] = value;
  chain.append('petition-solution-approval', { id: sol.id, value: was === value ? 'clear' : value });
  pSave(s);
  return { ...approvalTally(sol), mine: sol.approvals[participant] || null };
}
function myApproval(participant, sid) {
  if (!participant) return null;
  const sol = pView().solutions[String(sid || '')];
  return (sol && sol.approvals && sol.approvals[participant]) || null;
}

// Take a solution down (spam, a bright-line problem). Operator only, from
// pipeline/petition.js. It leaves every list; its files are deleted.
function removePetitionSolution(sid, by) {
  const s = pLoad();
  const sol = s.solutions[String(sid || '')];
  if (!sol || sol.status !== 'open') return false;
  chain.append('owner-action', { by: by || 'operator', what: `removed petition solution ${sol.id}` });
  for (const f of sol.files || []) dropFile(f);
  sol.status = 'removed'; sol.files = []; sol.removed_at = new Date().toISOString();
  pSave(s);
  return true;
}

// ---- drafts: the wizard's work in progress, kept here so files survive between steps ----
const dKey = (participant, pid) => `${participant}:${pid}`;
function dLoad() {
  const d = readJson(DSTORE, () => ({ drafts: {} }));
  // Drafts nobody finished in a week are dropped, with their files.
  const cut = new Date(Date.now() - DRAFT_DAYS * 864e5).toISOString();
  for (const [k, x] of Object.entries(d.drafts)) if (String(x.updated_at) < cut) { for (const f of x.files || []) dropFile(f); delete d.drafts[k]; }
  return d;
}
function getDraft(participant, pid) {
  if (!participant) return null;
  return readJson(DSTORE, () => ({ drafts: {} })).drafts[dKey(participant, pid)] || null;
}
function blankDraft(pid) { return { petition_id: pid, title: '', description: '', next_steps: '', name: '', ai: false, files: [], based_on: null }; }
// Start fresh, or prefilled from another solution (its text, and copies of its files).
// A draft to show on a GET, without saving anything: crawlers follow the
// "Provide a solution" and "Modify" links, so a draft is only stored once a step is submitted.
function previewDraft(pid, fromSid) {
  const x = blankDraft(pid);
  const src = fromSid ? pView().solutions[fromSid] : null;
  if (src && src.status === 'open' && src.petition_id === pid) Object.assign(x, { title: src.title || '', description: src.description || '', next_steps: src.next_steps || '', based_on: src.id, _from: src.id });
  return x;
}
function startDraft(participant, pid, fromSid) {
  const d = dLoad();
  const old = d.drafts[dKey(participant, pid)];
  if (old) for (const f of old.files || []) dropFile(f);
  const x = blankDraft(pid);
  const src = fromSid ? pView().solutions[fromSid] : null;
  if (src && src.status === 'open' && src.petition_id === pid) {
    Object.assign(x, { title: src.title || '', description: src.description || '', next_steps: src.next_steps || '', based_on: src.id });
    x.files = (src.files || []).map(copyStored).filter(Boolean);
  }
  x.updated_at = new Date().toISOString();
  d.drafts[dKey(participant, pid)] = x;
  writeJson(DSTORE, d);
  return x;
}
// Change a draft. patch may set title/description/next_steps/name, add files, or drop file ids.
function saveDraft(participant, pid, patch) {
  const d = dLoad();
  const x = d.drafts[dKey(participant, pid)] || blankDraft(pid);
  const c = clip({ ...x, ...patch });
  Object.assign(x, c);
  if (patch.name !== undefined) x.name = String(patch.name || '').trim().slice(0, 60);
  if (patch.ai !== undefined) x.ai = !!patch.ai;
  if (patch.drop && patch.drop.length) { x.files = x.files.filter(f => { if (patch.drop.includes(f.fid)) { dropFile(f); return false; } return true; }); }
  const room = Math.max(0, LIMITS.files - x.files.length);
  const add = patch.add || [];
  for (const f of add.slice(room)) dropFile(f); // over the limit: not kept
  x.files = x.files.concat(add.slice(0, room));
  x.updated_at = new Date().toISOString();
  d.drafts[dKey(participant, pid)] = x;
  writeJson(DSTORE, d);
  return { draft: x, overflow: Math.max(0, add.length - room) };
}
// Posted: the draft goes, its files now belong to the solution.
function clearDraft(participant, pid, keepFiles) {
  const d = dLoad();
  const x = d.drafts[dKey(participant, pid)];
  if (!x) return;
  if (!keepFiles) for (const f of x.files || []) dropFile(f);
  delete d.drafts[dKey(participant, pid)];
  writeJson(DSTORE, d);
}

module.exports = { previewDraft,
  file, vote, tallyFor, myVoteOn, listFor, myVotesFor, get, remove, listAll, parseCitations,
  // petition repositories
  LIMITS, FILES_DIR: FILES, filesDir, keepUpload, filePath, screenSolution, postForPetition, getPetitionSolution, listForPetition, childrenOf,
  approve, myApproval, removePetitionSolution, getDraft, startDraft, saveDraft, clearDraft
};
