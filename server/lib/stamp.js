// The stamp on every printed document: a reference number officials can sort
// and track by, the live count of residents who agree (at the moment it's
// printed), and a QR code to the public page where anyone can see the count,
// the towns, and every document generated for the same ask. One ask, one
// reference number: a hundred letters about it file under one heading.
const { esc } = require('./corpus');

const SHORT = { 'clean-water-online': 'WATER', 'open-checkbook': 'CHECKBOOK', 'grants-online': 'GRANTS', 'data-center-conditions': 'DATACENTER', 'petitions-heard': 'PETITIONS' };
const ref = (c, campId, kind) => `CC-${c.st}-${c.geoid}-${SHORT[campId] || String(campId).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 14)}${kind ? '-' + kind : ''}`;
const url = (c, campId) => `https://countycommons.us/us/${c.st.toLowerCase()}/${c.slug}/ask/${campId}`;

// The count and the towns (a town shows only with 3 or more signers, so no one stands out).
function tally(c, campId) {
  const A = require('./asks'), P = require('../priorities');
  const ex = A.existing(c, campId);
  const p = ex ? P.getPublic(ex.id) : null;
  const towns = p ? (p.towns || []).filter(([, n]) => n >= 3) : [];
  return { n: p ? p.support : 0, towns, goal: p ? p.goal : null };
}

const qr = (target) => require('qrcode').toString(target, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });

const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

// The printed block. qrSvg is optional (the page still works without it).
function block(c, campId, qrSvg, kind) {
  const t = tally(c, campId);
  const count = t.n
    ? `As of ${today()}, <b>${t.n.toLocaleString('en-US')}</b> resident${t.n === 1 ? '' : 's'} of ${esc(c.name)} ${t.n === 1 ? 'has' : 'have'} signed the petition for this${t.towns.length ? `, from ${t.towns.map(([w, n]) => `${esc(w)} (${n})`).join(', ')}` : ''}. Signatures are counted, not verified.`
    : `As of ${today()}, the petition for this is open for ${esc(c.name)} residents to sign.`;
  return `<div style="display:flex;gap:14px;align-items:center;border-top:1px solid #999;margin-top:14px;padding-top:10px;font-size:13px;line-height:1.4">
${qrSvg ? `<div style="width:1.05in;height:1.05in;flex:none">${qrSvg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>` : ''}
<div><b>Reference: ${esc(ref(c, campId, kind))}</b><br>${count}<br>Scan to see the live count, the towns, and every document about this ask: ${esc(url(c, campId).replace(/^https:\/\//, ''))}</div></div>`;
}

module.exports = { ref, url, tally, qr, block, SHORT };
