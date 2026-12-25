// Reads the Census of Governments 2022 individual unit file (one record per
// government per item) into one tidy record per government. Shared by
// pipeline/national-local.js and pipeline/towns.js.
//   const { units, record } = require('./lib-cog')(cogDir);
const fs = require('fs');
const path = require('path');

module.exports = function parse(cogDir) {
  const pid = {};
  for (const l of fs.readFileSync(path.join(cogDir, 'Fin_PID_2022.txt'), 'latin1').split(/\r?\n/)) {
    if (l.length < 120) continue;
    pid[l.slice(0, 12)] = { name: l.slice(12, 76).trim(), pop: +l.slice(116, 125) || null };
  }
  // purpose groups by the two-digit function code at the end of E/F/M/I item codes
  const FN = { jail: ['04', '05'], police: ['62'], courts: ['25'], roads: ['44', '45'], health: ['32'], hospitals: ['36'], welfare: ['77', '79'], fire: ['24'],
    parks: ['61'], libraries: ['52'], trash: ['81'], sewer: ['80'], housing: ['50'], schools: ['12', '16', '18', '21'], admin: ['23', '29', '31'], utilities: ['90', '91', '92', '93', '94'] };
  const fnOf = {}; for (const [k, v] of Object.entries(FN)) for (const c of v) fnOf[c] = k;
  const units = {};
  const file = fs.readdirSync(cogDir).find(f => /FinEstDAT/i.test(f));
  for (const l of fs.readFileSync(path.join(cogDir, file), 'latin1').split(/\r?\n/)) {
    if (l.length < 27) continue;
    const id = l.slice(0, 12), item = l.slice(12, 15), amt = (+l.slice(15, 27) || 0) * 1000;
    const u = units[id] = units[id] || { rev: {}, fn: {}, to_local: 0, interest: 0, debt: 0, st_debt: 0, imputed: 0, items: 0 };
    u.items++; if (l[31] === 'I') u.imputed++; // I = estimated by the Census Bureau (the government didn't report)
    const L = item[0], cc = item.slice(1);
    if (L === 'T') { const k = cc === '01' ? 'property' : (+cc >= 9 && +cc <= 19) ? 'sales' : 'other_tax'; u.rev[k] = (u.rev[k] || 0) + amt; }
    else if (L === 'A') { const k = +cc >= 90 ? 'utility' : 'charges'; u.rev[k] = (u.rev[k] || 0) + amt; }
    else if (L === 'U') u.rev.misc = (u.rev.misc || 0) + amt;
    else if (L === 'B') u.rev.federal = (u.rev.federal || 0) + amt;
    else if (L === 'C') u.rev.state = (u.rev.state || 0) + amt;
    else if (L === 'D') u.rev.local = (u.rev.local || 0) + amt;
    else if (L === 'E' || L === 'F') { const k = fnOf[cc] || 'other'; u.fn[k] = (u.fn[k] || 0) + amt; }
    else if (L === 'M') u.to_local += amt;
    else if (L === 'I') { if (+cc >= 90) u.fn.utilities = (u.fn.utilities || 0) + amt; else u.interest += amt; }
    else if (L === 'J' || L === 'L' || L === 'S') u.fn.other = (u.fn.other || 0) + amt;
    else if (item === '49U') u.debt += amt;
    else if (item === '64V') u.st_debt += amt;
  }
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  // One government's year: money in by source, money out by purpose, debt.
  // `estimated` = the share of its items the Census Bureau had to estimate.
  const record = (id) => {
    const u = units[id]; if (!u) return null;
    const spend = sum(u.fn) + u.to_local + u.interest;
    const general = ['property', 'sales', 'other_tax', 'charges', 'misc', 'federal', 'state', 'local'].reduce((a, k) => a + (u.rev[k] || 0), 0);
    return { id, name: (pid[id] || {}).name || '', pop: (pid[id] || {}).pop || null, revenue: general, rev: u.rev, spend, fn: u.fn, to_local: u.to_local, interest: u.interest, debt: u.debt + u.st_debt, estimated: u.items ? Math.round(u.imputed / u.items * 100) : 0 };
  };
  return { pid, units, record };
};
