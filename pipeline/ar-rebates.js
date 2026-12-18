// Every Arkansas county's sales tax rebates, from the state's own monthly
// "Local Distribution by NAICS" reports (one CSV per county per month, linked
// from https://dfa-localtaxes.ark.org/). Writes data/research/ar-county-rebates.json
// for /us/research/sales-tax-clawbacks.
//
//   node pipeline/ar-rebates.js --dir <folder>          use CSVs already saved there
//   node pipeline/ar-rebates.js --dir <folder> --fetch  download what's missing first (one at a time)
//
// Files are named n<code>-<YYYY-MM>.csv. County codes are <county number>00, four digits
// (Arkansas County 100 … Yell County 7500), from DFA's local distribution report.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const COUNTIES = ['ARKANSAS', 'ASHLEY', 'BAXTER', 'BENTON', 'BOONE', 'BRADLEY', 'CALHOUN', 'CARROLL', 'CHICOT', 'CLARK', 'CLAY', 'CLEBURNE', 'CLEVELAND', 'COLUMBIA', 'CONWAY', 'CRAIGHEAD', 'CRAWFORD', 'CRITTENDEN', 'CROSS', 'DALLAS', 'DESHA', 'DREW', 'FAULKNER', 'FRANKLIN', 'FULTON', 'GARLAND', 'GRANT', 'GREENE', 'HEMPSTEAD', 'HOT SPRING', 'HOWARD', 'INDEPENDENCE', 'IZARD', 'JACKSON', 'JEFFERSON', 'JOHNSON', 'LAFAYETTE', 'LAWRENCE', 'LEE', 'LINCOLN', 'LITTLE RIVER', 'LOGAN', 'LONOKE', 'MADISON', 'MARION', 'MILLER', 'MISSISSIPPI', 'MONROE', 'MONTGOMERY', 'NEVADA', 'NEWTON', 'OUACHITA', 'PERRY', 'PHILLIPS', 'PIKE', 'POINSETT', 'POLK', 'POPE', 'PRAIRIE', 'PULASKI', 'RANDOLPH', 'SALINE', 'SCOTT', 'SEARCY', 'SEBASTIAN', 'SEVIER', 'SHARP', 'ST. FRANCIS', 'STONE', 'UNION', 'VAN BUREN', 'WASHINGTON', 'WHITE', 'WOODRUFF', 'YELL'];
const title = (s) => s.toLowerCase().replace(/(^|[\s.])([a-z])/g, (m, a, b) => a + b.toUpperCase()) + ' County';

const dirIdx = process.argv.indexOf('--dir');
const DIR = dirIdx > 0 ? process.argv[dirIdx + 1] : null;
if (!DIR) { console.error('Usage: node pipeline/ar-rebates.js --dir <folder> [--fetch]'); process.exit(1); }
const FROM = '2024-12', TO = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const months = []; for (let m = FROM; m <= TO;) { months.push(m); const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; }
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return `${y}${String(m).padStart(2, '0')}${new Date(Date.UTC(y, m, 0)).getUTCDate()}`; };
const url = (code, ym) => `https://d3n25fo6bf9892.cloudfront.net/dfa/localtaxes/ARP/Out/LOCNAC/LocalDistributionByNAICS.${code}.${lastDay(ym)}.csv`;
// Downloaded with plain curl, which the state's file host serves; Node's bare client gets a 403, and we don't dress it up to get past that.
const get = (u) => { try { return require('child_process').execFileSync('curl', ['-sf', u], { encoding: 'utf8', maxBuffer: 1 << 24 }); } catch (e) { return null; } };

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  if (process.argv.includes('--fetch')) {
    for (let i = 0; i < COUNTIES.length; i++) for (const ym of months) {
      const code = String((i + 1) * 100).padStart(4, '0'), f = path.join(DIR, `n${code}-${ym}.csv`);
      if (fs.existsSync(f) && fs.statSync(f).size) continue;
      const t = await get(url(code, ym)); if (t) fs.writeFileSync(f, t);
      await new Promise(r => setTimeout(r, 200));
    }
  }
  const counties = []; const gaps = [];
  COUNTIES.forEach((nm, i) => {
    const code = String((i + 1) * 100).padStart(4, '0');
    const c = { code, name: title(nm), months: 0, y2025: { gross: 0, reb: 0, aud: 0 }, bigLine: null, bigAudit: null, installments: [] };
    for (const ym of months) {
      const f = path.join(DIR, `n${code}-${ym}.csv`);
      if (!fs.existsSync(f)) { gaps.push(`${c.name} ${ym}`); continue; }
      c.months++;
      for (const x of fs.readFileSync(f, 'utf8').split(/\r?\n/).map(l => l.split(','))) {
        if (x[0] !== code) continue;
        const total = +x[5] || 0, reb = +x[6] || 0, aud = +x[7] || 0;
        if (/Other Adjustments/.test(x[2])) { if (total) c.installments.push([ym, total]); continue; }
        if (ym.startsWith('2025')) { c.y2025.gross += total - reb; c.y2025.reb += reb; c.y2025.aud += aud; } // "Total" is already net of rebates
        const naics = [x[1], x[2]].filter(Boolean).join(' ').replace(/^Other NAICS/, 'NAICS');
        if (!c.bigLine || reb < c.bigLine.reb) c.bigLine = { ym, naics, reb };
        if (aud < 0 && (!c.bigAudit || aud < c.bigAudit.aud)) c.bigAudit = { ym, naics, aud };
      }
    }
    for (const k of Object.keys(c.y2025)) c.y2025[k] = Math.round(c.y2025[k] * 100) / 100;
    counties.push(c);
  });
  const out = { period: `${months[0]} through ${months[months.length - 1]}`, built: new Date().toISOString().slice(0, 10), source: 'https://dfa-localtaxes.ark.org/', missing: gaps.length ? `No report found for ${gaps.length} county-months (${[...new Set(gaps.map(g => g.replace(/ \d{4}-\d{2}$/, '')))].join(', ')}).` : '', counties };
  fs.mkdirSync(path.join(ROOT, 'data', 'research'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'research', 'ar-county-rebates.json'), JSON.stringify(out, null, 1) + '\n');
  const tot = counties.reduce((a, c) => (a.r += c.y2025.reb, a.g += c.y2025.gross, a), { r: 0, g: 0 });
  console.log(`${counties.filter(c => c.months).length} counties · ${out.period} · 2025 rebates ${Math.round(-tot.r).toLocaleString('en-US')} of ${Math.round(tot.g).toLocaleString('en-US')} · gaps ${gaps.length}`);
}
main();
