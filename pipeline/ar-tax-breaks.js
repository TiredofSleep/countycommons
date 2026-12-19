#!/usr/bin/env node
// Every Arkansas sales tax break, from DFA's biennial report on state tax
// exemptions (Act 819 of 2019), sorted by who can use it.
//   node pipeline/ar-tax-breaks.js <report.pdf> [--url <where the PDF lives>]
// Needs pdftotext (poppler/xpdf). The cost table is read in -table mode (the
// -layout text misaligns numbers); descriptions are read in -layout mode and
// split into the page's two columns. Groups (who can use it) are kept by name
// from the last build, so a new report only needs the new items sorted.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'research', 'ar-sales-tax-breaks.json');
const pdf = process.argv[2]; if (!pdf) { console.error('usage: node pipeline/ar-tax-breaks.js <report.pdf> [--url <url>]'); process.exit(1); }
const ui = process.argv.indexOf('--url'), url = ui > -1 ? process.argv[ui + 1] : null;
const text = (mode) => execFileSync('pdftotext', [mode, pdf, '-'], { encoding: 'latin1', maxBuffer: 1 << 26 });

// 1. The cost table.
const T = text('-table').split(/\r?\n/);
const s = T.findIndex(l => /Table 1: Estimated Value/.test(l));
const rows = []; let sec = '';
for (let i = s; i < T.length; i++) {
  const l = T[i]; if (/^\s*cbe: cannot be estimated/.test(l)) break;
  const h = l.match(/^\s+([A-Z][A-Z /&]+EXEMPTIONS|CREDITS AND REFUNDS)\s*$/); if (h) { sec = h[1].trim(); continue; }
  const m = l.match(/^(\d+)\)\s+(.+?)\s{2,}((?:<\s*0\.1|cbe|[\d.]+)(?:\s+(?:<\s*0\.1|cbe|[\d.]+)){5})\s*$/);
  if (m) { const v = m[3].match(/<\s*0\.1|cbe|[\d.]+/g); rows.push({ n: +m[1], section: sec, name: m[2].replace(/\s*\*$/, '').trim(), fy: v.map(x => x.replace(/\s+/g, '')) }); }
  else if (/^\d+\)/.test(l)) console.warn('could not read:', l.trim());
}
// 2. Descriptions (two columns per page).
let body = '';
for (const pg of text('-layout').split('\f')) {
  if (!/Sales and Use Tax/.test(pg) || /Table 1/.test(pg) || !/Ark\. ?Code/.test(pg)) continue;
  const L = pg.split(/\r?\n/), cut = 58;
  const col = (f) => L.map(f).filter(l => !/^\d{1,2}$/.test(l)).join('\n'); // drop page numbers
  body += col(l => l.slice(0, cut).trim()) + '\n' + col(l => l.slice(cut).trim()) + '\n';
}
const desc = {};
for (const p of body.split(/\n(?=\d{1,3}\)\s)/)) {
  const m = p.match(/^(\d{1,3})\)\s+([\s\S]*)/); if (!m || desc[+m[1]]) continue;
  desc[+m[1]] = m[2].replace(/\n[A-Z /&]+EXEMPTIONS\n[\s\S]*$/, '').replace(/\s+/g, ' ').trim()
    .replace(/[\uFFFD\xA7]/g, '§').replace(/\s*\d{0,2}\s*Arkansas Tax Exemptions January \d{4}: Sales and Use Tax\s*/g, ' ')
    .replace(/\s*CREDITS AND REFUNDS\s*$/, '').trim().replace(/\s\d{1,2}$/, '').trim();
}
// 3. Keep groups from the last build.
let old = {}; try { for (const x of JSON.parse(fs.readFileSync(OUT, 'utf8')).items) old[x.name] = x.group; } catch (e) { /* first build */ }
const items = rows.map(r => {
  const d = desc[r.n] || ''; const c = d.match(/^(Ark\. ?Code Ann\.\s*§\s*.*?)\s(?=(?:Exempts|Reduced|Sales|Allowance|Retention|Investment|Effective|Hospital|Public|The|A|An|Act \d+ of \d{4} Exempts)\b)/);
  return { n: r.n, section: r.section, name: r.name, fy25: r.fy[0], fy26: r.fy[1], cite: c ? c[1].trim() : '', text: c ? d.slice(c[0].length).trim() : d, group: old[r.name] || null };
});
const unsorted = items.filter(x => !x.group).map(x => x.n + ') ' + x.name);
fs.writeFileSync(OUT, JSON.stringify({ built: new Date().toISOString().slice(0, 10), source: url || (old && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).source : ''), items }, null, 1) + '\n');
console.log(`${items.length} breaks written to ${path.relative(ROOT, OUT)}${unsorted.length ? `\nnot yet sorted (set "group"): \n  ${unsorted.join('\n  ')}` : ''}`);
