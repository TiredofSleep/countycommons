// What signing or answering here is, and isn't: a way to gather support, never a
// legal vote. One wording for every form and every printed page.
// Arkansas: Ark. Code 7-9-103 (a registered voter signs "in his or her own proper
// handwriting, and not otherwise") and 7-9-108/109 (in the canvasser's presence).
// Elsewhere the rules differ (Utah allows electronic signatures), so say "most".
const LAW = { url: 'https://codes.findlaw.com/ar/title-7-elections/ar-code-sect-7-9-103/', label: 'Read the law' };
const ballot = (state) => state === 'Utah'
  ? 'Utah lets voters sign a ballot petition electronically, but only on an approved device with a petition worker present. This page is not that.'
  : state === 'Arkansas'
  ? 'In Arkansas, a ballot petition must be signed by hand, by registered voters, in front of the person collecting signatures.'
  : 'A ballot petition is a separate legal process, and in most states it takes ink signatures from registered voters.';

// The way to change that: the petition asking this state to allow e-signatures.
// Ids never change once posted, so look each one up once (and a missing one again after 5 minutes).
const ESIGN = 'state-esign-petitions', found = {};
function change(state, self) {
  if (self === ESIGN || state === 'Utah') return '';
  if (!state) return ` <a href="https://countycommons.us/us/petitions/shared/${ESIGN}">Ask your state to allow e-signatures →</a>`;
  let f = found[state];
  if (!f || (!f.id && Date.now() - f.at > 300000)) {
    let p = null; try { p = require('../priorities').findCampaignCopy(ESIGN, { level: 'state', state }); } catch (e) { /* no store */ }
    f = found[state] = { id: p && p.id, at: Date.now() };
  }
  return f.id ? ` <a href="https://countycommons.us/us/petitions/${f.id}">Ask ${state === 'District of Columbia' ? 'the D.C. Council' : state} to allow e-signatures →</a>` : '';
}

// `self`: the campaign of the petition this form belongs to (it never links to itself).
function box(state, kind, self) {
  const ask = kind === 'question';
  return `<div class="support-note" style="border-left:4px solid var(--accent);background:var(--card);padding:9px 12px;max-width:560px"><b>This gathers ${ask ? 'opinions' : 'support'}. It is not a legal vote.</b>
<p style="margin:3px 0 0;font-size:14.5px;line-height:1.45">${ask ? 'Answering' : 'Signing'} here shows officials ${ask ? 'what people think' : 'how many people want this'}. It can’t elect anyone, pass a law or put anything on the ballot. ${ballot(state)}${state === 'Arkansas' ? ` <a href="${LAW.url}" rel="noopener">${LAW.label} ↗</a>` : ''}${change(state, self)}</p></div>`;
}
const line = (state) => `This gathers support to show your elected officials. It is not a legal vote, and it does not put anything on the ballot. ${ballot(state)}`;
const PRINT = 'Gathered online to show support. This is not a legal vote or a ballot petition.';

module.exports = { box, line, PRINT };
