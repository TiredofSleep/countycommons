// Copy IDs for printed counts. Every printed sheet carries the petition's shared
// reference number (so officials can file them together) plus a copy ID that
// belongs to the person printing: the same person printing again gets the same
// ID and QR code; the next person gets a different one. So a stack of printouts
// shows how many different people delivered, not just how many sheets.
// The ID comes from the browser's anonymous participant cookie; no names, no IPs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const F = path.join(__dirname, '..', '..', 'data', 'prints.json');
const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L

function id(participant, key) {
  const h = crypto.createHash('sha256').update(String(participant) + '|' + String(key)).digest();
  let s = ''; for (let i = 0; i < 5; i++) s += ALPHA[h[i] % ALPHA.length];
  return s;
}

let store = null, dirty = false;
function load() { try { store = JSON.parse(fs.readFileSync(F, 'utf8')); } catch (e) { store = { keys: {} }; } }
function flush() { if (!dirty) return; dirty = false; try { fs.writeFileSync(F + '.tmp', JSON.stringify(store)); fs.renameSync(F + '.tmp', F); } catch (e) { /* next time */ } }
setInterval(flush, 30000).unref();
process.on('exit', flush);

// Record one print; returns the copy ID.
function record(participant, key) {
  if (!store) load();
  const c = id(participant, key); const now = new Date().toISOString();
  const k = store.keys[key] || (store.keys[key] = {});
  const e = k[c] || (k[c] = { first: now, n: 0 });
  e.last = now; e.n++; dirty = true;
  return c;
}
// How many different people have printed this.
function people(key) { if (!store) load(); return Object.keys(store.keys[key] || {}).length; }

// Add the copy ID to a QR link, and next to each reference number on the sheet.
const link = (url, c) => url.replace(/([?&])via=qr/, '$1copy=' + c + '&via=qr') + (/via=qr/.test(url) ? '' : (url.includes('?') ? '&' : '?') + 'copy=' + c);
const stamp = (html, c, key) => html.replace(/\b(CC-[A-Z0-9]+(?:-[A-Z0-9]+)+)\b/g, (m, ref, off, s) => /href="[^"]*$/.test(s.slice(Math.max(0, off - 300), off)) ? m : `${ref} · copy ${c}`)
  .replace('</header>', `<p class="src" style="max-width:none;margin:6px 0 0">Your copy ID is <b>${c}</b>, the same every time you print this. ${people(key) > 1 ? `${people(key).toLocaleString('en-US')} different people have printed it so far.` : 'Each person who prints gets their own, so officials can see how many different people delivered it.'}</p></header>`);

module.exports = { id, record, people, link, stamp, flush };
