// What a signer chose to share. Nothing is required but one of two things: a name,
// or a city (with its state). Everything shown in public is that person's choice.
const spam = require('./spam');
const states = () => require('../views/national').stateList();
const titled = (s) => String(s || '').trim().replace(/\s+/g, ' ');

// From a form post: { error } or { name, town, state, sig }, where sig is what the
// signature itself keeps (server/priorities.js support). fallback: a state's name.
function read(b, fallback) {
  const P = require('../priorities');
  const name = titled(b.name), typed = titled('home_state' in b ? b.home_state : fallback); // a form without a state box already knows the state
  const st = states().find(s => s.name.toLowerCase() === typed.toLowerCase() || s.st === typed.toUpperCase()) || null;
  let town = titled(b.town);
  if (st) town = town.replace(new RegExp('[ ,]+(' + st.name + '|' + st.st + ')\\.?$', 'i'), '').trim(); // "Dover, AR" + Arkansas
  if (!name && !town) return { error: 'blank' };
  if ((name && !spam.plainName(name)) || (town && !spam.plainName(town))) return { error: 'junk' };
  const on = (k) => b[k] === '1';
  return { name, town, state: st ? st.name : '', sig: {
    town, state: town && st ? st.name : '', place: on('show_place') && !!town, show: on('show') && name ? P.shownName(name) : null,
    deliver: on('deliver') && !!name, deliver_address: on('deliver_address') && !!name && !!titled(b.address) } };
}
const ERR = { blank: 'Please share at least your city, or a name. The rest is up to you.', junk: 'That didn’t look like a real name or city. Letters only, please.', name: 'Please share at least your city, or a name. The rest is up to you.', town: 'Please share at least your city, or a name. The rest is up to you.' };

module.exports = { read, ERR, states };
