// Is this address in this county? Answered on this server, from public Census
// files that sit next to the code (pipeline/local-maps.py): which ZIP codes touch
// which county, and, for the states loaded, every street with its house numbers.
// Nothing a signer types is sent anywhere, and nothing here is stored or logged.
//
//   'street'   the house number and street are on the Census map of the county
//   'zip'      the ZIP code is in the county, but the street was not matched
//   'outside'  the ZIP code is not in the county
//   null       not enough to go on (no ZIP code, or no list for the county)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const DIR = path.join(__dirname, '..', '..', 'data', 'local');

let ZIPS = null;
function zipsOf(geoid) {
  if (!ZIPS) { try { ZIPS = JSON.parse(fs.readFileSync(path.join(DIR, 'zips.json'), 'utf8')); } catch (e) { ZIPS = {}; } }
  return ZIPS[geoid] ? ZIPS[geoid].split(' ') : null;
}

const WORDS = { STREET: 'ST', STR: 'ST', AVENUE: 'AVE', AV: 'AVE', ROAD: 'RD', DRIVE: 'DR', LANE: 'LN', COURT: 'CT', CIRCLE: 'CIR', PLACE: 'PL', TERRACE: 'TER', TRAIL: 'TRL', BOULEVARD: 'BLVD', PARKWAY: 'PKWY', HIGHWAY: 'HWY', SQUARE: 'SQ', LOOP: 'LOOP', POINT: 'PT', COVE: 'CV', RIDGE: 'RDG', HEIGHTS: 'HTS', CROSSING: 'XING', MOUNTAIN: 'MTN', CREEK: 'CRK', EXTENSION: 'EXT',
  NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW',
  FIRST: '1ST', SECOND: '2ND', THIRD: '3RD', FOURTH: '4TH', FIFTH: '5TH', SIXTH: '6TH', SEVENTH: '7TH', EIGHTH: '8TH', NINTH: '9TH', TENTH: '10TH', ELEVENTH: '11TH', TWELFTH: '12TH' };
const DIRS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']);
const TYPES = new Set(['ST', 'AVE', 'RD', 'DR', 'LN', 'CT', 'CIR', 'PL', 'TER', 'TRL', 'BLVD', 'PKWY', 'SQ', 'LOOP', 'PT', 'CV', 'RDG', 'HTS', 'XING', 'WAY', 'EXT', 'PIKE', 'RUN', 'PASS']);

// One spelling for a street: "North Tenth Street" and "N 10th St" come out the same.
function street(s) {
  let t = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/['’.]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim();
  t = t.split(' ').map(w => WORDS[w] || w).join(' ');
  t = t.replace(/\b(?:COUNTY RD|CO RD|CNTY RD|COUNTY ROUTE|CR) (\d+)/, 'CR $1');
  t = t.replace(/\b(?:(?:US|U S|STATE|ST|AR|ARK|ARKANSAS|OLD US) )?(?:HWY|RTE|ROUTE|RT) (\d+)/, 'HWY $1').replace(/\b(?:US|AR) (\d+)/, 'HWY $1');
  return t;
}
// The name alone, for when the direction or "St/Ave" was left off.
function bare(key) {
  const w = key.split(' '); const out = w.filter((x, i) => !(DIRS.has(x) && (i === 0 || i === w.length - 1)));
  if (out.length > 1 && TYPES.has(out[out.length - 1])) out.pop();
  return out.join(' ');
}

const MAPS = new Map(); // the last few counties used; each is small
function mapOf(geoid) {
  if (!/^\d{5}$/.test(String(geoid))) return null;
  if (MAPS.has(geoid)) return MAPS.get(geoid);
  let m = null;
  try {
    m = { full: new Map(), bare: new Map() };
    const put = (k, key, r) => { const a = m[k].get(key); if (a) a.push(r); else m[k].set(key, [r]); };
    for (const [name, zip, lo, hi] of JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, 'streets', geoid + '.json.gz'))))) {
      const r = { zip, lo: Math.floor(lo / 100) * 100, hi: Math.floor(hi / 100) * 100 + 99 }, key = street(name);
      put('full', key, r); put('bare', bare(key), r);
    }
  } catch (e) { m = null; }
  if (MAPS.size >= 4) MAPS.delete(MAPS.keys().next().value);
  MAPS.set(geoid, m);
  return m;
}

const clean = (address, zip) => ({
  zip: (String(zip || '').match(/^\s*(\d{5})(?:-?\d{4})?\s*$/) || [])[1] || '',
  address: String(address || '').slice(0, 120).replace(/(?:\b(?:apt|apartment|unit|ste|suite|lot|trlr|trailer|bldg|building|rm|room)\b|#).*$/i, '').replace(/,.*$/, '').trim()
});

function check(geoid, addressIn, zipIn) {
  const { zip, address } = clean(addressIn, zipIn), list = zipsOf(geoid);
  if (!list || !zip) return null;
  const m = mapOf(geoid), n = address.match(/^(\d{1,6})[a-z]?(?:-\d+)?\s+(.+)$/i);
  if (m && n) {
    const num = Number(n[1]), key = street(n[2]);
    const near = (r) => num >= r.lo && num <= r.hi && (r.zip === zip || list.includes(zip));
    if ((m.full.get(key) || []).some(near)) return 'street';
    if ((m.bare.get(bare(key)) || []).some(r => r.zip === zip && near(r))) return 'street';
  }
  return list.includes(zip) ? 'zip' : 'outside';
}

// Which county a petition belongs to: "us:05019", or the county site's key.
let SITES = null;
function geoidOf(tenant) {
  const t = String(tenant || ''); if (/^us:\d{5}$/.test(t)) return t.slice(3);
  if (!SITES) { SITES = {}; for (const c of require('../../data/national/counties.json').counties) if (c.site) SITES[String(c.site).split('.')[0]] = c.geoid; }
  return SITES[t] || null;
}
const covers = (geoid) => !!(geoid && zipsOf(geoid));
const hasStreets = (geoid) => fs.existsSync(path.join(DIR, 'streets', geoid + '.json.gz'));
// One line for an address, used only to make the code that stops double counting.
const oneLine = (addressIn, zipIn) => { const { zip, address } = clean(addressIn, zipIn); return street(address) + '|' + zip; };

module.exports = { check, geoidOf, covers, hasStreets, oneLine, street, bare };
