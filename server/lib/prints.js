// Copy IDs for printed counts. Every printed sheet carries the petition's shared
// reference number (so officials can file them together) plus a copy ID that
// belongs to the person printing: the same person printing again gets the same
// ID and QR code; the next person gets a different one. So a stack of printouts
// shows how many different people delivered, not just how many sheets.
// The ID is worked out from the browser's anonymous participant cookie each time;
// no names, no IPs, and nothing is stored. (Until 2026-12-23 each view was saved
// to data/prints.json and shown as "N different people have printed it". Nearly
// all of those were bots, so the number was wrong and the file outgrew memory.)
const crypto = require('crypto');
const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L

function id(participant, key) {
  const h = crypto.createHash('sha256').update(String(participant) + '|' + String(key)).digest();
  let s = ''; for (let i = 0; i < 5; i++) s += ALPHA[h[i] % ALPHA.length];
  return s;
}

// Add the copy ID to a QR link, and next to each reference number on the sheet.
const link = (url, c) => url.replace(/([?&])via=qr/, '$1copy=' + c + '&via=qr') + (/via=qr/.test(url) ? '' : (url.includes('?') ? '&' : '?') + 'copy=' + c);
const stamp = (html, c) => html.replace(/\b(CC-[A-Z0-9]+(?:-[A-Z0-9]+)+)\b/g, (m, ref, off, s) => /href="[^"]*$/.test(s.slice(Math.max(0, off - 300), off)) ? m : `${ref} · copy ${c}`)
  .replace('</header>', `<p class="src" style="max-width:none;margin:6px 0 0">Your copy ID is <b>${c}</b>, the same every time you print this. Each person who prints gets their own, so officials can see how many different people delivered it.</p></header>`);

module.exports = { id, link, stamp };
