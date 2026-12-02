// A county's public school districts (Census Annual Survey of School System
// Finances, via data/national/counties.json), with readable names.
const pretty = (n) => String(n || '').toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase())
  .replace(/\s+\d+$/, '')
  .replace(/\bSch Dist\b/g, 'School District').replace(/\bSd\b/g, 'School District').replace(/\bIsd\b/g, 'ISD').replace(/\bCusd\b/g, 'CUSD').replace(/\bUsd\b/g, 'USD').replace(/\bCo\b/g, 'County')
  .replace(/\bInd\b/g, 'Independent').replace(/\bUnif\b|\bUni\b/g, 'Unified').replace(/\bCons\b/g, 'Consolidated').replace(/\bTwp\b/g, 'Township').replace(/\bReg\b/g, 'Regional')
  .replace(/\bSch\b/g, 'School').replace(/\bDist\b/g, 'District').replace(/\bPub\b/g, 'Public').replace(/\bSchools District\b/g, 'School District');
function list(c) { return ((c && c.schools && c.schools.districts) || []).map(d => Object.assign({}, d, { label: pretty(d.name) })); }
function byId(c, nces) { return list(c).find(d => String(d.nces) === String(nces)) || null; }
module.exports = { list, byId, pretty };
